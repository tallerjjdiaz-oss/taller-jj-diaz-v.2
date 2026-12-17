/* =====================================================================
   BÓVEDA: los datos viven en una carpeta elegida por el usuario, cifrados.

   Carpeta/
     facturas-jj-diaz.jjd      ← todos los datos (facturas, clientes, usuarios, empresa…), cifrados
     fotos/<id>.jjdf           ← cada foto de las órdenes de trabajo, cifrada aparte

   Cifrado (Web Crypto del navegador, sin librerías):
   · Una CLAVE DE DATOS aleatoria (AES-256-GCM) cifra todo.
   · La contraseña maestra (PBKDF2-SHA256, 600.000 iteraciones) solo "envuelve" esa clave.
     Cambiar la contraseña = volver a envolver la clave; las fotos no se tocan.

   Varios dispositivos sobre la misma carpeta sincronizada (Google Drive…):
   · Cada registro lleva la hora de su último cambio (_u) y los borrados quedan anotados (_del).
   · Antes de guardar se relee el archivo: si otro dispositivo lo cambió, se juntan los cambios
     registro a registro (gana el más reciente) y se avisa si se repite un número de factura.
   · Cada pocos segundos se mira si el archivo cambió fuera y se recargan los datos.

   Si el navegador no permite carpetas (o la app va dentro de otra página), se puede guardar
   cifrado en el propio navegador (IndexedDB), con el mismo formato.
   ===================================================================== */
import { useSyncExternalStore } from 'react';
import { D, Data, OT, setData, normalize, setSaveState, repaint, hooks, setSessionKey, restoreSession, clearData, getSaveState, nextNum, NumKind } from './store';
import { toast } from './ui';

export const MAIN = 'facturas-jj-diaz.jjd';
const PHOTOS = 'fotos';
const ITER = 600000;

/* ===== Estado visible para la interfaz ===== */
export type VState = 'loading' | 'none' | 'locked' | 'open';
let st: VState = 'loading', vv = 0;
const subs = new Set<() => void>();
const emit = () => { vv++; subs.forEach(f => f()); };
export const useVault = () => { useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f); }, () => vv); return st; };
export const vaultState = () => st;
const setSt = (s: VState) => { st = s; emit(); };

/* ===== Utilidades binarias ===== */
const te = new TextEncoder(), td = new TextDecoder();
function b64(buf: ArrayBuffer | Uint8Array) {
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf); let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000) as any);
  return btoa(s);
}
const unb64 = (s: string) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
const rnd = (n: number) => crypto.getRandomValues(new Uint8Array(n));
const B = (x: Uint8Array) => x as unknown as BufferSource; // tipado estricto de TS con ArrayBuffer

/* ===== Cifrado ===== */
async function kek(pass: string, salt: Uint8Array, iter: number) {
  const base = await crypto.subtle.importKey('raw', B(te.encode(pass)), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: B(salt), iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
const aesKey = (raw: Uint8Array) => crypto.subtle.importKey('raw', B(raw), 'AES-GCM', false, ['encrypt', 'decrypt']);
async function enc(key: CryptoKey, data: Uint8Array) { const iv = rnd(12); return { iv: b64(iv), ct: b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: B(iv) }, key, B(data))) }; }
async function dec(key: CryptoKey, x: { iv: string; ct: string }) { return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: B(unb64(x.iv)) }, key, B(unb64(x.ct)))); }

type Head = { app: 'jjd-cifrado'; v: 1; fid: string; rev: number; ts: number; dev: string; kdf: { alg: 'PBKDF2-SHA256'; iter: number; salt: string }; wk: { iv: string; ct: string } };
type Main = Head & { iv: string; ct: string };

