import { useSyncExternalStore } from 'react';

/* ===== Tipos (mismo formato de datos que la app actual, para que sus copias de seguridad se puedan importar) ===== */
/* Modo nube: si hay URL y clave de Supabase (archivo .env o secretos de GitHub) la app usa Supabase; si no, guarda en este dispositivo. */
export const SB_URL = (import.meta.env.VITE_SUPABASE_URL || '').trim();
export const SB_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();
export const CLOUD = !!(SB_URL && SB_KEY);
/* Enlace con la capa de Supabase (cloud.ts) sin importarla aquí */
export const hooks: { sync: null | (() => void); save: null | (() => void) } = { sync: null, save: null };

export type Veh = { mat: string; marca: string; modelo: string; anio: string; color: string };
export type Cli = { _u?: number; uid?: string; id: number; nombre: string; dni: string; tel: string; dir: string; mail: string; vehs: Veh[] };
export type Lin = { d: string; c: number; p: number; t?: 'pieza' | 'mo'; ig?: number; ex?: boolean };
export type Emp = { _u?: number; nombre: string; cif: string; tel: string; mail: string; dir: string; lopd: string; logo: string; firma: string; logo_path?: string; firma_path?: string };
export type Envio = { uid?: string; canal: string; dest: string; fecha: string };
export type Est = 'presupuesto' | 'rechazado' | 'enviada' | 'pagada';
export type Inv = {
  _u?: number; uid?: string; cid?: string | null; id: number; num: string; est: Est; cli: string; dni: string; cdir?: string; ctel?: string; cmail?: string;
  mat: string; marca: string; modelo: string; anio: string; km: string; color: string; veh: string;
  fecha: string; venc: string; igic: number; notas: string; lin: Lin[];
  entr?: string; valid?: number; exen?: string; rect?: string; rmot?: string;
  fpago?: string; fpm?: string; frech?: string; emp?: Partial<Emp>; envios?: Envio[];
};
export type Foto = { id: string; data: string; path?: string };
export type OT = {
  _u?: number; uid?: string; cid?: string | null; id: number; num: string; fecha: string; entr: string; cli: string; dni: string; cdir: string; ctel: string; cmail: string;
  mat: string; marca: string; modelo: string; anio: string; km: string; color: string; veh: string;
  notas: string; igic: number; lin: Lin[]; fotos: Foto[]; pres: string; term: boolean; fterm: string;
  firma: string; ffirma: string; emp?: Partial<Emp>; envios?: Envio[];
};
export type Rol = 'Administrador' | 'Usuario' | 'Taller';
export type Usr = { _u?: number; uid?: string; id: number; nombre: string; email: string; pass: string; rol: Rol };
/** _del: registros borrados ("cli:123" → cuándo), para que al juntar los cambios de dos dispositivos no reaparezcan */
export type Data = { inv: Inv[]; cli: Cli[]; ot: OT[]; usr: Usr[]; emp: Emp; _del?: Record<string, number> };

const EMP0: Emp = { nombre: 'Taller J.J Díaz', cif: '', tel: '', mail: '', dir: '', lopd: '', logo: '', firma: '' };
export let D: Data = { inv: [], cli: [], ot: [], usr: [], emp: { ...EMP0 } };

export type SaveState = 'ok' | 'busy' | 'err';
let ver = 0, saveState: SaveState = 'ok';
const subs = new Set<() => void>();
const emit = () => { ver++; subs.forEach(f => f()); };
export const subscribe = (f: () => void) => { subs.add(f); return () => subs.delete(f); };
export const useStore = () => useSyncExternalStore(subscribe, () => ver);
export const getSaveState = () => saveState;

/** Llamar después de cambiar D: repinta y guarda. */
export function commit() { emit(); if (CLOUD) hooks.sync?.(); else hooks.save?.(); }
export function setSaveState(s: SaveState) { saveState = s; emit(); }
export function setData(d: Data) { D = d; emit(); }
export const repaint = () => emit();

/** Modo nube: carga desde Supabase. Modo archivo: lo abre la bóveda (vault.ts) desde la pantalla de desbloqueo. */
export async function loadData() {
  if (CLOUD) { const c = await import('./cloud'); await c.cloudInit(); }
  emit();
}

