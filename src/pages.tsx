import React, { useEffect, useRef, useState } from 'react';
import { duplicates, renumber, CLOUD, D, Inv, useStore, isPre, tot, eur, hoy, match, fdate, norm, FP, role, me, commit, backupBlob, parseBackup, importMerge, importReplace, Emp, setSession } from './store';
import { openModal, closeModal, toast, ask, Field, I } from './ui';
import logoInk from './assets/logo-ink.png';
import { openInv, openOT, setCobro, setTipo, newInvoice, newOT, finishOT, editOT } from './views';
import { ClientForm, UserForm, delUser, imgToData } from './forms';
import { saveFile } from './docs';

/* ===== Cifra que rueda como un cuentakilómetros ===== */
function Roll({ v }: { v: string }) {
  const [cur, setCur] = useState(v), [prev, setPrev] = useState<string | null>(null), first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } if (v != cur) { setPrev(cur); setCur(v); const t = setTimeout(() => setPrev(null), 560); return () => clearTimeout(t); } }, [v]);
  return <span className="roll">{prev != null && <span className="r-out" key={'o' + prev}>{prev}</span>}<span className={prev != null ? 'r-in' : ''} key={'i' + cur}>{cur}</span></span>;
}
function Gauge({ label, value, steps, step, onClick, tone }: { label: string; value: string; steps?: number; step?: number; onClick?: () => void; tone?: string }) {
  const El: any = onClick ? 'button' : 'div';
  return (
    <El className={'gauge' + (onClick ? ' click' : '') + (tone ? ' ' + tone : '')} onClick={onClick} title={onClick ? 'Pulsa para cambiar' : undefined}>
      <span className="g-lab"><Roll v={label} /></span>
      <span className="g-val"><Roll v={value} /></span>
      {steps && <span className="g-dots" aria-hidden="true">{Array.from({ length: steps }, (_, k) => <i key={k} className={k == step ? 'on' : ''} />)}</span>}
    </El>
  );
}