/* ===== Almacenes: carpeta (File System Access) o navegador (IndexedDB) ===== */
interface Store {
  kind: 'folder' | 'browser'; label: string;
  perm(ask: boolean): Promise<boolean>;
  read(): Promise<{ text: string; stamp: number } | null>;
  stamp(): Promise<number>;
  write(text: string): Promise<number>;
  readPhoto(id: string): Promise<string | null>;
  writePhoto(id: string, text: string): Promise<void>;
  delPhoto(id: string): Promise<void>;
}
function idbOpen(name: string): Promise<IDBDatabase> {
  return new Promise((res, rej) => { const r = indexedDB.open(name, 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}
async function kv(name: string, op: 'get' | 'put' | 'del', key: string, val?: any): Promise<any> {
  const db = await idbOpen(name);
  return new Promise((res, rej) => {
    const t = db.transaction('kv', op == 'get' ? 'readonly' : 'readwrite'), s = t.objectStore('kv');
    const q = op == 'get' ? s.get(key) : op == 'put' ? s.put(val, key) : s.delete(key);
    q.onsuccess = () => res(q.result ?? null); q.onerror = () => rej(q.error);
  });
}
const CFG = 'jjd-boveda-config', BDB = 'jjd-boveda-datos';

const dirOf = new WeakMap<Store, FileSystemDirectoryHandle>();
function folderStore(dir: FileSystemDirectoryHandle): Store {
  const photos = () => dir.getDirectoryHandle(PHOTOS, { create: true });
  const s: Store = {
    kind: 'folder', label: dir.name,
    async perm(ask) {
      const h: any = dir, o = { mode: 'readwrite' };
      if (!h.queryPermission) return true;
      if ((await h.queryPermission(o)) == 'granted') return true;
      return ask ? (await h.requestPermission(o)) == 'granted' : false;
    },
    async read() {
      let fh: FileSystemFileHandle;
      try { fh = await dir.getFileHandle(MAIN); } catch (e: any) { if (e?.name == 'NotFoundError') return null; throw e; }
      const f = await fh.getFile(); return { text: await f.text(), stamp: f.lastModified };
    },
    async stamp() { try { return (await (await dir.getFileHandle(MAIN)).getFile()).lastModified; } catch { return 0; } },
    async write(text) {
      const fh = await dir.getFileHandle(MAIN, { create: true }), w = await (fh as any).createWritable();
      await w.write(text); await w.close(); return (await fh.getFile()).lastModified;
    },
    async readPhoto(id) { try { return await (await (await (await photos()).getFileHandle(id + '.jjdf')).getFile()).text(); } catch { return null; } },
    async writePhoto(id, text) { const fh = await (await photos()).getFileHandle(id + '.jjdf', { create: true }), w = await (fh as any).createWritable(); await w.write(text); await w.close(); },
    async delPhoto(id) { try { await (await photos()).removeEntry(id + '.jjdf'); } catch { /* ya no estaba */ } },
  };
  dirOf.set(s, dir);
  return s;
}
const browserStore: Store = {
  kind: 'browser', label: 'este navegador',
  async perm() { return true; },
  async read() { const t = await kv(BDB, 'get', 'main'); return t ? { text: t, stamp: (await kv(BDB, 'get', 'stamp')) || 0 } : null; },
  async stamp() { return (await kv(BDB, 'get', 'stamp')) || 0; },
  async write(text) { const s = Date.now(); await kv(BDB, 'put', 'main', text); await kv(BDB, 'put', 'stamp', s); return s; },
  async readPhoto(id) { return kv(BDB, 'get', 'foto:' + id); },
  async writePhoto(id, text) { await kv(BDB, 'put', 'foto:' + id, text); },
  async delPhoto(id) { await kv(BDB, 'del', 'foto:' + id); },
};

/* ===== Soporte del navegador ===== */
export function canFolder() {
  if (!('showDirectoryPicker' in window)) return false;
  try { return window.self === window.top; } catch { return false; } // dentro de otra página (iframe) el navegador lo bloquea
}

/* ===== Estado de la sesión abierta ===== */
let store: Store | null = null, dataKey: CryptoKey | null = null, rawKey: Uint8Array | null = null;
let head: Head | null = null, baseRev = 0, lastStamp = 0;
let snap = new Map<string, string>(), savedPhotos = new Set<string>();
const DEV = (() => { try { let d = localStorage.getItem('jjd_dev'); if (!d) { d = 'd' + b64(rnd(6)).replace(/[^\w]/g, ''); localStorage.setItem('jjd_dev', d); } return d; } catch { return 'd-temp'; } })();
export const storeLabel = () => store ? (store.kind == 'folder' ? 'Carpeta «' + store.label + '»' : 'Este navegador') : '';
export const storeKind = () => store?.kind || null;

/** Al arrancar: ¿ya se eligió dónde guardar en este dispositivo? */
export async function vaultBoot() {
  if (!window.indexedDB) { setSt('none'); return; }
  try {
    const kind = await kv(CFG, 'get', 'kind');
    if (kind == 'folder') { const dir = await kv(CFG, 'get', 'dir'); if (dir) { store = folderStore(dir); setSt('locked'); return; } }
    if (kind == 'browser' && await browserStore.read()) { store = browserStore; setSt('locked'); return; }
  } catch { /* sin configuración */ }
  setSt('none');
}

/* ===== Elegir carpeta ===== */
export type Pick = { ok: true; exists: boolean; label: string } | { ok: false; msg: string };
let pending: Store | null = null;
export async function pickFolder(): Promise<Pick> {
  try {
    const dir: FileSystemDirectoryHandle = await (window as any).showDirectoryPicker({ id: 'jjd-datos', mode: 'readwrite', startIn: 'documents' });
    const s = folderStore(dir);
    if (!(await s.perm(true))) return { ok: false, msg: 'Hace falta permiso para guardar en esa carpeta.' };
    pending = s;
    return { ok: true, exists: !!(await s.read()), label: dir.name };
  } catch (e: any) {
    if (e?.name == 'AbortError') return { ok: false, msg: '' };
    return { ok: false, msg: 'No se ha podido usar esa carpeta: ' + (e?.message || e) };
  }
}
export async function pickBrowser(): Promise<Pick> { pending = browserStore; return { ok: true, exists: !!(await browserStore.read()), label: 'este navegador' }; }

/* ===== Crear datos nuevos ===== */
export async function createVault(pass: string) {
  const s = pending!; if (!s) throw new Error('Elige primero dónde guardar.');
  if (await s.read()) throw new Error('En esa carpeta ya hay datos. Usa «Abrir datos existentes».');
  rawKey = rnd(32); dataKey = await aesKey(rawKey);
  const salt = rnd(16), k = await kek(pass, salt, ITER);
  head = { app: 'jjd-cifrado', v: 1, fid: b64(rnd(9)).replace(/[^\w]/g, ''), rev: 0, ts: Date.now(), dev: DEV, kdf: { alg: 'PBKDF2-SHA256', iter: ITER, salt: b64(salt) }, wk: await enc(k, rawKey) };
  store = s; pending = null; baseRev = 0; snap = new Map(); savedPhotos = new Set();
  clearData(); stampAll(); await writeMain();
  await rememberStore(s);
  await wipeOldPlaintext();
  setSessionKey(head.fid); restoreSession();
  setSt('open'); startWatch();
}
/* ===== Abrir datos existentes ===== */
export async function useExisting() { const s = pending!; pending = null; store = s; await rememberStore(s); setSt('locked'); }
async function rememberStore(s: Store) { await kv(CFG, 'put', 'kind', s.kind); if (s.kind == 'folder') await kv(CFG, 'put', 'dir', dirOf.get(s)); }

/** Desbloquear con la contraseña maestra. Devuelve '' si todo fue bien o el mensaje de error. */
export async function unlock(pass: string): Promise<string> {
  if (!store) return 'No hay datos elegidos.';
  if (!(await store.perm(true))) return 'Hace falta permiso para abrir la carpeta. Vuelve a pulsar «Abrir» y acepta.';
  let r: { text: string; stamp: number } | null;
  try { r = await store.read(); } catch (e: any) { return 'No se puede leer la carpeta: ' + (e?.message || e) + '. ¿La has movido o borrado? Puedes elegir otra.'; }
  if (!r) return 'En «' + store.label + '» no está el archivo ' + MAIN + '. Elige la carpeta correcta.';
  let m: Main;
  try { m = JSON.parse(r.text); if (m.app != 'jjd-cifrado') throw 0; } catch { return 'El archivo ' + MAIN + ' está dañado o no es de esta app.'; }
  try {
    const k = await kek(pass, unb64(m.kdf.salt), m.kdf.iter);
    rawKey = await dec(k, m.wk); dataKey = await aesKey(rawKey);
  } catch { return 'Contraseña incorrecta.'; }
  const d = normalize(JSON.parse(td.decode(await dec(dataKey, m))));
  head = strip(m); baseRev = m.rev; lastStamp = r.stamp;
  setData(d); snap = snapshot(d); savedPhotos = new Set(d.ot.flatMap(o => o.fotos.map(f => f.id)));
  setSessionKey(m.fid); restoreSession();
  setSt('open'); startWatch();
  return '';
}
const strip = (m: Main): Head => { const { iv, ct, ...h } = m; return h; };

/** Cerrar: guarda lo pendiente, olvida la clave y vuelve a pedir la contraseña. */
export async function lock() {
  try { await saveNow(); } catch { /* se avisa en saveNow */ }
  stopWatch(); dataKey = null; rawKey = null; head = null; clearData(); setSt(store ? 'locked' : 'none');
}
/** Olvidar la carpeta en este dispositivo (los datos de la carpeta no se tocan). */
export async function forget() {
  await lock(); store = null;
  try { await kv(CFG, 'del', 'kind'); await kv(CFG, 'del', 'dir'); } catch { /* */ }
  setSt('none');
}
async function wipeOldPlaintext() { try { indexedDB.deleteDatabase('jjd-facturas'); localStorage.removeItem('jjd_v2'); } catch { /* */ } }

/* ===== Detectar cambios y fusionar ===== */
const COLS = ['cli', 'inv', 'ot', 'usr'] as const;
const keyOf = (c: string, x: any) => { const { _u, ...r } = x; if (c == 'ot') r.fotos = (r.fotos || []).map((f: any) => f.id); return JSON.stringify(r); };
const empKey = (e: any) => { const { _u, ...r } = e; return JSON.stringify(r); };
function snapshot(d: Data) { const m = new Map<string, string>(); COLS.forEach(c => (d[c] as any[]).forEach(x => m.set(c + ':' + x.id, keyOf(c, x)))); m.set('emp', empKey(d.emp)); return m; }
/** Marca con la hora actual lo que ha cambiado desde la última vez y anota lo borrado. */
function stampAll() {
  const now = Date.now(), seen = new Set<string>(); D._del = D._del || {};
  COLS.forEach(c => (D[c] as any[]).forEach(x => { const k = c + ':' + x.id; seen.add(k); const v = keyOf(c, x); if (snap.get(k) !== v) x._u = now; }));
  if (snap.get('emp') !== empKey(D.emp)) D.emp._u = now;
  snap.forEach((_v, k) => { if (k != 'emp' && !seen.has(k)) D._del![k] = now; });
}
function merge(a: Data, b: Data): Data {
  const del: Record<string, number> = { ...(a._del || {}) };
  Object.entries(b._del || {}).forEach(([k, t]) => { del[k] = Math.max(del[k] || 0, t); });
  const out: any = { _del: del };
  COLS.forEach(c => {
    const A = new Map((a[c] as any[]).map(x => [x.id, x])), B = new Map((b[c] as any[]).map(x => [x.id, x]));
    const ids = [...A.keys(), ...[...B.keys()].filter(k => !A.has(k))];
    out[c] = ids.map(id => { const x = A.get(id), y = B.get(id); return x && y ? ((y._u || 0) >= (x._u || 0) ? y : x) : (x || y); })
      .filter(x => !(del[c + ':' + x.id] && del[c + ':' + x.id] >= (x._u || 0)));
  });
  out.emp = (b.emp._u || 0) >= (a.emp._u || 0) ? b.emp : a.emp;
  return out as Data;
}
/** Documentos creados aquí que aún no se habían guardado nunca y cuyo número ya usó otro dispositivo:
 *  reciben el siguiente número libre (todavía no se han enviado ni guardado en ningún sitio). */
const kindOf = (num: string): NumKind => num.startsWith('PRE') ? 'presupuesto' : num.startsWith('REC') ? 'rectificativa' : num.startsWith('OT') ? 'ot' : 'factura';
function renumberNew(other: Data, mix: Data) {
  const changed: string[] = [];
  const fix = (list: { id: number; num: string }[], otherList: { id: number; num: string }[]) => {
    const oth = new Map(otherList.map(x => [x.num.toLowerCase(), x.id]));
    for (const x of list) {
      const owner = oth.get(x.num.toLowerCase());
      if (owner == null || owner == x.id || otherList.some(o => o.id == x.id) || snap.has((list === mix.ot ? 'ot:' : 'inv:') + x.id)) continue;
      const old = x.num; setData(mix); x.num = nextNum(kindOf(old));
      if (list === mix.inv) mix.ot.forEach(o => { if (o.pres == old) o.pres = x.num; });
      (x as any)._u = Date.now(); changed.push(old + ' → ' + x.num);
    }
  };
  fix(mix.inv, other.inv); fix(mix.ot, other.ot);
  if (changed.length) toast('Otro dispositivo acababa de usar ese número. Se ha cambiado: ' + changed.join(', ') + '.');
}
function dupWarn(d: Data) {
  const seen = new Map<string, number>(), dup: string[] = [];
  d.inv.forEach(i => { const k = i.num.toLowerCase(); seen.set(k, (seen.get(k) || 0) + 1); if (seen.get(k) == 2) dup.push(i.num); });
  d.ot.forEach(o => { const k = 'ot:' + o.num.toLowerCase(); seen.set(k, (seen.get(k) || 0) + 1); if (seen.get(k) == 2) dup.push(o.num); });
  if (dup.length) toast('Atención: número repetido ' + dup.join(', ') + '. Revísalo en Facturas.');
}
/** Mantener las fotos ya descargadas al sustituir los datos */
function keepPhotoData(d: Data) { const m = new Map<string, string>(); D.ot.forEach(o => o.fotos.forEach(f => { if (f.data) m.set(f.id, f.data); })); d.ot.forEach(o => o.fotos.forEach(f => { if (!f.data && m.has(f.id)) f.data = m.get(f.id)!; })); }

/* ===== Guardar ===== */
async function writeMain() {
  const plain = { ...D, ot: D.ot.map(o => ({ ...o, fotos: o.fotos.map(f => ({ id: f.id })) })) };
  head!.rev = baseRev + 1; head!.ts = Date.now(); head!.dev = DEV;
  const body = await enc(dataKey!, te.encode(JSON.stringify(plain)));
  lastStamp = await store!.write(JSON.stringify({ ...head!, ...body }));
  baseRev = head!.rev; snap = snapshot(D);
}
async function writePhotos() {
  const live = new Set<string>();
  for (const o of D.ot) for (const f of o.fotos) {
    live.add(f.id);
    if (!savedPhotos.has(f.id) && f.data) {
      const bytes = new Uint8Array(await (await fetch(f.data)).arrayBuffer());
      await store!.writePhoto(f.id, JSON.stringify({ app: 'jjd-foto', v: 1, ...(await enc(dataKey!, bytes)) }));
      savedPhotos.add(f.id);
    }
  }
  // una foto quitada de su orden: se borra también su archivo
  for (const id of [...savedPhotos]) if (!live.has(id)) { await store!.delPhoto(id); savedPhotos.delete(id); }
}
let T: any, busy = false, again = false, dirty = false;
function saveSoon() { if (st != 'open') return; dirty = true; setSaveState('busy'); clearTimeout(T); T = setTimeout(() => saveNow().catch(() => {}), 500); }
export async function saveNow() {
  clearTimeout(T);
  if (st != 'open' || !dirty || !store || !dataKey) return;
  if (busy) { again = true; return; }
  busy = true;
  try {
    dirty = false;
    stampAll();
    await writePhotos();
    const r = await store.read();
    if (r) {
      const m: Main = JSON.parse(r.text);
      if (m.rev != baseRev) { // otro dispositivo guardó mientras tanto: juntar
        const other = normalize(JSON.parse(td.decode(await dec(dataKey, m))));
        const mix = normalize(merge(other, D)); keepPhotoData(mix);
        renumberNew(other, mix);
        head = { ...strip(m), dev: DEV }; baseRev = m.rev;
        setData(mix); restoreSession(); dupWarn(mix);
      }
    }
    await writeMain();
    setSaveState('ok');
  } catch (e: any) {
    dirty = true; setSaveState('err');
    toast(e?.name == 'NotAllowedError' ? 'Sin permiso para guardar en la carpeta. Pulsa el aviso de guardado para reintentar.' : 'No se ha podido guardar: ' + (e?.message || e));
    throw e;
  } finally { busy = false; if (again) { again = false; saveNow().catch(() => {}); } }
}
export const retrySave = () => { dirty = true; return saveNow(); };
hooks.save = saveSoon;
addEventListener('beforeunload', e => { if (dirty || busy || getSaveState() == 'busy') { e.preventDefault(); (e as any).returnValue = ''; } });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState == 'hidden') saveNow().catch(() => {}); // el móvil puede cerrar la app al salir
  else checkOutside();
});