export function normalize(d: any): Data {
  const out: Data = { inv: d.inv || [], cli: d.cli || [], ot: d.ot || [], usr: d.usr || [], emp: { ...EMP0, ...(d.emp || {}) }, _del: { ...(d._del || {}) } };
  out.cli.forEach((c: any) => {
    if (!Array.isArray(c.vehs)) { c.vehs = (c.mat || c.veh) ? [{ mat: c.mat || '', mod: c.veh || '' }] : []; delete c.mat; delete c.veh; }
    c.vehs = c.vehs.map((v: any) => {
      if (v.marca == null) { const p = String(v.mod || '').trim().split(/\s+/).filter(Boolean); return { mat: v.mat || '', marca: p.shift() || '', modelo: p.join(' '), anio: v.anio || '', color: v.color || '' }; }
      return { mat: v.mat || '', marca: v.marca || '', modelo: v.modelo || '', anio: v.anio || '', color: v.color || '' };
    });
    ['dni', 'tel', 'dir', 'mail'].forEach(k => { if (c[k] == null) c[k] = ''; });
  });
  out.inv.forEach((i: any) => {
    if (!['presupuesto', 'rechazado', 'enviada', 'pagada'].includes(i.est)) i.est = 'enviada';
    if (!Array.isArray(i.lin) || !i.lin.length) i.lin = [{ d: '', c: 1, p: 0 }];
    i.lin = i.lin.map((l: any) => ({ ...l, c: +l.c || 0, p: +l.p || 0 }));
    if (!i.marca && !i.modelo && i.veh) { const p = String(i.veh).trim().split(/\s+/); i.marca = p.shift() || ''; i.modelo = p.join(' '); }
    ['mat', 'marca', 'modelo', 'anio', 'km', 'color', 'veh', 'notas', 'dni', 'venc'].forEach(k => { if (i[k] == null) i[k] = ''; });
    if (i.igic == null) i.igic = 7;
    if (i.est == 'pagada' && !i.fpago) i.fpago = i.fecha;
  });
  out.ot.forEach((o: any) => { o.fotos = (o.fotos || []).filter((f: any) => f && (f.data || f.id)); o.lin = o.lin || []; if (o.igic == null) o.igic = 7; });
  out.usr = out.usr.filter((u: any) => u && u.nombre).map((u: any) => ({ ...(u._u ? { _u: u._u } : {}), id: u.id, nombre: u.nombre, email: u.email || '', pass: u.pass || '', rol: (['Administrador', 'Usuario', 'Taller'].includes(u.rol) ? u.rol : 'Usuario') as Rol }));
  return out;
}

/* ===== Utilidades ===== */
export const eur = (n: number) => (+n || 0).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' });
export const pct = (x: number) => String(x).replace('.', ',');
export const pad2 = (n: number) => String(n).padStart(2, '0');
export const hoy = () => { const d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); };
export const vencDef = (f?: string) => { const d = new Date((f || hoy()) + 'T12:00:00'); d.setDate(d.getDate() + 30); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); };
export const fdate = (s?: string) => s ? new Date(s + (s.length == 10 ? 'T12:00:00' : '')).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
export const norm = (s?: string) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[\s.-]/g, '');
export const match = (t: string, q: string) => { const a = t.toLowerCase(); return a.includes(q.toLowerCase()) || norm(t).includes(norm(q)); };
export const isPre = (i: Inv) => i.est == 'presupuesto' || i.est == 'rechazado';
export const newId = () => Date.now() * 100 + Math.floor(Math.random() * 100);
export const uuid = () => (crypto as any).randomUUID ? crypto.randomUUID() : 'f' + Date.now() + Math.random().toString(16).slice(2);
export const FP: Record<string, string> = { efectivo: 'Efectivo', datafono: 'Datáfono', transferencia: 'Transferencia', bizum: 'Bizum' };
export const IGOPT = [0, 3, 7, 9.5, 15, 20];

/* ===== Numeración: FAC / PRE / REC / OT -año- 0001 ===== */
export type NumKind = 'factura' | 'presupuesto' | 'rectificativa' | 'ot';
export function nextNum(t: NumKind) {
  const pre = { factura: 'FAC', presupuesto: 'PRE', rectificativa: 'REC', ot: 'OT' }[t] + '-' + new Date().getFullYear() + '-';
  const list: { num: string }[] = t == 'ot' ? D.ot : D.inv;
  const n = list.reduce((m, x) => { const s = String(x.num || ''); return s.startsWith(pre) ? Math.max(m, parseInt(s.slice(pre.length)) || 0) : m; }, 0);
  return pre + String(n + 1).padStart(4, '0');
}

