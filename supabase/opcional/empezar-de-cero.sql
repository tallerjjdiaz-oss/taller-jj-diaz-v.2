-- =====================================================================
-- TALLER J.J DÍAZ · EMPEZAR DE CERO
--
-- ⚠️  BORRA PARA SIEMPRE todos los datos de la app en ESTE proyecto de Supabase:
--     usuarios (también sus accesos), facturas, presupuestos, rectificativas,
--     órdenes de trabajo, clientes, vehículos, envíos, numeración y datos de la empresa.
--     No se puede deshacer. Si dudas, descarga antes una copia de seguridad.
--
-- NO borra: las tablas, las reglas ni la función "usuarios" (la app sigue funcionando).
-- NO borra los ARCHIVOS (fotos, logo, firma, PDF): Supabase no deja borrarlos por SQL.
--     Vacíalos en Storage (ver GUIA.md, "Empezar de cero").
--
-- Cuándo usarlo: solo en un proyecto que YA tenía datos. En un proyecto nuevo no hace falta.
-- Orden: 1) migración (esquema_completo)  2) este archivo  3) vaciar Storage  4) crear tu administrador.
-- Cómo: Supabase > SQL Editor > New query > pega TODO > Run.
-- =====================================================================

begin;

-- 1. Datos de la app (de hijos a padres)
delete from public.envios;
delete from public.ordenes_fotos;
delete from public.ordenes_lineas;
delete from public.ordenes_trabajo;
delete from public.lineas_documento;
delete from public.documentos;
delete from public.vehiculos;
delete from public.clientes;

-- 2. Numeración: la próxima factura será FAC-AAAA-0001, el próximo presupuesto PRE-AAAA-0001, etc.
delete from public.contadores;

-- 3. Empresa: vuelve a los valores iniciales (se rellena luego en Administración → Empresa)
update public.empresa
   set nombre = 'Taller J.J Díaz', cif = null, telefono = null, email = null, direccion = null,
       lopd = null, logo_path = null, firma_path = null
 where id = 1;
insert into public.empresa (id) values (1) on conflict (id) do nothing;

-- 4. Usuarios: se borran todos los accesos y sus perfiles.
--    La protección "debe quedar al menos un administrador" se desactiva solo durante este paso.
alter table public.profiles disable trigger profiles_proteger;
delete from auth.users;            -- los perfiles se borran en cascada
delete from public.profiles;       -- por si quedara alguno suelto
alter table public.profiles enable trigger profiles_proteger;

commit;

-- Comprobación: todo debe salir a 0 (y empresa = 1)
select
  (select count(*) from auth.users)               as usuarios,
  (select count(*) from public.profiles)          as perfiles,
  (select count(*) from public.clientes)          as clientes,
  (select count(*) from public.documentos)        as facturas_y_presupuestos,
  (select count(*) from public.ordenes_trabajo)   as ordenes,
  (select count(*) from public.contadores)        as contadores,
  (select count(*) from public.empresa)           as empresa;

-- El PRIMER usuario que crees después (Authentication → Users → Add user) será Administrador.