/* ===== Cambios hechos por otro dispositivo ===== */
let W: any;
function startWatch() { stopWatch(); W = setInterval(checkOutside, 8000); }
function stopWatch() { clearInterval(W); }
export async function checkOutside() {
  if (st != 'open' || busy || !store || !dataKey || document.visibilityState != 'visible') return;
  try {
    const s = await store.stamp(); if (!s || s == lastStamp) return;
    if (dirty) { await saveNow(); return; }
    const r = await store.read(); if (!r) return;
    const m: Main = JSON.parse(r.text); lastStamp = r.stamp;
    if (m.rev == baseRev) return;
    const d = normalize(JSON.parse(td.decode(await dec(dataKey, m)))); keepPhotoData(d);
    head = strip(m); baseRev = m.rev; setData(d); snap = snapshot(d);
    d.ot.forEach(o => o.fotos.forEach(f => savedPhotos.add(f.id)));
    restoreSession();
    toast('Datos actualizados con los cambios de otro dispositivo.');
  } catch { /* se reintenta en la siguiente vuelta */ }
}

/* ===== Fotos ===== */
export async function loadPhotos(o: OT) {
  if (!store || !dataKey) return;
  let n = 0;
  for (const f of o.fotos) {
    if (f.data) continue;
    const t = await store.readPhoto(f.id); if (!t) continue;
    try { const bytes = await dec(dataKey, JSON.parse(t)); f.data = 'data:image/jpeg;base64,' + b64(bytes); n++; } catch { /* foto dañada */ }
  }
  if (n) repaint();
}
export async function loadAllPhotos() { for (const o of D.ot) await loadPhotos(o); }