/* ===== Cálculo exacto en céntimos: importe por línea al céntimo; IGIC = suma por tipo de redondeo(base × %) ===== */
const rdiv = (n: number, d: number) => { const g = n < 0 ? -1 : 1; return g * Math.floor((2 * Math.abs(n) + d) / (2 * d)); };
const m3 = (x: number) => { const g = x < 0 ? -1 : 1; return g * Math.round(Math.abs(+x || 0) * 1000 + 1e-9); };
export const lineRate = (l: Lin, docRate: number) => l.ex ? null : (l.ig == null ? docRate : +l.ig);
export type Calc = { ls: number[]; base: number; ig: number; gr: { r: number; b: number; ig: number }[]; ex: number; total: number };
export function calc(x: { lin: Lin[]; igic?: number }): Calc {
  const rate = x.igic == null ? 7 : +x.igic;
  const lc = x.lin.map(l => rdiv(m3(l.c) * m3(l.p), 1e4));
  const g: Record<string, number> = {}; let base = 0, ex = 0;
  x.lin.forEach((l, n) => { base += lc[n]; const r = lineRate(l, rate); if (r == null) ex += lc[n]; else g[r] = (g[r] || 0) + lc[n]; });
  let igc = 0;
  const gr = Object.keys(g).map(r => { const q = rdiv(g[r] * Math.round(+r * 100), 1e4); igc += q; return { r: +r, b: g[r] / 100, ig: q / 100 }; }).sort((a, b) => b.r - a.r);
  return { ls: lc.map(v => v / 100), base: base / 100, ig: igc / 100, gr, ex: ex / 100, total: (base + igc) / 100 };
}
export const tot = (i: { lin: Lin[]; igic?: number }) => calc(i).total;

/** Números repetidos (solo puede pasar si dos dispositivos crean un documento a la vez sin verse) */
export function duplicates() {
  const g = new Map<string, (Inv | OT)[]>();
  [...D.inv, ...D.ot].forEach(x => { const k = x.num.toLowerCase(); g.set(k, [...(g.get(k) || []), x]); });
  return [...g.values()].filter(a => a.length > 1);
}
/** Da el siguiente número libre al documento más reciente de un grupo repetido */
export function renumber(x: Inv | OT) {
  const isOT = D.ot.includes(x as OT), old = x.num;
  x.num = nextNum(isOT ? 'ot' : old.startsWith('PRE') ? 'presupuesto' : old.startsWith('REC') ? 'rectificativa' : 'factura');
  if (!isOT) D.ot.forEach(o => { if (o.pres == old) o.pres = x.num; });
  commit(); return x.num;
}

/* ===== Clientes ===== */
export const findCli = (n?: string, m?: string) => D.cli.find(c => (norm(n) && norm(c.nombre) == norm(n)) || (norm(m) && c.vehs.some(v => norm(v.mat) == norm(m))));
export const cliOf = (name: string) => D.cli.find(c => norm(c.nombre) == norm(name));
/** Al guardar un documento: crea el cliente si no existe o le añade el vehículo nuevo. */
export function upsertCliFromDoc(o: { cli: string; dni: string; cdir?: string; ctel?: string; cmail?: string; mat: string; marca: string; modelo: string; anio: string; color: string; veh: string }) {
  const hasV = (o.mat || '').trim() || (o.veh || '').trim();
  const nv: Veh = { mat: o.mat, marca: o.marca, modelo: o.modelo, anio: o.anio, color: o.color };
  const ex = findCli(o.cli, o.mat);
  if (ex) {
    ex.dni = ex.dni || o.dni; ex.dir = ex.dir || o.cdir || ''; ex.tel = ex.tel || o.ctel || ''; ex.mail = ex.mail || o.cmail || '';
    if (hasV && !ex.vehs.some(v => (norm(v.mat) && norm(v.mat) == norm(o.mat)) || (!norm(o.mat) && norm(v.marca + v.modelo) == norm(o.veh)))) ex.vehs.push(nv);
  } else D.cli.push({ id: newId(), nombre: o.cli, dni: o.dni, dir: o.cdir || '', tel: o.ctel || '', mail: o.cmail || '', vehs: hasV ? [nv] : [] });
}
export const empSnap = (): Partial<Emp> => { const { logo, firma, ...r } = D.emp; return r; };