/* ===== Facturas ===== */
const byDate = (a: { fecha: string; num: string; id: number }, b: { fecha: string; num: string; id: number }) => (b.fecha || '').localeCompare(a.fecha || '') || b.id - a.id;
type Filt = 'todas' | 'presupuesto' | 'factura' | 'pagada' | 'enviada' | 'orden';
let ui = { filt: 'todas' as Filt, q: '', facV: 0, preV: 0, cobP: 1 };
export function Facturas() {
  useStore();
  const [, re] = useState(0); const up = (p: Partial<typeof ui>) => { ui = { ...ui, ...p }; re(x => x + 1); };
  const taller = role() == 'Taller';
  if (taller && !['orden', 'presupuesto'].includes(ui.filt)) ui.filt = 'orden';
  const a = taller ? D.inv.filter(isPre) : D.inv;
  const facs = a.filter(i => !isPre(i)), pend = a.filter(i => i.est == 'enviada');
  const P = ['dia', 'mes', 'ano'] as const, h = hoy(), key = [h, h.slice(0, 7), h.slice(0, 4)][ui.cobP];
  const cob = a.filter(i => i.est == 'pagada' && (i.fpago || i.fecha || '').startsWith(key)).reduce((s, i) => s + tot(i), 0);
  const q = ui.q.trim();
  const list = a.filter(i => (ui.filt == 'todas' || (ui.filt == 'factura' ? !isPre(i) : ui.filt == 'presupuesto' ? isPre(i) : i.est == ui.filt))
    && (!q || match([i.num, i.cli, i.mat, i.marca, i.modelo, i.dni, i.fecha].join(' '), q))).slice().sort(byDate);
  const chips: [Filt, string][] = taller ? [['orden', 'Órdenes'], ['presupuesto', 'Presupuestos']] : [['todas', 'Todas'], ['presupuesto', 'Presupuestos'], ['factura', 'Facturas'], ['pagada', 'Cobradas'], ['enviada', 'Pendientes'], ['orden', 'Órdenes']];
  return (
    <section>
      {!taller && <div className="cluster" role="group" aria-label="Resumen">
        <Gauge label={ui.facV ? 'Facturas pendientes' : 'Facturas totales'} value={String(ui.facV ? pend.length : facs.length)} steps={2} step={ui.facV} onClick={() => up({ facV: 1 - ui.facV })} />
        <Gauge label={ui.preV ? 'Presupuestos rechazados' : 'Presupuestos'} value={String(a.filter(i => i.est == (ui.preV ? 'rechazado' : 'presupuesto')).length)} steps={2} step={ui.preV} onClick={() => up({ preV: 1 - ui.preV })} />
        <Gauge label="Pendiente de cobro" value={eur(pend.reduce((s, i) => s + tot(i), 0))} tone="amber" />
        <Gauge label={['Cobros del día', 'Cobros del mes', 'Cobros del año'][ui.cobP]} value={eur(cob)} steps={3} step={ui.cobP} onClick={() => up({ cobP: (ui.cobP + 1) % 3 })} tone="green" />
      </div>}
      {!taller && <DupBanner />}
      <div className="toolbar">
        <div className="tabs" role="tablist">{chips.map(([k, t]) => <button key={k} role="tab" aria-selected={ui.filt == k} className={ui.filt == k ? 'on' : ''} onClick={() => up({ filt: k })}>{t}<span className="n">{k == 'orden' ? D.ot.length : k == 'todas' ? a.length : a.filter(i => k == 'factura' ? !isPre(i) : k == 'presupuesto' ? isPre(i) : i.est == k).length}</span></button>)}</div>
        <label className="search"><I n="search" s={17} /><input placeholder="Buscar por nombre, matrícula o número…" value={ui.q} onChange={e => up({ q: e.target.value })} /></label>
      </div>
      {ui.filt == 'orden' ? <OrderList q={q} /> : <div className="list">
        {list.length ? list.map(i => <DocRow key={i.id} i={i} taller={taller} />)
          : <Empty text={q ? 'Nada coincide con «' + q + '».' : 'Todavía no hay documentos aquí.'} act={!taller && !q ? <button className="btn" onClick={() => newInvoice(ui.filt == 'presupuesto')}><I n="plus" s={16} /> {ui.filt == 'presupuesto' ? 'Nuevo presupuesto' : 'Nueva factura'}</button> : null} />}
      </div>}
    </section>
  );
}
function DupBanner() {
  const g = duplicates(); if (!g.length) return null;
  return (
    <div className="dupban" role="alert">
      <b>Hay números de documento repetidos.</b> Pasa si dos dispositivos crean un documento a la vez sin conexión entre ellos. Da un número nuevo al más reciente (si ya lo entregaste al cliente, avísale del cambio).
      {g.map(a => { const n = a.slice().sort((x, y) => y.id - x.id)[0]; return (
        <div key={n.id} className="dupr"><span><span className="docnum">{n.num}</span> · {n.cli} ({a.length} documentos con este número)</span>
          <button className="btn sm" onClick={() => ask('¿Dar un número nuevo a ' + n.num + ' de ' + n.cli + '?', () => toast(n.num + ' es ahora ' + renumber(n) + '.'), 'Dar número nuevo')}>Dar número nuevo al más reciente</button></div>); })}
    </div>
  );
}
const Plate = ({ m }: { m: string }) => m ? <span className="plate-b">{m}</span> : null;
function DocRow({ i, taller }: { i: Inv; taller: boolean }) {
  const pre = isPre(i);
  return (
    <div className={'row' + (i.est == 'rechazado' ? ' dim' : '')} onClick={() => openInv(i.id)} role="button" tabIndex={0} onKeyDown={e => { if (e.key == 'Enter') openInv(i.id); }}>
      <div className="c-num"><span className="docnum">{i.num}</span><small>{fdate(i.fecha)}</small></div>
      <div className="c-who"><b>{i.cli}</b><span className="veh"><Plate m={i.mat} />{(i.marca + ' ' + i.modelo).trim()}</span></div>
      <div className="c-kind">{i.rect ? <span className="kind rect">Rectificativa</span> : pre ? <span className="kind pre">Presupuesto</span> : <span className="kind fac">Factura</span>}</div>
      <div className="c-amt">{eur(tot(i))}{i.est == 'pagada' && i.fpm && <small>{FP[i.fpm]}</small>}</div>
      <div className="c-st" onClick={e => e.stopPropagation()}>
        {taller ? <span className={'pill ' + i.est}>{i.est == 'rechazado' ? 'Rechazado' : 'Presupuesto'}</span>
          : pre ? <select className={'pillsel ' + i.est} value={i.est} onChange={e => setTipo(i, e.target.value)} aria-label="Estado del presupuesto">
            <option value="presupuesto">Presupuesto</option><option value="rechazado">Rechazado</option><option value="factura">Pasar a factura</option></select>
            : <select className={'pillsel ' + i.est} value={i.est} onChange={e => setCobro(i, e.target.value as any)} aria-label="Estado de cobro">
              <option value="enviada">Pendiente</option><option value="pagada">Cobrada</option></select>}
      </div>
    </div>
  );
}
function OrderList({ q }: { q: string }) {
  const l = D.ot.filter(o => !q || match([o.num, o.cli, o.mat, o.marca, o.modelo, o.dni, o.fecha, o.pres].join(' '), q)).slice().sort(byDate);
  if (!l.length) return <div className="list"><Empty text={q ? 'Ninguna orden coincide con «' + q + '».' : 'No hay órdenes de trabajo.'} act={!q ? <button className="btn" onClick={newOT}><I n="plus" s={16} /> Nueva orden de trabajo</button> : null} /></div>;
  return <div className="list">{l.map(o => (
    <div key={o.id} className="row" onClick={() => openOT(o.id)} role="button" tabIndex={0} onKeyDown={e => { if (e.key == 'Enter') openOT(o.id); }}>
      <div className="c-num"><span className="docnum">{o.num}</span><small>{fdate(o.fecha)}</small></div>
      <div className="c-who"><b>{o.cli}</b><span className="veh"><Plate m={o.mat} />{(o.marca + ' ' + o.modelo).trim()}</span></div>
      <div className="c-kind"><span className="meta">{[o.fotos.length ? o.fotos.length + (o.fotos.length == 1 ? ' foto' : ' fotos') : '', o.firma ? 'Firmada' : 'Sin firma', o.pres].filter(Boolean).join(' · ')}</span></div>
      <div className="c-amt">{o.lin.length ? eur(tot(o)) : '—'}</div>
      <div className="c-st" onClick={e => e.stopPropagation()}>
        {o.term ? <span className="pill pagada">Terminada</span> : <button className="pill enviada as-btn" onClick={() => finishOT(o)} title="Marcar como terminada">En curso · terminar</button>}
        <button className="icon" title="Editar orden" onClick={() => editOT(o.id)}><I n="edit" s={16} /></button>
      </div>
    </div>))}</div>;
}
const Empty = ({ text, act }: { text: string; act?: React.ReactNode }) => <div className="empty"><p>{text}</p>{act}</div>;