/* ===== Contraseña maestra ===== */
export async function changePassword(oldPass: string, newPass: string) {
  if (!head || !rawKey || !store) throw new Error('Los datos no están abiertos.');
  try { await dec(await kek(oldPass, unb64(head.kdf.salt), head.kdf.iter), head.wk); } catch { throw new Error('La contraseña actual no es correcta.'); }
  await saveNow();
  const salt = rnd(16);
  head.kdf = { alg: 'PBKDF2-SHA256', iter: ITER, salt: b64(salt) };
  head.wk = await enc(await kek(newPass, salt, ITER), rawKey);
  await writeMain();
}

/* ===== Copias de seguridad cifradas (un solo archivo con todo, fotos incluidas) ===== */
export async function backupEncrypted(): Promise<Blob> {
  if (!head || !dataKey) throw new Error('Los datos no están abiertos.');
  await saveNow(); await loadAllPhotos();
  const body = await enc(dataKey, te.encode(JSON.stringify({ app: 'jjd-backup', v: 3, fecha: new Date().toISOString(), data: D })));
  return new Blob([JSON.stringify({ ...head, rev: 0, kind: 'copia', ...body })], { type: 'application/octet-stream' });
}
export const isEncryptedFile = (text: string) => { try { return JSON.parse(text).app == 'jjd-cifrado'; } catch { return false; } };
/** Abre una copia cifrada (de esta carpeta o de otra) con su contraseña. Devuelve el JSON de la copia. */
export async function openEncrypted(text: string, pass: string): Promise<any> {
  const m: Main = JSON.parse(text);
  let raw: Uint8Array;
  try { raw = await dec(await kek(pass, unb64(m.kdf.salt), m.kdf.iter), m.wk); } catch { throw new Error('Contraseña incorrecta para esa copia.'); }
  const j = JSON.parse(td.decode(await dec(await aesKey(raw), m)));
  return j.app == 'jjd-backup' ? j : { app: 'jjd-backup', data: j };
}
export const vaultInfo = () => head ? { rev: head.rev, ts: head.ts, fid: head.fid } : null;