/* ===== Copia de seguridad (mismo formato que la app actual: {app:'jjd-backup', data}) ===== */
export function backupBlob() {
  const pr = D.inv.filter(i => isPre(i)).length, nv = D.cli.reduce((a, c) => a + c.vehs.length, 0);
  const resumen = { facturas: D.inv.length - pr, presupuestos: pr, clientes: D.cli.length, vehiculos: nv, ordenes: D.ot.length, usuarios: D.usr.length };
  return { blob: new Blob([JSON.stringify({ app: 'jjd-backup', v: 3, fecha: new Date().toISOString(), resumen, data: D })], { type: 'application/json' }), resumen };
}
export function parseBackup(j: any): Data | null {
  const d = j && j.app == 'jjd-backup' ? j.data : (j && j.inv ? j : null);
  if (!d || !Array.isArray(d.inv) || !Array.isArray(d.cli)) return null;
  return normalize(JSON.parse(JSON.stringify(d)));
}
/** Añade lo que falta; lo que ya existe (mismo número) no se toca. */
export function importMerge(d: Data) {
  d = JSON.parse(JSON.stringify(d));
  const clean = (x: any) => { delete x.uid; delete x.cid; (x.fotos || []).forEach((f: any) => delete f.path); (x.envios || []).forEach((v: any) => delete v.uid); };
  [...d.cli, ...d.inv, ...d.ot, ...d.usr].forEach(clean);
  if (CLOUD) d.usr = [];
  let nC = 0, nI = 0, nO = 0, sk = 0, k = 0;
  d.cli.forEach(c => {
    const ex = findCli(c.nombre, (c.vehs[0] || {} as Veh).mat);
    if (ex) c.vehs.forEach(v => { if (!ex.vehs.some(x => norm(x.mat) && norm(x.mat) == norm(v.mat))) ex.vehs.push(v); });
    else { D.cli.push({ ...c, id: newId() + k++ }); nC++; }
  });
  d.inv.forEach(i => { if (!i.num || D.inv.some(x => x.num.toLowerCase() == i.num.toLowerCase())) { sk++; return; } D.inv.push({ ...i, id: newId() + k++ }); nI++; });
  d.ot.forEach(o => { if (!o.num || D.ot.some(x => x.num.toLowerCase() == o.num.toLowerCase())) { sk++; return; } D.ot.push({ ...o, id: newId() + k++ }); nO++; });
  d.usr.forEach(u => { if (!D.usr.some(x => norm(x.email || x.nombre) == norm(u.email || u.nombre))) D.usr.push({ ...u, id: newId() + k++ }); });
  const E = D.emp as any; (Object.keys(d.emp) as (keyof Emp)[]).forEach(f => { if (f != '_u' && !E[f] && d.emp[f]) E[f] = d.emp[f]; });
  commit();
  return { nC, nI, nO, sk };
}
export function importReplace(d: Data) { if (CLOUD) return; D = d; commit(); }

/* ===== Sesión local ===== */
let SK = 'jjd_ses';
/** Cada archivo de datos recuerda su propio usuario en cada dispositivo */
export function setSessionKey(fid: string) { SK = 'jjd_ses_' + fid; }
export let me: Usr | null = null;
export function restoreSession() { if (CLOUD) return; try { const id = localStorage.getItem(SK); me = D.usr.find(u => String(u.id) == id) || null; } catch { me = null; } emit(); }
export function clearData() { D = { inv: [], cli: [], ot: [], usr: [], emp: { ...EMP0 }, _del: {} }; me = null; emit(); }
export function setMe(u: Usr | null) { me = u; emit(); }
export function setSession(u: Usr | null) { me = u; if (CLOUD) { if (!u) import('./cloud').then(c => c.cloudLogout()); emit(); return; } try { u ? localStorage.setItem(SK, String(u.id)) : localStorage.removeItem(SK); } catch { /* */ } emit(); }
export const role = () => me?.rol || 'Usuario';
