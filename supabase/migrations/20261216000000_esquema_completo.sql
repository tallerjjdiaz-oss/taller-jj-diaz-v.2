-- =====================================================================
-- TALLER J.J DÍAZ · FACTURACIÓN — ESQUEMA COMPLETO DE SUPABASE (versión 3, dic 2026)
--
-- Un solo archivo con todo: usuarios (roles Administrador, Usuario y Taller), empresa,
-- clientes y vehículos, facturas / presupuestos / rectificativas, órdenes de trabajo con
-- fotos y firma, envíos, numeración automática, IGIC por línea, forma de cobro,
-- seguridad (RLS) y almacenes de archivos.
--
-- Une el antiguo "supabase-completo-taller-jj-diaz.sql" (que ya incluía los cambios de
-- cumplimiento) con "supabase-forma-pago.sql" y "supabase-rol-taller.sql".
--
-- · Proyecto NUEVO: lo crea todo.
-- · Proyecto que ya tenía la versión anterior: solo añade lo que falta. NO borra datos.
-- · Se puede ejecutar varias veces sin romper nada.
-- Cómo: Supabase > SQL Editor > New query > pega TODO > Run.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 0. Utilidades
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Texto "normalizado": minúsculas y sin espacios ni guiones (1234 ABC = 1234-abc)
create or replace function public.norm_texto(t text)
returns text language sql immutable set search_path = public as $$
  select lower(regexp_replace(coalesce(t, ''), '[\s-]', '', 'g'))
$$;

-- ---------------------------------------------------------------------
-- 1. Usuarios (perfiles). El inicio de sesión lo gestiona Supabase Auth.
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  nombre     text not null default '',
  email      text,
  rol        text not null default 'usuario' check (rol in ('administrador', 'usuario')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Al crear un usuario se crea su perfil. El PRIMER usuario es administrador.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, nombre, email, rol)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'nombre', split_part(new.email, '@', 1)),
    new.email,
    case when exists (select 1 from public.profiles) then 'usuario' else 'administrador' end
  );
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Solo consulta profiles (que cualquier usuario con sesión puede leer)
create or replace function public.es_admin()
returns boolean language sql stable security invoker set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and rol = 'administrador')
$$;

-- Solo un administrador cambia roles; siempre debe quedar al menos un administrador
create or replace function public.proteger_perfiles()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if new.rol is distinct from old.rol and auth.uid() is not null and not public.es_admin() then
      raise exception 'Solo un administrador puede cambiar roles';
    end if;
    if old.rol = 'administrador' and new.rol <> 'administrador'
       and not exists (select 1 from public.profiles where rol = 'administrador' and id <> old.id) then
      raise exception 'Debe quedar al menos un administrador';
    end if;
    return new;
  end if;
  if old.rol = 'administrador'
     and not exists (select 1 from public.profiles where rol = 'administrador' and id <> old.id) then
    raise exception 'Debe quedar al menos un administrador';
  end if;
  return old;
end $$;

drop trigger if exists profiles_proteger on public.profiles;
create trigger profiles_proteger
  before update or delete on public.profiles
  for each row execute function public.proteger_perfiles();

drop trigger if exists profiles_updated_at on public.profiles;
create trigger profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- 2. Empresa (una sola fila)
-- ---------------------------------------------------------------------
create table if not exists public.empresa (
  id         int primary key default 1 check (id = 1),
  nombre     text not null default 'Taller J.J Diaz',
  cif        text,
  telefono   text,
  email      text,
  direccion  text,
  lopd       text,          -- texto de la ley de protección de datos
  logo_path  text,          -- ruta del logo en Storage (bucket "empresa")
  firma_path text,          -- ruta de la firma en Storage (bucket "empresa")
  updated_at timestamptz not null default now()
);

insert into public.empresa (id) values (1) on conflict (id) do nothing;