/* ===== Clientes ===== */
let cq = '';
export function Clientes() {
  useStore(); const [, re] = useState(0);
  const q = cq.trim();
  const docsOf = (n: string) => D.inv.filter(i => norm(i.cli) == norm(n));
  const l = D.cli.filter(c => !q || match([c.nombre, c.dni, c.tel, c.mail, ...c.vehs.flatMap(v => [v.mat, v.marca, v.modelo]), ...docsOf(c.nombre).flatMap(i => [i.num, i.fecha, i.mat])].join(' '), q))
    .slice().sort((a, b) => a.nombre.localeCompare(b.nombre));
  return (
    <section>
      <div className="phead"><div><h1>Agenda de clientes</h1><p className="sub">Tus clientes guardados, listos para cargarlos en cualquier factura.</p></div>
        <button className="btn" onClick={() => openModal(<ClientForm />, { wide: true })}><I n="plus" s={16} /> Nuevo cliente</button></div>
      <div className="toolbar"><label className="search wide"><I n="search" s={17} /><input placeholder="Buscar por cliente, matrícula, fecha, nº de factura o DNI…" value={cq} onChange={e => { cq = e.target.value; re(x => x + 1); }} /></label></div>
      <div className="list">{l.length ? l.map(c => {
        const ds = docsOf(c.nombre);
        return (
          <div key={c.id} className="row cli" onClick={() => openModal(<ClientForm id={c.id} />, { wide: true })} role="button" tabIndex={0}>
            <div className="c-who"><b>{c.nombre}</b><small>{[c.dni && 'DNI/CIF ' + c.dni, c.tel, c.mail].filter(Boolean).join('  ·  ') || 'Sin datos de contacto'}</small></div>
            <div className="c-vehs">{c.vehs.length ? c.vehs.map((v, k) => <span key={k} className="veh"><Plate m={v.mat} />{(v.marca + ' ' + v.modelo).trim()}</span>) : <small>Sin vehículos</small>}</div>
            <div className="c-amt sm">{ds.length} {ds.length == 1 ? 'documento' : 'documentos'}<small>{eur(ds.filter(i => !isPre(i)).reduce((s, i) => s + tot(i), 0))} facturado</small></div>
            <div className="c-st" onClick={e => e.stopPropagation()}>
              <button className="icon" title="Editar cliente" onClick={() => openModal(<ClientForm id={c.id} />, { wide: true })}><I n="edit" s={16} /></button>
              <button className="icon" title="Borrar cliente" onClick={() => ask('¿Borrar a ' + c.nombre + ' de la agenda?', () => { D.cli = D.cli.filter(x => x.id != c.id); commit(); toast('Cliente borrado. Sus facturas se conservan.'); }, 'Borrar', true, 'Sus facturas y presupuestos no se borran.')}><I n="trash" s={16} /></button>
            </div>
          </div>);
      }) : <Empty text={q ? 'Ningún cliente coincide con «' + q + '».' : 'Aún no hay clientes. Se guardan solos al hacer una factura, o añádelos aquí.'} />}</div>
    </section>
  );
}

