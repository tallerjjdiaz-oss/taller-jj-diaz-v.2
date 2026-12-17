/* =====================================================================
   Capa de Supabase (solo se usa si hay VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY).
   La app trabaja siempre sobre el objeto D en memoria; aquí se carga D desde Supabase
   y, tras cada cambio, se comparan los datos con lo último guardado y se envía solo lo
   que ha cambiado (misma estrategia que la versión anterior, ya probada).
   Las reglas de negocio importantes también las hace cumplir la base de datos
   (numeración, factura emitida bloqueada, totales, permisos por rol).
   ===================================================================== */
import type { SupabaseClient } from '@supabase/supabase-js';
import { D, SB_URL, SB_KEY, hooks, setData, setSaveState, repaint, me, Data, Inv, OT, Cli, Usr, Rol, Emp, isPre, hoy, findCli, norm } from './store';
import * as store from './store';
import { toast } from './ui';

let sb: SupabaseClient;
async function client() {
  if (!sb) {
    const { createClient } = await import('@supabase/supabase-js');
    sb = createClient(SB_URL, SB_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
  }
  return sb;
}
const ck = <T extends { error: any }>(r: T): T => { if (r && r.error) throw r.error; return r; };
export function errMsg(e: any) {
  const m = (e && e.message) || String(e);
  if (e && e.code === '23505' && /documentos_numero/.test(m)) return 'Ya existe un documento con ese número.';
  if (e && e.code === '23505' && /ordenes_numero/.test(m)) return 'Ya existe una orden con ese número.';
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Sin conexión con el servidor. Los cambios se guardarán al volver internet.';
  if (/row-level security|permission denied/i.test(m)) return 'Tu usuario no tiene permiso para hacer esto.';
  return m;
}

/* ===== Conversión de estados y roles ===== */
const E2U: Record<string, Inv['est']> = { presupuesto: 'presupuesto', rechazado: 'rechazado', pendiente: 'enviada', cobrada: 'pagada' };
const U2E: Record<string, string> = { presupuesto: 'presupuesto', rechazado: 'rechazado', enviada: 'pendiente', pagada: 'cobrada' };
const R2U: Record<string, Rol> = { administrador: 'Administrador', usuario: 'Usuario', taller: 'Taller' };
const U2R: Record<Rol, string> = { Administrador: 'administrador', Usuario: 'usuario', Taller: 'taller' };
const n = (x: any) => x == null ? 0 : Number(x);
const ids = new Map<string, number>(); let nextId = 1;
const idOf = (u: string) => { if (!ids.has(u)) ids.set(u, nextId++); return ids.get(u)!; };

/* ===== Lectura ===== */
async function all(t: string): Promise<any[]> {
  let out: any[] = [], f = 0;
  const ord = t == 'lineas_documento' || t == 'ordenes_lineas' ? 'orden' : t == 'envios' ? 'enviado_en' : 'created_at';
  for (;;) {
    const { data, error } = await sb.from(t).select('*').order(ord, { ascending: true }).range(f, f + 999);
    if (error) throw error;
    out = out.concat(data); if (data.length < 1000) break; f += 1000;
  }
  return out;
}
const blobData = (b: Blob) => new Promise<string>(r => { const fr = new FileReader(); fr.onload = () => r(fr.result as string); fr.onerror = () => r(''); fr.readAsDataURL(b); });
async function dl(bucket: string, path?: string) {
  if (!path) return '';
  try { const { data, error } = await sb.storage.from(bucket).download(path); return error || !data ? '' : await blobData(data); } catch { return ''; }
}

type Snap = { cli: Map<string, string>; inv: Map<string, string>; ot: Map<string, string>; emp: string; img: { logo: string; firma: string } };
let S: Snap = { cli: new Map(), inv: new Map(), ot: new Map(), emp: '', img: { logo: '', firma: '' } };
let LOADED = false, myUid = '';

export async function loadAll() {
  await client();
  const [pr, em, cl, ve, dc, li, ots, otl, otf, env] = await Promise.all([
    all('profiles'), sb.from('empresa').select('*').eq('id', 1).single(), all('clientes'), all('vehiculos'),
    all('documentos'), all('lineas_documento'), all('ordenes_trabajo'), all('ordenes_lineas'), all('ordenes_fotos'), all('envios'),
  ]);
  if (em.error) throw em.error;
  const e = em.data, prevEmp = D.emp;
  const by = <T,>(arr: any[], k: string) => { const m: Record<string, T[]> = {}; arr.forEach(x => { (m[x[k]] = m[x[k]] || []).push(x); }); return m; };
  const vb = by<any>(ve, 'cliente_id'), lb = by<any>(li, 'documento_id'), olb = by<any>(otl, 'orden_id'), ofb = by<any>(otf, 'orden_id');
  const evd = by<any>(env.filter(x => x.documento_id), 'documento_id'), evo = by<any>(env.filter(x => x.orden_id), 'orden_id');
  const envs = (a?: any[]) => (a || []).slice().reverse().slice(0, 10).map(x => ({ uid: x.id, canal: x.canal, dest: x.destinatario || '', fecha: x.enviado_en }));
  const tipo = (t?: string) => t ? { t: (t == 'mano_obra' ? 'mo' : 'pieza') as 'mo' | 'pieza' } : {};

  const cli: Cli[] = cl.map(c => ({ id: idOf(c.id), uid: c.id, nombre: c.nombre, dni: c.nif || '', tel: c.telefono || '', dir: c.direccion || '', mail: c.email || '',
    vehs: (vb[c.id] || []).map(v => ({ mat: v.matricula || '', marca: v.marca || '', modelo: v.modelo || '', anio: v.anio || '', color: v.color || '' })) }));
  const inv: Inv[] = dc.map(r => {
    const ls = (lb[r.id] || []).map(l => ({ d: l.descripcion, c: n(l.cantidad), p: n(l.precio_unitario), ...(l.exento ? { ex: true } : l.igic_porcentaje != null ? { ig: n(l.igic_porcentaje) } : {}), ...tipo(l.tipo) }));
    return {
      id: idOf(r.id), uid: r.id, cid: r.cliente_id, num: r.numero, est: E2U[r.estado], cli: r.cliente_nombre, dni: r.cliente_nif || '', cdir: r.cliente_direccion || '', ctel: r.cliente_telefono || '', cmail: r.cliente_email || '',
      mat: r.matricula || '', marca: r.marca || '', modelo: r.modelo || '', anio: r.anio || '', km: r.kilometros || '', color: r.color || '', veh: ((r.marca || '') + ' ' + (r.modelo || '')).trim(),
      fecha: r.fecha, venc: r.vencimiento || '', igic: n(r.igic_porcentaje), notas: r.notas || '', entr: r.fecha_entrega_prevista || '', valid: r.validez_dias || 12,
      rect: r.rectifica_a || undefined, rmot: r.motivo_rectificacion || undefined, exen: r.motivo_exencion || '', fpago: r.fecha_cobro || undefined, fpm: r.forma_pago || undefined, frech: r.fecha_rechazo || undefined,
      emp: { nombre: r.emisor_nombre || '', cif: r.emisor_cif || '', tel: r.emisor_telefono || '', mail: r.emisor_email || '', dir: r.emisor_direccion || '' },
      lin: ls.length ? ls : [{ d: '', c: 1, p: 0 }], envios: envs(evd[r.id]),
    };
  });
  const prevFot: Record<string, string> = {}; D.ot.forEach(o => o.fotos.forEach(f => { if (f.path && f.data) prevFot[f.path] = f.data; }));
  const ot: OT[] = ots.map(r => {
    const pd = r.presupuesto_id ? inv.find(i => i.uid == r.presupuesto_id) : null;
    return {
      id: idOf(r.id), uid: r.id, cid: r.cliente_id, num: r.numero, fecha: r.fecha, entr: r.fecha_entrega_prevista || '', cli: r.cliente_nombre, dni: r.cliente_nif || '', cdir: r.cliente_direccion || '', ctel: r.cliente_telefono || '', cmail: r.cliente_email || '',
      mat: r.matricula || '', marca: r.marca || '', modelo: r.modelo || '', anio: r.anio || '', km: r.kilometros || '', color: r.color || '', veh: ((r.marca || '') + ' ' + (r.modelo || '')).trim(),
      notas: r.observaciones || '', igic: n(r.igic_porcentaje), lin: (olb[r.id] || []).map(l => ({ d: l.descripcion, c: n(l.cantidad), p: n(l.precio_unitario), ...tipo(l.tipo) })),
      fotos: (ofb[r.id] || []).sort((a, b) => a.orden - b.orden).map(f => ({ id: f.id, path: f.path, data: prevFot[f.path] || '' })),
      pres: pd ? pd.num : '', term: !!r.terminada, fterm: r.fecha_terminada || '', firma: r.firma_cliente || '', ffirma: '', emp: {}, envios: envs(evo[r.id]),
    };
  });
  const usr: Usr[] = pr.map(p => ({ id: idOf(p.id), uid: p.id, nombre: p.nombre || '', email: p.email || '', pass: '', rol: R2U[p.rol] || 'Usuario' }));
  const emp: Emp = { nombre: e.nombre || '', cif: e.cif || '', tel: e.telefono || '', mail: e.email || '', dir: e.direccion || '', lopd: e.lopd || '', logo: '', firma: '', logo_path: e.logo_path || '', firma_path: e.firma_path || '' };
  for (const k of ['logo', 'firma'] as const) {
    const pk = (k + '_path') as 'logo_path' | 'firma_path';
    emp[k] = emp[pk] && prevEmp[pk] == emp[pk] && prevEmp[k] ? prevEmp[k] : await dl('empresa', emp[pk]);
  }
  setData({ cli, inv, ot, usr, emp });
  S = { cli: new Map(cli.map(c => [c.uid!, keyCli(c)])), inv: new Map(inv.map(i => [i.uid!, keyDoc(i)])), ot: new Map(ot.map(o => [o.uid!, keyOT(o)])), emp: empKey(), img: { logo: emp.logo, firma: emp.firma } };
  const u = usr.find(x => x.uid == myUid) || null;
  store.setMe(u);
  LOADED = true; dirty = false; setSaveState('ok');
}

/** Fotos de una orden: se descargan al abrirla (no al arrancar, para ir rápido). */
export async function loadFotos(o: OT) {
  const miss = o.fotos.filter(f => f.path && !f.data); if (!miss.length) return;
  await client(); await Promise.all(miss.map(async f => { f.data = await dl('fotos', f.path); })); repaint();
}
export async function loadAllFotos() { for (const o of D.ot) await loadFotos(o); }

/* ===== Escritura: compara con lo último guardado y envía solo los cambios ===== */
const rowCli = (c: Cli) => ({ nombre: c.nombre, nif: c.dni || null, telefono: c.tel || null, direccion: c.dir || null, email: c.mail || null });
function vehRows(c: Cli, cid: string) {
  const seen = new Set<string>(), out: any[] = [];
  c.vehs.forEach(v => { if (!(v.mat || v.marca || v.modelo)) return; const k = norm(v.mat); if (k) { if (seen.has(k)) return; seen.add(k); } out.push({ cliente_id: cid, matricula: v.mat || '', marca: v.marca || null, modelo: v.modelo || null, anio: v.anio || null, color: v.color || null }); });
  return out;
}
const keyCli = (c: Cli) => JSON.stringify([rowCli(c), vehRows(c, '')]);
const cliOfDoc = (x: { cid?: string | null; cli: string; mat: string }) => (x.cid ? D.cli.find(c => c.uid == x.cid) : null) || findCli(x.cli, x.mat) || null;
function rowDoc(i: Inv) {
  const e = i.emp || {}, cc: any = cliOfDoc(i) || {};
  return {
    numero: i.num, estado: U2E[i.est], cliente_nombre: i.cli, cliente_nif: i.dni || null, cliente_direccion: (i.cdir ?? cc.dir) || null, cliente_telefono: (i.ctel ?? cc.tel) || null, cliente_email: (i.cmail ?? cc.mail) || null,
    matricula: i.mat || null, marca: i.marca || null, modelo: i.modelo || null, anio: i.anio || null, kilometros: i.km || null, color: i.color || null,
    emisor_nombre: e.nombre || null, emisor_cif: e.cif || null, emisor_telefono: e.tel || null, emisor_email: e.mail || null, emisor_direccion: e.dir || null,
    forma_pago: i.est == 'pagada' ? (i.fpm || null) : null, fecha: i.fecha || hoy(), vencimiento: i.venc || null, igic_porcentaje: i.igic ?? 7, notas: i.notas || null,
    ...(i.rect ? { rectifica_a: i.rect, motivo_rectificacion: i.rmot || null } : {}), ...(i.exen ? { motivo_exencion: i.exen } : {}),
    ...(i.entr ? { fecha_entrega_prevista: i.entr } : {}), ...(i.valid && isPre(i) ? { validez_dias: +i.valid } : {}),
  };
}
const linRows = (i: { lin: Inv['lin'] }, uid: string, key: 'documento_id' | 'orden_id', withIg: boolean) => i.lin.filter(l => (l.d || '').trim() || +l.p).map((l, k) => ({
  [key]: uid, orden: k, descripcion: l.d || '', cantidad: +l.c || 0, precio_unitario: +l.p || 0,
  ...(withIg ? { igic_porcentaje: l.ex ? null : (l.ig == null ? null : +l.ig), exento: !!l.ex } : {}),
  tipo: l.t == 'mo' ? 'mano_obra' : l.t == 'pieza' ? 'pieza' : null,
}));
const keyDoc = (i: Inv) => JSON.stringify([rowDoc(i), linRows(i, '', 'documento_id', true)]);
function rowOT(o: OT) {
  const cc: any = cliOfDoc(o) || {};
  return {
    numero: o.num, fecha: o.fecha || hoy(), cliente_nombre: o.cli, cliente_nif: o.dni || null, cliente_telefono: o.ctel || null, cliente_email: o.cmail || null, cliente_direccion: (o.cdir ?? cc.dir) || null,
    matricula: o.mat || null, marca: o.marca || null, modelo: o.modelo || null, anio: o.anio || null, kilometros: o.km || null, color: o.color || null, observaciones: o.notas || null,
    igic_porcentaje: o.igic ?? 7, ...(o.entr ? { fecha_entrega_prevista: o.entr } : {}), terminada: !!o.term, fecha_terminada: o.fterm || null, firma_cliente: o.firma || null,
  };
}
const fotoIds = (o: OT) => o.fotos.map(f => f.path || 'new:' + f.id);
const keyOT = (o: OT) => JSON.stringify([rowOT(o), linRows(o, '', 'orden_id', false), fotoIds(o), o.pres || '']);
const empKey = () => JSON.stringify([D.emp.nombre, D.emp.cif, D.emp.tel, D.emp.mail, D.emp.dir, D.emp.lopd]);

async function syncFotos(o: OT, oldIds: string[]) {
  const keep = new Set(o.fotos.map(f => f.path).filter(Boolean) as string[]);
  const gone = oldIds.filter(x => !x.startsWith('new:') && !keep.has(x));
  if (gone.length) { ck(await sb.from('ordenes_fotos').delete().eq('orden_id', o.uid!).in('path', gone)); ck(await sb.storage.from('fotos').remove(gone)); }
  let k = 0;
  for (const f of o.fotos) {
    if (!f.path && f.data) {
      const path = o.uid + '/' + f.id + '.jpg', blob = await (await fetch(f.data)).blob();
      ck(await sb.storage.from('fotos').upload(path, blob, { contentType: 'image/jpeg', upsert: true }));
      ck(await sb.from('ordenes_fotos').insert({ orden_id: o.uid, path, orden: k }));
      f.path = path;
    }
    k++;
  }
}
async function syncEnvios(x: Inv | OT, col: 'documento_id' | 'orden_id') {
  for (const v of (x.envios || []).filter(v => !v.uid)) {
    const { data } = ck(await sb.from('envios').insert({ [col]: x.uid, canal: v.canal, destinatario: v.dest || null }).select('id').single());
    v.uid = (data as any).id;
  }
}

async function doSync() {
  for (const c of D.cli) {
    if (!c.uid) c.uid = crypto.randomUUID();
    const k = keyCli(c), old = S.cli.get(c.uid);
    if (old === undefined) { ck(await sb.from('clientes').insert({ id: c.uid, ...rowCli(c) })); const vr = vehRows(c, c.uid); if (vr.length) ck(await sb.from('vehiculos').insert(vr)); }
    else if (old !== k) { ck(await sb.from('clientes').update(rowCli(c)).eq('id', c.uid)); ck(await sb.from('vehiculos').delete().eq('cliente_id', c.uid)); const vr = vehRows(c, c.uid); if (vr.length) ck(await sb.from('vehiculos').insert(vr)); }
    S.cli.set(c.uid, k);
  }
  for (const uid of [...S.cli.keys()]) if (!D.cli.some(c => c.uid == uid)) { ck(await sb.from('clientes').delete().eq('id', uid)); S.cli.delete(uid); }

  for (const i of D.inv) {
    if (!i.uid) i.uid = crypto.randomUUID();
    const key = keyDoc(i), old = S.inv.get(i.uid);
    if (old === undefined) {
      const cc = cliOfDoc(i), r = rowDoc(i);
      ck(await sb.from('documentos').insert({ id: i.uid, ...r, cliente_id: cc?.uid || null, fecha_cobro: i.fpago || null, fecha_rechazo: i.frech || null }));
      const lr = linRows(i, i.uid, 'documento_id', true); if (lr.length) ck(await sb.from('lineas_documento').insert(lr));
      i.cid = cc?.uid || null;
    } else if (old !== key) {
      ck(await sb.from('documentos').update(rowDoc(i)).eq('id', i.uid));
      if (JSON.stringify(JSON.parse(old)[1]) !== JSON.stringify(linRows(i, '', 'documento_id', true))) {
        ck(await sb.from('lineas_documento').delete().eq('documento_id', i.uid));
        const lr = linRows(i, i.uid, 'documento_id', true); if (lr.length) ck(await sb.from('lineas_documento').insert(lr));
      }
    }
    S.inv.set(i.uid, keyDoc(i));
    await syncEnvios(i, 'documento_id');
  }

  for (const o of D.ot) {
    if (!o.uid) o.uid = crypto.randomUUID();
    const key = keyOT(o), old = S.ot.get(o.uid), pd = o.pres ? D.inv.find(i => i.num == o.pres) : null;
    if (old === undefined) {
      const cc = cliOfDoc(o);
      ck(await sb.from('ordenes_trabajo').insert({ id: o.uid, ...rowOT(o), cliente_id: cc?.uid || null, presupuesto_id: pd?.uid || null }));
      const lr = linRows(o, o.uid, 'orden_id', false); if (lr.length) ck(await sb.from('ordenes_lineas').insert(lr));
      await syncFotos(o, []); o.cid = cc?.uid || null;
    } else if (old !== key) {
      const ov = JSON.parse(old);
      ck(await sb.from('ordenes_trabajo').update({ ...rowOT(o), presupuesto_id: pd?.uid || null }).eq('id', o.uid));
      if (JSON.stringify(ov[1]) !== JSON.stringify(linRows(o, '', 'orden_id', false))) {
        ck(await sb.from('ordenes_lineas').delete().eq('orden_id', o.uid));
        const lr = linRows(o, o.uid, 'orden_id', false); if (lr.length) ck(await sb.from('ordenes_lineas').insert(lr));
      }
      await syncFotos(o, ov[2]);
    }
    S.ot.set(o.uid, keyOT(o));
    await syncEnvios(o, 'orden_id');
  }

  if (empKey() !== S.emp) {
    ck(await sb.from('empresa').update({ nombre: D.emp.nombre || 'Taller J.J Díaz', cif: D.emp.cif || null, telefono: D.emp.tel || null, email: D.emp.mail || null, direccion: D.emp.dir || null, lopd: D.emp.lopd || null }).eq('id', 1));
    S.emp = empKey();
  }
  for (const k of ['logo', 'firma'] as const) {
    if ((D.emp[k] || '') === (S.img[k] || '')) continue;
    const path = k + '.png', pk = (k + '_path') as 'logo_path' | 'firma_path';
    if (D.emp[k]) {
      const b = await (await fetch(D.emp[k])).blob();
      ck(await sb.storage.from('empresa').upload(path, b, { upsert: true, contentType: 'image/png' }));
      ck(await sb.from('empresa').update({ [pk]: path }).eq('id', 1)); D.emp[pk] = path;
    } else {
      ck(await sb.storage.from('empresa').remove([path]));
      ck(await sb.from('empresa').update({ [pk]: null }).eq('id', 1)); D.emp[pk] = '';
    }
    S.img[k] = D.emp[k] || '';
  }
}

let dirty = false, busy = false, again = false, T: any;
export const isDirty = () => dirty || busy;
function syncSoon() { dirty = true; setSaveState('busy'); clearTimeout(T); T = setTimeout(syncNow, 400); }
export async function syncNow() {
  clearTimeout(T);
  if (!LOADED || !dirty) return;
  if (busy) { again = true; return; }
  busy = true;
  try { dirty = false; await doSync(); setSaveState('ok'); }
  catch (e: any) {
    dirty = true; setSaveState('err');
    const m = errMsg(e);
    if (e && ['23505', 'P0001', '23503', '42501'].includes(e.code)) { toast('No se ha guardado: ' + m + ' Se recargan los datos.'); try { dirty = false; await loadAll(); } catch { /* */ } }
    else toast('No se ha podido guardar: ' + m);
  } finally { busy = false; if (again) { again = false; syncNow(); } }
}
hooks.sync = syncSoon;
addEventListener('online', () => { if (dirty) syncNow(); });

/* Al volver a la app (otro dispositivo pudo cambiar algo) se recargan los datos si no hay nada pendiente */
let lastLoad = Date.now();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState == 'visible' && LOADED && !dirty && !busy && Date.now() - lastLoad > 60000) { lastLoad = Date.now(); loadAll().catch(() => {}); }
});