drop trigger if exists empresa_updated_at on public.empresa;
create trigger empresa_updated_at
  before update on public.empresa
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- 3. Clientes y vehículos (un cliente puede tener varios vehículos)
-- ---------------------------------------------------------------------
create table if not exists public.clientes (
  id          uuid primary key default gen_random_uuid(),
  nombre      text not null,
  nif         text,
  telefono    text,
  direccion   text,
  email       text,
  notas       text,
  nombre_norm text generated always as (public.norm_texto(nombre)) stored,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists clientes_nombre_norm_idx on public.clientes (nombre_norm);

drop trigger if exists clientes_updated_at on public.clientes;
create trigger clientes_updated_at
  before update on public.clientes
  for each row execute function public.set_updated_at();

create table if not exists public.vehiculos (
  id             uuid primary key default gen_random_uuid(),
  cliente_id     uuid not null references public.clientes (id) on delete cascade,
  matricula      text not null default '',
  marca          text,
  modelo         text,
  anio           text,
  color          text,
  matricula_norm text generated always as (public.norm_texto(matricula)) stored,
  created_at     timestamptz not null default now()
);
-- Un cliente no puede tener dos veces la misma matrícula
create unique index if not exists vehiculos_cliente_matricula_uq
  on public.vehiculos (cliente_id, matricula_norm) where matricula_norm <> '';
create index if not exists vehiculos_matricula_idx on public.vehiculos (matricula_norm);

-- ---------------------------------------------------------------------
-- 4. Facturas y presupuestos (tabla "documentos")
--    estado: presupuesto | rechazado  (son presupuestos)
--            pendiente   | cobrada    (son facturas)
-- ---------------------------------------------------------------------
create table if not exists public.documentos (
  id                uuid primary key default gen_random_uuid(),
  numero            text not null,
  estado            text not null default 'pendiente'
                    check (estado in ('presupuesto', 'rechazado', 'pendiente', 'cobrada')),
  es_factura        boolean generated always as (estado in ('pendiente', 'cobrada')) stored,

  -- cliente (copia, para que la factura emitida no cambie nunca)
  cliente_id        uuid references public.clientes (id) on delete set null,
  cliente_nombre    text not null,
  cliente_nif       text,
  cliente_direccion text,
  cliente_telefono  text,
  cliente_email     text,

  -- vehículo
  matricula         text,
  marca             text,
  modelo            text,
  anio              text,
  kilometros        text,
  color             text,
  matricula_norm    text generated always as (public.norm_texto(matricula)) stored,

  -- emisor (se copia de la empresa al crear el documento)
  emisor_nombre     text,
  emisor_cif        text,
  emisor_telefono   text,
  emisor_email      text,
  emisor_direccion  text,

  fecha             date not null default ((now() at time zone 'Atlantic/Canary')::date),
  vencimiento       date,
  igic_porcentaje   numeric(5,2) not null default 7 check (igic_porcentaje >= 0),
  notas             text,
  fecha_cobro       date,
  fecha_rechazo     date,

  -- totales (los calcula la base de datos a partir de las líneas)
  subtotal          numeric(12,2) not null default 0,
  igic_importe      numeric(12,2) not null default 0,
  total             numeric(12,2) not null default 0,

  created_by        uuid default auth.uid() references auth.users (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create unique index if not exists documentos_numero_uq    on public.documentos (lower(numero));
create index if not exists documentos_estado_idx          on public.documentos (estado);
create index if not exists documentos_fecha_idx           on public.documentos (fecha);
create index if not exists documentos_cliente_idx         on public.documentos (cliente_id);
create index if not exists documentos_matricula_idx       on public.documentos (matricula_norm);

create table if not exists public.lineas_documento (
  id              uuid primary key default gen_random_uuid(),
  documento_id    uuid not null references public.documentos (id) on delete cascade,
  orden           int not null default 0,
  descripcion     text not null default '',
  cantidad        numeric(10,3) not null default 1,
  precio_unitario numeric(12,3) not null default 0,
  -- importe de cada línea redondeado al céntimo
  importe         numeric(12,2) generated always as (round(cantidad * precio_unitario, 2)) stored
);
create index if not exists lineas_documento_idx on public.lineas_documento (documento_id, orden);

-- Nuevas columnas (rectificativas, exenciones, IGIC por línea)
alter table public.documentos
  add column if not exists rectifica_a           text,
  add column if not exists motivo_rectificacion  text,
  add column if not exists motivo_exencion       text;

alter table public.lineas_documento
  add column if not exists igic_porcentaje numeric(5,2),
  add column if not exists exento          boolean not null default false;
alter table public.lineas_documento drop constraint if exists lineas_documento_igic_check;
alter table public.lineas_documento add constraint lineas_documento_igic_check
  check (igic_porcentaje is null or igic_porcentaje >= 0);

-- Presupuestos y órdenes (Real Decreto 1457/1986): entrega prevista, validez (mín. 12 días hábiles)
-- y tipo de línea (pieza o mano de obra)
alter table public.documentos
  add column if not exists fecha_entrega_prevista date,
  add column if not exists validez_dias           int;
alter table public.documentos drop constraint if exists documentos_validez_check;
alter table public.documentos add constraint documentos_validez_check
  check (validez_dias is null or validez_dias >= 12);

alter table public.lineas_documento add column if not exists tipo text;
alter table public.lineas_documento drop constraint if exists lineas_documento_tipo_check;
alter table public.lineas_documento add constraint lineas_documento_tipo_check
  check (tipo is null or tipo in ('pieza', 'mano_obra'));

-- ---------------------------------------------------------------------
-- 5. Órdenes de trabajo (con trabajos a realizar y fotos del vehículo)
-- ---------------------------------------------------------------------
create table if not exists public.ordenes_trabajo (
  id                uuid primary key default gen_random_uuid(),
  numero            text not null,
  fecha             date not null default ((now() at time zone 'Atlantic/Canary')::date),

  -- cliente (copia)
  cliente_id        uuid references public.clientes (id) on delete set null,
  cliente_nombre    text not null,
  cliente_nif       text,
  cliente_telefono  text,
  cliente_email     text,
  cliente_direccion text,

  -- vehículo
  matricula         text,
  marca             text,
  modelo            text,
  anio              text,
  kilometros        text,
  color             text,
  matricula_norm    text generated always as (public.norm_texto(matricula)) stored,

  observaciones     text,
  igic_porcentaje   numeric(5,2) not null default 7 check (igic_porcentaje >= 0),

  -- presupuesto que se generó junto a la orden (si tenía trabajos)
  presupuesto_id    uuid references public.documentos (id) on delete set null,

  -- estado de la orden y firma del cliente
  terminada         boolean not null default false,
  fecha_terminada   date,
  firma_cliente     text,

  created_by        uuid default auth.uid() references auth.users (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
-- (si la tabla ya existía de antes, añade las columnas nuevas)
alter table public.ordenes_trabajo
  add column if not exists terminada       boolean not null default false,
  add column if not exists fecha_terminada date,
  add column if not exists firma_cliente   text;

-- La firma es una imagen PNG en texto (data URL); límite de tamaño por seguridad.
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'ordenes_firma_formato') then
    alter table public.ordenes_trabajo
      add constraint ordenes_firma_formato
      check (firma_cliente is null
             or (firma_cliente like 'data:image/png;base64,%' and length(firma_cliente) <= 1500000));
  end if;
end $$;

create unique index if not exists ordenes_numero_uq   on public.ordenes_trabajo (lower(numero));
create index if not exists ordenes_cliente_idx        on public.ordenes_trabajo (cliente_id);
create index if not exists ordenes_matricula_idx      on public.ordenes_trabajo (matricula_norm);
create index if not exists ordenes_fecha_idx          on public.ordenes_trabajo (fecha);

-- Trabajos a realizar (cantidad y precio)
create table if not exists public.ordenes_lineas (
  id              uuid primary key default gen_random_uuid(),
  orden_id        uuid not null references public.ordenes_trabajo (id) on delete cascade,
  orden           int not null default 0,
  descripcion     text not null default '',
  cantidad        numeric(10,3) not null default 1,
  precio_unitario numeric(12,3) not null default 0,
  importe         numeric(12,2) generated always as (round(cantidad * precio_unitario, 2)) stored
);
create index if not exists ordenes_lineas_idx on public.ordenes_lineas (orden_id, orden);

alter table public.ordenes_trabajo add column if not exists fecha_entrega_prevista date;
alter table public.ordenes_lineas  add column if not exists tipo text;
alter table public.ordenes_lineas  drop constraint if exists ordenes_lineas_tipo_check;
alter table public.ordenes_lineas  add constraint ordenes_lineas_tipo_check
  check (tipo is null or tipo in ('pieza', 'mano_obra'));

-- Fotos del vehículo (el archivo está en Storage, bucket "fotos")
create table if not exists public.ordenes_fotos (
  id         uuid primary key default gen_random_uuid(),
  orden_id   uuid not null references public.ordenes_trabajo (id) on delete cascade,
  path       text not null,
  orden      int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists ordenes_fotos_idx on public.ordenes_fotos (orden_id, orden);

-- ---------------------------------------------------------------------
-- 6. Registro de envíos (WhatsApp, correo, compartir) de documentos y órdenes
-- ---------------------------------------------------------------------
create table if not exists public.envios (
  id            uuid primary key default gen_random_uuid(),
  documento_id  uuid references public.documentos (id) on delete cascade,
  orden_id      uuid references public.ordenes_trabajo (id) on delete cascade,
  canal         text not null check (canal in ('whatsapp', 'email', 'compartir')),
  destinatario  text,                 -- teléfono o correo
  enlace_hasta  timestamptz,          -- hasta cuándo funciona el enlace de descarga
  enviado_por   uuid default auth.uid() references auth.users (id) on delete set null,
  enviado_en    timestamptz not null default now()
);
-- Si la tabla ya existía (versión anterior), se actualiza para admitir órdenes
alter table public.envios add column if not exists orden_id uuid references public.ordenes_trabajo (id) on delete cascade;
alter table public.envios alter column documento_id drop not null;
alter table public.envios drop constraint if exists envios_un_destino;
alter table public.envios add constraint envios_un_destino
  check ((documento_id is not null)::int + (orden_id is not null)::int = 1);
create index if not exists envios_documento_idx on public.envios (documento_id, enviado_en desc);
create index if not exists envios_orden_idx     on public.envios (orden_id, enviado_en desc);

-- ---------------------------------------------------------------------
-- 7. Numeración: facturas FAC-AAAA-0001, presupuestos PRE-AAAA-0001, órdenes OT-AAAA-0001
-- ---------------------------------------------------------------------
create table if not exists public.contadores (
  serie  text not null,
  anio   int  not null,
  ultimo int  not null default 0,
  primary key (serie, anio)
);

create or replace function public.nt(t text)
returns text language sql immutable set search_path = public as $$
  select coalesce(nullif(btrim(t), ''), '')
$$;

create or replace function public.siguiente_numero(p_tipo text)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_serie text := case p_tipo when 'factura' then 'FAC' when 'orden' then 'OT'
                              when 'rectificativa' then 'REC' else 'PRE' end;
  v_anio  int  := extract(year from (now() at time zone 'Atlantic/Canary'))::int;
  v_max   int;
  v_n     int;
begin
  -- tiene en cuenta números escritos a mano
  if v_serie = 'OT' then
    select coalesce(max(substring(numero from '^' || v_serie || '-' || v_anio || '-(\d+)$')::int), 0)
      into v_max from public.ordenes_trabajo;
  else
    select coalesce(max(substring(numero from '^' || v_serie || '-' || v_anio || '-(\d+)$')::int), 0)
      into v_max from public.documentos;
  end if;

  insert into public.contadores (serie, anio, ultimo)
  values (v_serie, v_anio, v_max + 1)
  on conflict (serie, anio)
  do update set ultimo = greatest(public.contadores.ultimo, v_max) + 1
  returning ultimo into v_n;

  return v_serie || '-' || v_anio || '-' || lpad(v_n::text, 4, '0');
end $$;

-- ---------------------------------------------------------------------
-- 8. Reglas de negocio de facturas y presupuestos
-- ---------------------------------------------------------------------
create or replace function public.documentos_antes_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  e   public.empresa;
  hoy date := (now() at time zone 'Atlantic/Canary')::date;
begin
  -- rectificativa: debe rectificar una factura que exista y llevar motivo
  if new.rectifica_a is not null then
    if new.estado not in ('pendiente', 'cobrada') then
      raise exception 'Una factura rectificativa no puede ser un presupuesto';
    end if;
    if not exists (select 1 from public.documentos d
                    where lower(d.numero) = lower(new.rectifica_a) and d.es_factura) then
      raise exception 'La factura que se rectifica (%) no existe', new.rectifica_a;
    end if;
    if public.nt(new.motivo_rectificacion) = '' then
      raise exception 'Indica el motivo de la rectificación';
    end if;
  end if;

  -- una factura nueva necesita la dirección del cliente
  if new.estado in ('pendiente', 'cobrada') and public.nt(new.cliente_direccion) = '' then
    raise exception 'Falta la dirección del cliente';
  end if;

  if new.numero is null or btrim(new.numero) = '' then
    new.numero := public.siguiente_numero(
      case when new.rectifica_a is not null then 'rectificativa'
           when new.estado in ('pendiente', 'cobrada') then 'factura'
           else 'presupuesto' end);
  end if;

  select * into e from public.empresa where id = 1;
  new.emisor_nombre    := coalesce(nullif(new.emisor_nombre, ''),    e.nombre);
  new.emisor_cif       := coalesce(nullif(new.emisor_cif, ''),       e.cif);
  new.emisor_telefono  := coalesce(nullif(new.emisor_telefono, ''),  e.telefono);
  new.emisor_email     := coalesce(nullif(new.emisor_email, ''),     e.email);
  new.emisor_direccion := coalesce(nullif(new.emisor_direccion, ''), e.direccion);

  new.vencimiento := coalesce(new.vencimiento, new.fecha + 30);
  if new.estado = 'cobrada'   then new.fecha_cobro   := coalesce(new.fecha_cobro, hoy);   end if;
  if new.estado = 'rechazado' then new.fecha_rechazo := coalesce(new.fecha_rechazo, hoy); end if;
  return new;
end $$;

drop trigger if exists documentos_before_insert on public.documentos;
create trigger documentos_before_insert
  before insert on public.documentos
  for each row execute function public.documentos_antes_insert();

create or replace function public.documentos_antes_update()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  hoy date := (now() at time zone 'Atlantic/Canary')::date;
begin
  -- una factura NUNCA vuelve a presupuesto
  if old.estado in ('pendiente', 'cobrada') and new.estado in ('presupuesto', 'rechazado') then
    raise exception 'Una factura no puede volver a presupuesto';
  end if;

  -- FACTURA EMITIDA: solo se pueden cambiar el estado de cobro y el vencimiento.
  -- Número, fecha, cliente, vehículo, emisor, impuesto y notas quedan bloqueados.
  if old.estado in ('pendiente', 'cobrada') and new.estado in ('pendiente', 'cobrada') then
    if public.nt(new.numero)              <> public.nt(old.numero)
    or new.fecha                          is distinct from old.fecha
    or public.nt(new.cliente_nombre)      <> public.nt(old.cliente_nombre)
    or public.nt(new.cliente_nif)         <> public.nt(old.cliente_nif)
    or public.nt(new.cliente_direccion)   <> public.nt(old.cliente_direccion)
    or public.nt(new.cliente_telefono)    <> public.nt(old.cliente_telefono)
    or public.nt(new.cliente_email)       <> public.nt(old.cliente_email)
    or public.nt(new.matricula)           <> public.nt(old.matricula)
    or public.nt(new.marca)               <> public.nt(old.marca)
    or public.nt(new.modelo)              <> public.nt(old.modelo)
    or public.nt(new.anio)                <> public.nt(old.anio)
    or public.nt(new.kilometros)          <> public.nt(old.kilometros)
    or public.nt(new.color)               <> public.nt(old.color)
    or public.nt(new.emisor_nombre)       <> public.nt(old.emisor_nombre)
    or public.nt(new.emisor_cif)          <> public.nt(old.emisor_cif)
    or public.nt(new.emisor_telefono)     <> public.nt(old.emisor_telefono)
    or public.nt(new.emisor_email)        <> public.nt(old.emisor_email)
    or public.nt(new.emisor_direccion)    <> public.nt(old.emisor_direccion)
    or new.igic_porcentaje                is distinct from old.igic_porcentaje
    or public.nt(new.notas)               <> public.nt(old.notas)
    or public.nt(new.rectifica_a)         <> public.nt(old.rectifica_a)
    or public.nt(new.motivo_rectificacion)<> public.nt(old.motivo_rectificacion)
    or public.nt(new.motivo_exencion)     <> public.nt(old.motivo_exencion)
    then
      raise exception 'Una factura emitida no se puede modificar. Emite una factura rectificativa.';
    end if;
  end if;

  -- presupuesto -> factura
  if old.estado in ('presupuesto', 'rechazado') and new.estado in ('pendiente', 'cobrada') then
    if public.nt(new.cliente_direccion) = '' then
      raise exception 'Falta la dirección del cliente';
    end if;
    -- recibe el siguiente número de factura
    if new.numero is not distinct from old.numero then
      new.numero := public.siguiente_numero('factura');
    end if;
    -- la factura lleva la fecha del día en que se emite (y su vencimiento se recalcula)
    if new.fecha is not distinct from old.fecha then
      new.fecha := hoy;
      if new.vencimiento is not distinct from old.vencimiento then
        new.vencimiento := hoy + 30;
      end if;
    end if;
  end if;

  -- fecha de cobro: se guarda al pasar a cobrada y se borra al volver a pendiente
  if new.estado = 'cobrada' then
    if old.estado <> 'cobrada' then new.fecha_cobro := hoy; end if;
  else
    new.fecha_cobro := null;
  end if;

  -- fecha de rechazo
  if new.estado = 'rechazado' then
    if old.estado <> 'rechazado' then new.fecha_rechazo := hoy; end if;
  else
    new.fecha_rechazo := null;
  end if;

  new.updated_at := now();
  return new;
end $$;

drop trigger if exists documentos_before_update on public.documentos;
create trigger documentos_before_update
  before update on public.documentos
  for each row execute function public.documentos_antes_update();

-- Totales al céntimo: subtotal = suma de líneas ya redondeadas;
-- IGIC = suma, por cada tipo de IGIC, de redondeo(base de ese tipo x %);
-- las líneas exentas no llevan IGIC; total = subtotal + IGIC.
-- Una línea sin tipo propio usa el IGIC del documento.
create or replace function public.recalcular_documento(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_sub numeric(12,2);
  v_pct numeric(5,2);
  v_ig  numeric(12,2);
begin
  select igic_porcentaje into v_pct from public.documentos where id = p_id;
  if not found then return; end if;
  select coalesce(sum(importe), 0) into v_sub from public.lineas_documento where documento_id = p_id;
  select coalesce(sum(round(t.b * t.p / 100, 2)), 0) into v_ig
    from (select sum(importe) as b,
                 case when exento then null else coalesce(igic_porcentaje, v_pct) end as p
            from public.lineas_documento
           where documento_id = p_id
           group by 2) t
   where t.p is not null;
  update public.documentos
     set subtotal = v_sub, igic_importe = v_ig, total = v_sub + v_ig
   where id = p_id;
end $$;

create or replace function public.lineas_recalcular()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op in ('INSERT', 'UPDATE') then
    perform public.recalcular_documento(new.documento_id);
  end if;
  if tg_op = 'DELETE' or (tg_op = 'UPDATE' and old.documento_id <> new.documento_id) then
    perform public.recalcular_documento(old.documento_id);
  end if;
  return null;
end $$;

drop trigger if exists lineas_after_change on public.lineas_documento;
create trigger lineas_after_change
  after insert or update or delete on public.lineas_documento
  for each row execute function public.lineas_recalcular();

create or replace function public.documentos_igic_cambiado()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.igic_porcentaje is distinct from old.igic_porcentaje then
    perform public.recalcular_documento(new.id);
  end if;
  return null;
end $$;

drop trigger if exists documentos_after_igic on public.documentos;
create trigger documentos_after_igic
  after update of igic_porcentaje on public.documentos
  for each row execute function public.documentos_igic_cambiado();

-- Órdenes de trabajo: número automático si no se indica
create or replace function public.ordenes_antes_insert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.numero is null or btrim(new.numero) = '' then
    new.numero := public.siguiente_numero('orden');
  end if;
  return new;
end $$;

drop trigger if exists ordenes_before_insert on public.ordenes_trabajo;
create trigger ordenes_before_insert
  before insert on public.ordenes_trabajo
  for each row execute function public.ordenes_antes_insert();

drop trigger if exists ordenes_updated_at on public.ordenes_trabajo;
create trigger ordenes_updated_at
  before update on public.ordenes_trabajo
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- 9. Resumen para los recuadros de la página principal
-- ---------------------------------------------------------------------
create or replace view public.resumen_panel with (security_invoker = true) as
select
  count(*) filter (where d.estado in ('pendiente', 'cobrada')) as facturas_totales,
  count(*) filter (where d.estado = 'pendiente')               as facturas_pendientes,
  count(*) filter (where d.estado = 'presupuesto')             as presupuestos,
  count(*) filter (where d.estado = 'rechazado')               as presupuestos_rechazados,
  coalesce(sum(d.total) filter (where d.estado = 'pendiente'), 0) as pendiente_cobro,
  coalesce(sum(d.total) filter (where d.estado = 'cobrada' and d.fecha_cobro = h.hoy), 0) as cobros_dia,
  coalesce(sum(d.total) filter (where d.estado = 'cobrada'
        and date_trunc('month', d.fecha_cobro) = date_trunc('month', h.hoy)), 0) as cobros_mes,
  coalesce(sum(d.total) filter (where d.estado = 'cobrada'
        and extract(year from d.fecha_cobro) = extract(year from h.hoy)), 0) as cobros_anio
from public.documentos d
cross join lateral (select (now() at time zone 'Atlantic/Canary')::date as hoy) h;

-- ---------------------------------------------------------------------
-- 10. Seguridad (RLS): solo usuarios con sesión iniciada
-- ---------------------------------------------------------------------
alter table public.profiles         enable row level security;
alter table public.empresa          enable row level security;
alter table public.clientes         enable row level security;
alter table public.vehiculos        enable row level security;
alter table public.documentos       enable row level security;
alter table public.lineas_documento enable row level security;
alter table public.ordenes_trabajo  enable row level security;
alter table public.ordenes_lineas   enable row level security;
alter table public.ordenes_fotos    enable row level security;
alter table public.envios           enable row level security;
alter table public.contadores       enable row level security;  -- sin políticas: nadie la toca directamente

-- profiles
drop policy if exists profiles_leer on public.profiles;
create policy profiles_leer on public.profiles for select to authenticated using (true);
drop policy if exists profiles_editar on public.profiles;
create policy profiles_editar on public.profiles for update to authenticated
  using (public.es_admin() or id = auth.uid())
  with check (public.es_admin() or id = auth.uid());

-- empresa: todos leen, solo administradores modifican
drop policy if exists empresa_leer on public.empresa;
create policy empresa_leer on public.empresa for select to authenticated using (true);
drop policy if exists empresa_editar on public.empresa;
create policy empresa_editar on public.empresa for update to authenticated
  using (public.es_admin()) with check (public.es_admin());

-- clientes y vehículos
drop policy if exists clientes_todo on public.clientes;
create policy clientes_todo on public.clientes for all to authenticated using (true) with check (true);
drop policy if exists vehiculos_todo on public.vehiculos;
create policy vehiculos_todo on public.vehiculos for all to authenticated using (true) with check (true);

-- documentos: leer, crear y editar; NO se pueden borrar
drop policy if exists documentos_leer on public.documentos;
create policy documentos_leer on public.documentos for select to authenticated using (true);
drop policy if exists documentos_crear on public.documentos;
create policy documentos_crear on public.documentos for insert to authenticated with check (true);
drop policy if exists documentos_editar on public.documentos;
create policy documentos_editar on public.documentos for update to authenticated using (true) with check (true);

-- líneas de documentos: se pueden crear, editar y quitar al editar una factura
drop policy if exists lineas_todo on public.lineas_documento;
create policy lineas_todo on public.lineas_documento for all to authenticated using (true) with check (true);

-- órdenes de trabajo: leer, crear y editar; NO se pueden borrar
drop policy if exists ordenes_leer on public.ordenes_trabajo;
create policy ordenes_leer on public.ordenes_trabajo for select to authenticated using (true);
drop policy if exists ordenes_crear on public.ordenes_trabajo;
create policy ordenes_crear on public.ordenes_trabajo for insert to authenticated with check (true);
drop policy if exists ordenes_editar on public.ordenes_trabajo;
create policy ordenes_editar on public.ordenes_trabajo for update to authenticated using (true) with check (true);

-- trabajos y fotos de las órdenes: se pueden cambiar y quitar al editar
drop policy if exists ordenes_lineas_todo on public.ordenes_lineas;
create policy ordenes_lineas_todo on public.ordenes_lineas for all to authenticated using (true) with check (true);
drop policy if exists ordenes_fotos_todo on public.ordenes_fotos;
create policy ordenes_fotos_todo on public.ordenes_fotos for all to authenticated using (true) with check (true);

-- envíos: se pueden registrar y consultar, no modificar ni borrar
drop policy if exists envios_leer on public.envios;
create policy envios_leer on public.envios for select to authenticated using (true);
drop policy if exists envios_crear on public.envios;
create policy envios_crear on public.envios for insert to authenticated with check (true);

-- ---------------------------------------------------------------------
-- 11. Almacenes de archivos (Storage), todos privados
--     empresa: logo y firma · pdfs: PDF enviados · fotos: fotos de las órdenes
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('empresa', 'empresa', false, null,    null),
  ('pdfs',    'pdfs',    false, 5242880, array['application/pdf']),
  ('fotos',   'fotos',   false, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- empresa: todos leen; solo administradores suben, cambian o borran
drop policy if exists empresa_archivos_leer on storage.objects;
create policy empresa_archivos_leer on storage.objects for select to authenticated
  using (bucket_id = 'empresa');
drop policy if exists empresa_archivos_subir on storage.objects;
create policy empresa_archivos_subir on storage.objects for insert to authenticated
  with check (bucket_id = 'empresa' and public.es_admin());
drop policy if exists empresa_archivos_cambiar on storage.objects;
create policy empresa_archivos_cambiar on storage.objects for update to authenticated
  using (bucket_id = 'empresa' and public.es_admin());
drop policy if exists empresa_archivos_borrar on storage.objects;
create policy empresa_archivos_borrar on storage.objects for delete to authenticated
  using (bucket_id = 'empresa' and public.es_admin());

-- pdfs: ver, subir y reemplazar; no se borran
drop policy if exists pdfs_leer on storage.objects;
create policy pdfs_leer on storage.objects for select to authenticated using (bucket_id = 'pdfs');
drop policy if exists pdfs_subir on storage.objects;
create policy pdfs_subir on storage.objects for insert to authenticated with check (bucket_id = 'pdfs');
drop policy if exists pdfs_cambiar on storage.objects;
create policy pdfs_cambiar on storage.objects for update to authenticated
  using (bucket_id = 'pdfs') with check (bucket_id = 'pdfs');

-- fotos: ver, subir, reemplazar y quitar (al editar una orden)
drop policy if exists fotos_leer on storage.objects;
create policy fotos_leer on storage.objects for select to authenticated using (bucket_id = 'fotos');
drop policy if exists fotos_subir on storage.objects;
create policy fotos_subir on storage.objects for insert to authenticated with check (bucket_id = 'fotos');
drop policy if exists fotos_cambiar on storage.objects;
create policy fotos_cambiar on storage.objects for update to authenticated
  using (bucket_id = 'fotos') with check (bucket_id = 'fotos');
drop policy if exists fotos_borrar on storage.objects;
create policy fotos_borrar on storage.objects for delete to authenticated using (bucket_id = 'fotos');

-- ---------------------------------------------------------------------
-- 12. Copia de seguridad: todo en un JSON (solo administradores)
--     Uso: select public.exportar_copia();
--     Los archivos (logo, firma, fotos, PDF) están en Storage y no van dentro del JSON.
-- ---------------------------------------------------------------------
create or replace function public.exportar_copia()
returns jsonb language plpgsql stable set search_path = public as $$
begin
  if not public.es_admin() then
    raise exception 'Solo un administrador puede exportar la copia';
  end if;
  return jsonb_build_object(
    'app', 'jjd-supabase-backup', 'v', 2, 'fecha', now(),
    'empresa',        (select to_jsonb(e) from public.empresa e where e.id = 1),
    'clientes',       coalesce((select jsonb_agg(to_jsonb(x)) from public.clientes x), '[]'::jsonb),
    'vehiculos',      coalesce((select jsonb_agg(to_jsonb(x)) from public.vehiculos x), '[]'::jsonb),
    'documentos',     coalesce((select jsonb_agg(to_jsonb(x)) from public.documentos x), '[]'::jsonb),
    'lineas',         coalesce((select jsonb_agg(to_jsonb(x)) from public.lineas_documento x), '[]'::jsonb),
    'ordenes',        coalesce((select jsonb_agg(to_jsonb(x)) from public.ordenes_trabajo x), '[]'::jsonb),
    'ordenes_lineas', coalesce((select jsonb_agg(to_jsonb(x)) from public.ordenes_lineas x), '[]'::jsonb),
    'ordenes_fotos',  coalesce((select jsonb_agg(to_jsonb(x)) from public.ordenes_fotos x), '[]'::jsonb),
    'envios',         coalesce((select jsonb_agg(to_jsonb(x)) from public.envios x), '[]'::jsonb),
    'usuarios',       coalesce((select jsonb_agg(jsonb_build_object(
                        'id', p.id, 'nombre', p.nombre, 'email', p.email, 'rol', p.rol))
                      from public.profiles p), '[]'::jsonb)
  );
end $$;

-- ---------------------------------------------------------------------
-- 13. Permisos finales (siempre al final)
-- ---------------------------------------------------------------------
-- Nada para usuarios sin sesión
revoke all on all tables in schema public from anon;
-- Las facturas, presupuestos y órdenes no se borran; los envíos no se modifican
revoke delete on public.documentos      from authenticated;
revoke delete on public.ordenes_trabajo from authenticated;
revoke update, delete on public.envios  from authenticated;
revoke all on public.contadores         from authenticated;

-- Funciones internas (triggers y numeración): nadie las llama desde la API
revoke execute on function public.handle_new_user()          from public, anon, authenticated;
revoke execute on function public.proteger_perfiles()        from public, anon, authenticated;
revoke execute on function public.documentos_antes_insert()  from public, anon, authenticated;
revoke execute on function public.documentos_antes_update()  from public, anon, authenticated;
revoke execute on function public.documentos_igic_cambiado() from public, anon, authenticated;
revoke execute on function public.lineas_recalcular()        from public, anon, authenticated;
revoke execute on function public.recalcular_documento(uuid) from public, anon, authenticated;
revoke execute on function public.ordenes_antes_insert()     from public, anon, authenticated;
revoke execute on function public.siguiente_numero(text)     from public, anon, authenticated;

-- Las usan las políticas de seguridad y la app: solo con sesión iniciada
revoke execute on function public.es_admin()        from public, anon;
grant  execute on function public.es_admin()        to authenticated;
revoke execute on function public.exportar_copia()  from public, anon;
grant  execute on function public.exportar_copia()  to authenticated;


-- =====================================================================
-- 14. Forma de cobro (antes "supabase-forma-pago.sql")
-- =====================================================================
alter table public.documentos add column if not exists forma_pago text;
alter table public.documentos drop constraint if exists documentos_forma_pago_check;
alter table public.documentos add constraint documentos_forma_pago_check
  check (forma_pago is null or forma_pago in ('efectivo','datafono','transferencia','bizum'));


-- =====================================================================
-- 15. Rol "Taller" (antes "supabase-rol-taller.sql")
-- =====================================================================
-- Rol "taller": solo ve, crea y modifica órdenes de trabajo; ve los presupuestos
-- (los que salen de las órdenes terminadas); no ve facturas ni la pestaña Clientes.
-- Puede usar los clientes y vehículos ya creados dentro de la orden (y la orden
-- guarda nuevos clientes/vehículos si hace falta), pero no puede borrar clientes.
-- Pasar un presupuesto a factura solo lo hace el administrador.

-- 1) Nuevo valor permitido en el rol
alter table public.profiles drop constraint if exists profiles_rol_check;
alter table public.profiles add constraint profiles_rol_check
  check (rol = any (array['administrador','usuario','taller']));

-- 2) Función auxiliar
create or replace function public.es_taller()
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and rol = 'taller')
$$;
revoke all on function public.es_taller() from public, anon;
grant execute on function public.es_taller() to authenticated;

-- 3) Documentos: el taller solo ve y crea presupuestos (no puede modificarlos ni borrarlos)
drop policy if exists documentos_leer on public.documentos;
create policy documentos_leer on public.documentos for select to authenticated
  using (not public.es_taller() or estado in ('presupuesto','rechazado'));

drop policy if exists documentos_crear on public.documentos;
create policy documentos_crear on public.documentos for insert to authenticated
  with check (not public.es_taller() or (estado = 'presupuesto' and rectifica_a is null));

drop policy if exists documentos_editar on public.documentos;
create policy documentos_editar on public.documentos for update to authenticated
  using (not public.es_taller()) with check (not public.es_taller());

-- 4) Líneas de documento: el taller solo las de presupuestos
drop policy if exists lineas_todo on public.lineas_documento;
create policy lineas_todo on public.lineas_documento for all to authenticated
  using (not public.es_taller() or exists (select 1 from public.documentos d
         where d.id = documento_id and d.estado in ('presupuesto','rechazado')))
  with check (not public.es_taller() or exists (select 1 from public.documentos d
         where d.id = documento_id and d.estado = 'presupuesto'));

-- 5) Clientes: el taller puede leer, crear y editar, pero no borrar
drop policy if exists clientes_todo on public.clientes;
drop policy if exists clientes_leer on public.clientes;
create policy clientes_leer on public.clientes for select to authenticated using (true);
drop policy if exists clientes_crear on public.clientes;
create policy clientes_crear on public.clientes for insert to authenticated with check (true);
drop policy if exists clientes_editar on public.clientes;
create policy clientes_editar on public.clientes for update to authenticated using (true) with check (true);
drop policy if exists clientes_borrar on public.clientes;
create policy clientes_borrar on public.clientes for delete to authenticated using (not public.es_taller());

-- 6) Envíos (WhatsApp/correo): el taller solo los de órdenes y presupuestos
drop policy if exists envios_leer on public.envios;
create policy envios_leer on public.envios for select to authenticated
  using (not public.es_taller() or orden_id is not null or exists (select 1 from public.documentos d
         where d.id = documento_id and d.estado in ('presupuesto','rechazado')));


-- =====================================================================
-- 16. Permisos de la función del rol Taller y del resumen
-- =====================================================================
grant select on public.resumen_panel to authenticated;