/* ===== Administración ===== */
let atab: 'usuarios' | 'empresa' | 'copia' = 'usuarios';
export function Admin() {
  useStore(); const [, re] = useState(0);
  const T: [typeof atab, string][] = [['usuarios', 'Usuarios'], ['empresa', 'Empresa'], ['copia', CLOUD ? 'Copia de seguridad' : 'Datos y copia']];
  return (
    <section>
      <div className="phead"><div><h1>Administración</h1></div></div>
      <div className="toolbar"><div className="tabs">{T.map(([k, t]) => <button key={k} className={atab == k ? 'on' : ''} onClick={() => { atab = k; re(x => x + 1); }}>{t}</button>)}</div></div>
      {atab == 'usuarios' ? <Users /> : atab == 'empresa' ? <Empresa /> : <Copia />}
    </section>
  );
}
function Users() {
  return (
    <>
      <div className="phead sm"><p className="sub">Quién puede entrar en la aplicación y qué puede ver.</p><button className="btn" onClick={() => openModal(<UserForm />)}><I n="plus" s={16} /> Nuevo usuario</button></div>
      <div className="list">{D.usr.map(u => (
        <div key={u.id} className="row" onClick={() => openModal(<UserView id={u.id} />)} role="button" tabIndex={0}>
          <div className="c-who"><b>{u.nombre}{u.id == me?.id && <span className="you">Tú</span>}</b><small>{u.email || '—'}</small></div>
          <div className="c-st" onClick={e => e.stopPropagation()}>
            <select className="pillsel" value={u.rol} aria-label="Rol" onChange={async e => { const r = e.target.value as any; if (u.id == me?.id && r != 'Administrador') return toast('No puedes quitarte a ti mismo el rol de administrador.'); if (CLOUD) { const c = await import('./cloud'); try { await c.userRol(u, r); } catch (x: any) { return toast(c.errMsg(x)); } } else { u.rol = r; commit(); } toast(u.nombre + ' ahora es ' + r + '.'); }}>
              <option>Administrador</option><option>Usuario</option><option>Taller</option></select>
            <button className="icon" title="Borrar usuario" onClick={() => delUser(u)}><I n="trash" s={16} /></button>
          </div>
        </div>))}</div>
    </>
  );
}
function UserView({ id }: { id: number }) {
  useStore(); const u = D.usr.find(x => x.id == id); const [show, setShow] = useState(false);
  if (!u) return null;
  return (
    <div className="form narrow">
      <h2>{u.nombre}</h2>
      <dl className="kv"><dt>Correo o usuario</dt><dd>{u.email || '—'}</dd><dt>Rol</dt><dd>{u.rol}</dd>
        <dt>Contraseña</dt><dd>{CLOUD ? <small className="sub">Supabase la guarda cifrada y no se puede ver. Para cambiarla, pulsa Editar.</small> : u.pass ? <>{show ? u.pass : '••••••••'} <button className="btn ghost sm" onClick={() => setShow(!show)}><I n="eye" s={15} /> {show ? 'Ocultar' : 'Mostrar'}</button></> : '—'}</dd></dl>
      <div className="acts"><button className="btn ghost" onClick={closeModal}>Cerrar</button><button className="btn" onClick={() => openModal(<UserForm id={u.id} />)}>Editar</button></div>
    </div>
  );
}
function Empresa() {
  const [e, setE] = useState<Emp>({ ...D.emp }); const set = (p: Partial<Emp>) => setE(o => ({ ...o, ...p }));
  const save = (x = e) => { D.emp = { ...x }; commit(); toast('Datos de la empresa guardados.'); };
  const img = async (k: 'logo' | 'firma', f?: File) => { if (!f) return; try { const d = await imgToData(f); const n = { ...e, [k]: d }; setE(n); save(n); } catch { toast('No se ha podido leer la imagen.'); } };
  return (
    <div className="panel">
      <p className="sub">Se añaden a cada factura nueva. Todas las facturas se emiten en euros (€).</p>
      <div className="grid2">
        <Field label="Nombre o razón social" span><input value={e.nombre} onChange={x => set({ nombre: x.target.value })} /></Field>
        <Field label="CIF"><input value={e.cif} onChange={x => set({ cif: x.target.value })} /></Field>
        <Field label="Teléfono"><input value={e.tel} onChange={x => set({ tel: x.target.value })} /></Field>
        <Field label="Correo electrónico"><input value={e.mail} onChange={x => set({ mail: x.target.value })} /></Field>
        <Field label="Dirección"><input value={e.dir} onChange={x => set({ dir: x.target.value })} /></Field>
      </div>
      <div className="imgs">{(['logo', 'firma'] as const).map(k => (
        <div key={k} className="imgbox"><span className="fl">{k == 'logo' ? 'Logo (arriba, centrado en la factura)' : 'Firma (abajo a la derecha)'}</span>
          <div className="imgprev">{e[k] ? <img src={e[k]} alt="" /> : <small>{k == 'logo' ? 'Sin logo propio: se usa el logo J.J Díaz' : 'Sin firma'}</small>}</div>
          <div className="acts left"><label className="btn ghost sm">Subir imagen<input type="file" accept="image/*" hidden onChange={x => img(k, x.target.files?.[0])} /></label>
            {e[k] && <button className="btn ghost sm" onClick={() => { const n = { ...e, [k]: '' }; setE(n); save(n); }}>Quitar</button>}</div></div>))}</div>
      <Field label="Texto de protección de datos (sale al pie de todas las facturas, de lado a lado)" span><textarea rows={5} value={e.lopd} onChange={x => set({ lopd: x.target.value })} /></Field>
      <div className="acts"><button className="btn" onClick={() => save()}>Guardar datos</button></div>
    </div>
  );
}
function Copia() {
  const [msg, setMsg] = useState(''), [pend, setPend] = useState<any>(null), [enc, setEnc] = useState<string>(''), [ep, setEp] = useState('');
  const r = backupBlob().resumen;
  async function down() {
    try {
      if (CLOUD) {
        setMsg('Preparando la copia (descargando fotos)…'); const c = await import('./cloud'); await c.prepareBackup();
        const { blob } = backupBlob(), name = 'copia-seguridad-taller-jj-diaz-' + hoy() + '.json';
        await saveFile(blob, name); setMsg('Copia guardada: ' + name + '.'); return;
      }
      setMsg('Preparando la copia cifrada (con fotos)…');
      const v = await import('./vault'), name = 'copia-taller-jj-diaz-' + hoy() + '.jjd';
      await saveFile(await v.backupEncrypted(), name);
      setMsg(`Copia cifrada guardada: ${name}. Se abre con la contraseña maestra actual.`);
    } catch (e: any) { setMsg('No se pudo generar la copia: ' + (e?.message || e)); }
  }
  function loaded(d: any) {
    const x = parseBackup(d); if (!x) throw new Error('no');
    setPend(x); setEnc(''); setMsg(`Copia leída: ${x.inv.length} facturas y presupuestos, ${x.ot.length} órdenes, ${x.cli.length} clientes. Elige cómo cargarla.`);
  }
  async function read(f?: File) {
    if (!f) return; setMsg('Leyendo la copia…'); setPend(null);
    try {
      const t = await f.text();
      if (!CLOUD) { const v = await import('./vault'); if (v.isEncryptedFile(t)) { setEnc(t); setEp(''); setMsg('Es una copia cifrada: escribe la contraseña maestra con la que se hizo.'); return; } }
      loaded(JSON.parse(t));
    } catch { setPend(null); setMsg('Este archivo no es una copia de seguridad de la app.'); }
  }
  async function openEnc(e: React.FormEvent) {
    e.preventDefault();
    try { const v = await import('./vault'); loaded(await v.openEncrypted(enc, ep)); } catch (x: any) { setMsg(x?.message || 'No se ha podido abrir la copia.'); }
  }
  return (
    <>
      {!CLOUD && <Archivo />}
      <div className="panel">
        <div className="copy">
          <div><h3>Descargar copia</h3><p className="sub">Un único archivo{CLOUD ? '' : ' cifrado'} con todo: {r.facturas} facturas, {r.presupuestos} presupuestos, {r.ordenes} órdenes con sus fotos, {r.clientes} clientes y {r.vehiculos} vehículos, usuarios y datos de la empresa.{CLOUD ? '' : ' Guárdala fuera de la carpeta de datos (un pendrive, otro disco).'}</p>
            <button className="btn" onClick={down}><I n="down" s={16} /> Descargar copia de seguridad</button></div>
          <div><h3>Cargar una copia</h3><p className="sub">Elige un archivo de copia descargado desde esta app.{CLOUD ? ' Se añade lo que falta; lo que ya existe no se toca. Los usuarios no se importan: se crean aquí.' : ''}</p>
            <label className="btn ghost">Elegir archivo…<input type="file" accept=".jjd,.json,application/json,application/octet-stream" hidden onChange={e => { read(e.target.files?.[0]); e.target.value = ''; }} /></label>
            {enc && <form className="acts left" onSubmit={openEnc}><input type="password" placeholder="Contraseña de la copia" value={ep} onChange={e => setEp(e.target.value)} style={{ maxWidth: 240 }} autoFocus /><button className="btn">Abrir copia</button></form>}
            {pend && <div className="acts left">
              <button className="btn" onClick={() => { const x = importMerge(pend); setPend(null); setMsg(`Añadido: ${x.nI} documentos, ${x.nO} órdenes y ${x.nC} clientes nuevos${x.sk ? '. ' + x.sk + ' ya existían y no se han tocado' : ''}.`); }}>Añadir lo que falta</button>
              {!CLOUD && <button className="btn ghost danger-t" onClick={() => ask('¿Reemplazar todos los datos por los de la copia?', () => { const keep = me; importReplace(pend); if (keep && !pend.usr.some((u: any) => u.id == keep.id)) { pend.usr.push(keep); commit(); } setPend(null); setMsg('Datos reemplazados por la copia.'); }, 'Reemplazar todo', true, 'Lo que hay ahora en la app se sustituye. Descarga antes una copia si no la tienes.')}>Reemplazar todo</button>}
            </div>}</div>
        </div>
        {msg && <p className="note" role="status">{msg}</p>}
      </div>
    </>
  );
}