/* ===== Sesión ===== */
export async function cloudInit() {
  await client();
  const { data } = await sb.auth.getSession();
  if (data.session) {
    myUid = data.session.user.id;
    try { await loadAll(); } catch (e) { setSaveState('err'); toast('No se pudieron cargar los datos: ' + errMsg(e)); }
  }
}
export async function cloudLogin(email: string, pass: string): Promise<string> {
  await client();
  const { data, error } = await sb.auth.signInWithPassword({ email: email.trim(), password: pass });
  if (error) return /network|fetch/i.test(error.message) ? 'Sin conexión con el servidor.' : 'Correo o contraseña incorrectos.';
  myUid = data.user.id;
  try { await loadAll(); } catch (e) { return 'Has entrado, pero no se pudieron cargar los datos: ' + errMsg(e); }
  if (!me) return 'Tu usuario no tiene perfil en la base de datos. Pide a un administrador que lo revise.';
  return '';
}
export async function cloudLogout() {
  if (dirty || busy) { await syncNow(); }
  await sb?.auth.signOut();
  LOADED = false; myUid = '';
  setData({ inv: [], cli: [], ot: [], usr: [], emp: D.emp });
}

/* ===== Usuarios (función segura "usuarios" del servidor) ===== */
async function fn(body: any) {
  await client();
  const { data, error } = await sb.functions.invoke('usuarios', { body });
  if (error) { let m = error.message; try { const j = await (error as any).context.json(); if (j?.error) m = j.error; } catch { /* */ } throw new Error(m); }
  if (data?.error) throw new Error(data.error);
  return data;
}
export async function userSave(u: { uid?: string; nombre: string; email: string; pass: string; rol: Rol }) {
  await syncNow();
  if (!u.uid) await fn({ action: 'crear', email: u.email, password: u.pass, nombre: u.nombre, rol: U2R[u.rol] });
  else {
    ck(await sb.from('profiles').update({ nombre: u.nombre, rol: U2R[u.rol] }).eq('id', u.uid));
    if (u.pass) await fn({ action: 'password', id: u.uid, password: u.pass });
  }
  await loadAll();
}
export async function userRol(u: Usr, rol: Rol) { await client(); ck(await sb.from('profiles').update({ rol: U2R[rol] }).eq('id', u.uid!)); await loadAll(); }
export async function userDelete(u: Usr) { await fn({ action: 'borrar', id: u.uid }); await loadAll(); }

/* Para la copia: datos tal cual están en memoria, con todas las fotos descargadas */
export async function prepareBackup(): Promise<Data> { await syncNow(); await loadAllFotos(); return D; }