/* ===== Archivo cifrado: dónde está y contraseña maestra ===== */
function Archivo() {
  const [v, setV] = useState<any>(null), [f, setF] = useState({ a: '', b: '', c: '' }), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false), [open, setOpen] = useState(false);
  React.useEffect(() => { import('./vault').then(setV); }, []);
  if (!v) return null;
  const info = v.vaultInfo();
  async function change(e: React.FormEvent) {
    e.preventDefault(); setMsg('');
    if (f.b.length < 8) return setMsg('La nueva contraseña debe tener al menos 8 caracteres.');
    if (f.b != f.c) return setMsg('Las dos contraseñas nuevas no coinciden.');
    setBusy(true);
    try { await v.changePassword(f.a, f.b); setF({ a: '', b: '', c: '' }); setOpen(false); toast('Contraseña maestra cambiada. Úsala a partir de ahora en todos los dispositivos.'); }
    catch (x: any) { setMsg(x?.message || String(x)); } finally { setBusy(false); }
  }
  return (
    <div className="panel" style={{ marginBottom: 14 }}>
      <div className="arch">
        <div><h3>Datos cifrados</h3>
          <p className="sub">{v.storeLabel()}{v.storeKind() == 'folder' ? ' · archivo ' + v.MAIN + ' y carpeta fotos' : ''}{info ? ' · último guardado ' + new Date(info.ts).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' }) : ''}</p>
          <p className="sub small">Cifrado AES-256. Sin la contraseña maestra nadie puede leer los datos, tampoco quien tenga la carpeta.</p></div>
        <div className="acts">
          <button className="btn ghost sm" onClick={() => setOpen(!open)}>Cambiar contraseña maestra</button>
          <button className="btn ghost sm" onClick={() => ask('¿Usar otra carpeta en este dispositivo?', () => v.forget(), 'Cambiar de carpeta', false, 'Se cierran los datos actuales (no se borra nada de la carpeta) y podrás elegir otra o crear datos nuevos.')}>Usar otra carpeta</button>
        </div>
      </div>
      {open && <form className="grid3" onSubmit={change} style={{ marginTop: 14 }}>
        <Field label="Contraseña actual"><input type="password" value={f.a} onChange={e => setF({ ...f, a: e.target.value })} autoComplete="current-password" /></Field>
        <Field label="Nueva (mínimo 8)"><input type="password" value={f.b} onChange={e => setF({ ...f, b: e.target.value })} autoComplete="new-password" /></Field>
        <Field label="Repite la nueva"><input type="password" value={f.c} onChange={e => setF({ ...f, c: e.target.value })} autoComplete="new-password" /></Field>
        {msg && <p className="err span">{msg}</p>}
        <div className="acts span"><button className="btn" disabled={busy}>{busy ? 'Cambiando…' : 'Guardar nueva contraseña'}</button></div>
      </form>}
    </div>
  );
}

/* ===== Entrar ===== */
export function Login({ setup }: { setup: boolean }) {
  const [f, setF] = useState({ nombre: '', email: '', pass: '', pass2: '' }), [err, setErr] = useState('');
  const set = (p: Partial<typeof f>) => setF(o => ({ ...o, ...p }));
  const [busy, setBusy] = useState(false);
  async function go(e: React.FormEvent) {
    e.preventDefault(); setErr('');
    if (CLOUD) { setBusy(true); const { cloudLogin } = await import('./cloud'); const m = await cloudLogin(f.email, f.pass); setBusy(false); if (m) setErr(m); return; }
    if (setup) {
      if (!f.nombre.trim() || !f.email.trim()) return setErr('Escribe tu nombre y un correo o usuario.');
      if (f.pass.length < 4) return setErr('La contraseña debe tener al menos 4 caracteres.');
      if (f.pass != f.pass2) return setErr('Las contraseñas no coinciden.');
      const u = { id: Date.now(), nombre: f.nombre.trim(), email: f.email.trim(), pass: f.pass, rol: 'Administrador' as const };
      D.usr.push(u); commit(); setSession(u); return;
    }
    const u = D.usr.find(x => norm(x.email) == norm(f.email) && x.pass && x.pass == f.pass);
    if (!u) return setErr('Correo o contraseña incorrectos.');
    setSession(u);
  }
  return (
    <form className="login" onSubmit={go}>
      <img className="login-logo" src={logoInk} alt="J.J Díaz" />
      <p className="sub center">{setup ? 'Primera vez: crea tu acceso de administrador.' : CLOUD ? 'Entra con tu correo y contraseña.' : 'Facturación del taller'}</p>
      {setup && <Field label="Tu nombre"><input value={f.nombre} onChange={e => set({ nombre: e.target.value })} autoFocus /></Field>}
      <Field label={CLOUD ? 'Correo electrónico' : 'Correo o usuario'}><input type={CLOUD ? 'email' : 'text'} value={f.email} onChange={e => set({ email: e.target.value })} autoComplete="username" autoFocus={!setup} /></Field>
      <Field label="Contraseña"><input type="password" value={f.pass} onChange={e => set({ pass: e.target.value })} autoComplete={setup ? 'new-password' : 'current-password'} /></Field>
      {setup && <Field label="Repite la contraseña"><input type="password" value={f.pass2} onChange={e => set({ pass2: e.target.value })} autoComplete="new-password" /></Field>}
      {err && <p className="err" role="alert">{err}</p>}
      <button className="btn full" disabled={busy}>{busy ? 'Entrando…' : setup ? 'Crear acceso y entrar' : 'Entrar'}</button>
    </form>
  );
}
