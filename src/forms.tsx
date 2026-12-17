import React, { useEffect, useRef, useState } from 'react';
import {
  D, Inv, OT, Lin, Cli, Veh, Usr, Rol, commit, nextNum, hoy, vencDef, isPre, findCli, norm, upsertCliFromDoc, empSnap,
  newId, uuid, calc, eur, pct, IGOPT, me, setSession, CLOUD,
} from './store';
import { openModal, closeModal, toast, Field, I, ask } from './ui';

/* ===== Editor de líneas (conceptos) ===== */
function LinesEd({ lin, set, perLine, docRate }: { lin: Lin[]; set: (l: Lin[]) => void; perLine: boolean; docRate: number }) {
  const up = (k: number, p: Partial<Lin>) => { const n = lin.slice(); n[k] = { ...n[k], ...p }; set(n); };
  return (
    <div className="lines">
      <div className="lh"><span>Descripción</span><span>Cant./horas</span><span>Precio €</span><span /></div>
      {lin.map((l, k) => {
        const ops = IGOPT.slice(); if (l.ig != null && !ops.includes(+l.ig)) ops.push(+l.ig);
        return (
          <div className="ln" key={k}>
            <input aria-label="Descripción" placeholder="Pintura aleta delantera…" value={l.d} onChange={e => up(k, { d: e.target.value })} />
            <input aria-label="Cantidad" type="number" min="0" step="any" value={l.c} onChange={e => up(k, { c: +e.target.value })} />
            <input aria-label="Precio" type="number" step="0.01" value={l.p} onChange={e => up(k, { p: +e.target.value })} />
            <button className="icon" title="Quitar línea" onClick={() => { const n = lin.filter((_, j) => j != k); set(n.length ? n : [{ d: '', c: 1, p: 0 }]); }}><I n="x" s={16} /></button>
            <div className="ln-opts">
              <div className="seg" role="radiogroup" aria-label="Tipo de línea">
                <button className={l.t == 'pieza' ? 'on' : ''} onClick={() => up(k, { t: 'pieza' })}>Pieza</button>
                <button className={l.t == 'mo' ? 'on' : ''} onClick={() => up(k, { t: 'mo' })}>Mano de obra</button>
              </div>
              {perLine && <select className="mini" value={l.ex ? 'ex' : l.ig == null ? '' : String(l.ig)} onChange={e => { const v = e.target.value; const n: Lin = { ...l }; delete n.ex; delete n.ig; if (v == 'ex') n.ex = true; else if (v !== '') n.ig = +v; const a = lin.slice(); a[k] = n; set(a); }}>
                <option value="">IGIC del documento ({pct(docRate)} %)</option><option value="ex">Exento de IGIC</option>
                {ops.map(r => <option key={r} value={String(r)}>IGIC {pct(r)} %</option>)}
              </select>}
            </div>
          </div>
        );
      })}
      <button className="btn ghost sm" onClick={() => set([...lin, { d: '', c: 1, p: 0 }])}><I n="plus" s={15} /> Añadir línea</button>
    </div>
  );
}
function MiniTotals({ lin, igic }: { lin: Lin[]; igic: number }) {
  const k = calc({ lin, igic }); if (!k.total) return null;
  return <div className="mtot"><span>Base {eur(k.base)}</span><span>IGIC {eur(k.ig)}</span><b>Total {eur(k.total)}</b></div>;
}
function IgicPick({ v, set }: { v: number; set: (n: number) => void }) {
  const [cus, setCus] = useState(v != 7);
  return <>
    <Field label="Impuesto"><select value={cus ? 'p' : '7'} onChange={e => { const c = e.target.value == 'p'; setCus(c); if (!c) set(7); }}><option value="7">IGIC 7 %</option><option value="p">Personalizado</option></select></Field>
    {cus && <Field label="IGIC (%)"><input type="number" step="0.01" min="0" value={v} onChange={e => set(parseFloat(e.target.value) || 0)} /></Field>}
  </>;
}

/* ===== Bloque cliente + vehículo (compartido por factura y orden) ===== */
type CV = { cli: string; dni: string; cdir: string; ctel: string; cmail: string; mat: string; marca: string; modelo: string; anio: string; km: string; color: string };
function ClientBlock({ f, set, contact }: { f: CV; set: (p: Partial<CV>) => void; contact?: boolean }) {
  const c = findCli(f.cli, ''), vs = c ? c.vehs : [];
  const vIdx = vs.findIndex(v => f.mat && norm(v.mat) == norm(f.mat));
  const setV = (v: Partial<Veh>) => set({ mat: v.mat || '', marca: v.marca || '', modelo: v.modelo || '', anio: v.anio || '', color: v.color || '' });
  const load = (cl: Cli) => { set({ cli: cl.nombre, dni: cl.dni, cdir: cl.dir, ...(contact ? { ctel: cl.tel, cmail: cl.mail } : {}) }); if (cl.vehs.length == 1) setV(cl.vehs[0]); else setV({}); };
  const auto = () => {
    const cl = findCli(f.cli, f.mat); if (!cl) return;
    const p: Partial<CV> = {};
    if (!f.cli) p.cli = cl.nombre; if (!f.dni) p.dni = cl.dni; if (!f.cdir) p.cdir = cl.dir;
    if (contact) { if (!f.ctel) p.ctel = cl.tel; if (!f.cmail) p.cmail = cl.mail; }
    const v = cl.vehs.find(v => f.mat && norm(v.mat) == norm(f.mat)) || (!f.mat && cl.vehs.length == 1 ? cl.vehs[0] : null);
    if (v && !f.marca) Object.assign(p, { mat: v.mat, marca: v.marca, modelo: v.modelo, anio: v.anio, color: v.color });
    set(p);
  };
  return (
    <fieldset className="blk">
      <legend>Cliente</legend>
      <div className="grid2">
        <Field label="Cargar de la agenda" span><select value="" onChange={e => { const cl = D.cli.find(x => String(x.id) == e.target.value); if (cl) load(cl); }}>
          <option value="">{D.cli.length ? 'Elegir un cliente guardado…' : 'Aún no hay clientes guardados'}</option>
          {D.cli.slice().sort((a, b) => a.nombre.localeCompare(b.nombre)).map(cl => <option key={cl.id} value={cl.id}>{cl.nombre}{cl.vehs[0]?.mat ? ' · ' + cl.vehs.map(v => v.mat).filter(Boolean).join(', ') : ''}</option>)}
        </select></Field>
        <Field label="Nombre y apellidos *"><input value={f.cli} onChange={e => set({ cli: e.target.value })} onBlur={auto} /></Field>
        <Field label="DNI / CIF *"><input value={f.dni} onChange={e => set({ dni: e.target.value })} /></Field>
        <Field label="Dirección *" span><input value={f.cdir} onChange={e => set({ cdir: e.target.value })} /></Field>
        {contact && <><Field label="Teléfono"><input inputMode="tel" value={f.ctel} onChange={e => set({ ctel: e.target.value })} /></Field>
          <Field label="Correo electrónico"><input type="email" value={f.cmail} onChange={e => set({ cmail: e.target.value })} /></Field></>}
      </div>
      <div className="blk-sub"><I n="car" /> Vehículo</div>
      <div className="grid3">
        <Field label="Vehículos de este cliente" span><select value={vIdx >= 0 ? String(vIdx) : ''} onChange={e => { const v = e.target.value; if (v == 'n' || v == '') setV({}); else setV(vs[+v]); }}>
          <option value="">{vs.length ? 'Elegir vehículo…' : 'Sin vehículos guardados'}</option>
          {vs.map((v, k) => <option key={k} value={k}>{v.mat}{v.marca || v.modelo ? ' · ' + (v.marca + ' ' + v.modelo).trim() : ''}</option>)}
          <option value="n">+ Otro vehículo (nuevo)</option>
        </select></Field>
        <Field label="Matrícula"><input className="plate" value={f.mat} onChange={e => set({ mat: e.target.value.toUpperCase() })} onBlur={auto} /></Field>
        <Field label="Marca"><input value={f.marca} onChange={e => set({ marca: e.target.value })} /></Field>
        <Field label="Modelo"><input value={f.modelo} onChange={e => set({ modelo: e.target.value })} /></Field>
        <Field label="Año"><input inputMode="numeric" value={f.anio} onChange={e => set({ anio: e.target.value })} /></Field>
        <Field label="Kilómetros"><input inputMode="numeric" value={f.km} onChange={e => set({ km: e.target.value })} /></Field>
        <Field label="Color"><input value={f.color} onChange={e => set({ color: e.target.value })} /></Field>
      </div>
    </fieldset>
  );
}
const checkCli = (f: CV) => {
  if (f.cli.trim().split(/\s+/).length < 2) return 'Escribe nombre y apellidos del cliente.';
  if (!f.dni.trim()) return 'Escribe el DNI o CIF del cliente.';
  if (!f.cdir.trim()) return 'Escribe la dirección del cliente.';
  return '';
};
const cleanLin = (lin: Lin[]) => lin.filter(l => (l.d || '').trim() || +l.p).map(l => ({ ...l, d: l.d || '', c: +l.c || 0, p: +l.p || 0 }));

/* ===== Factura / presupuesto / rectificativa ===== */
export function InvoiceForm({ id, rectOf, asPre, after }: { id?: number; rectOf?: number; asPre?: boolean; after: (id: number) => void }) {
  const i0 = id ? D.inv.find(x => x.id == id) : undefined, R = rectOf ? D.inv.find(x => x.id == rectOf) : undefined;
  const base: Inv | undefined = R ? { ...R, num: nextNum('rectificativa'), est: 'enviada', fecha: hoy(), venc: vencDef(hoy()), notas: '', fpago: undefined, fpm: undefined, frech: undefined, envios: [], lin: R.lin.map(l => ({ ...l, p: -l.p })) } : i0;
  const [f, setF] = useState(() => ({
    est: (base?.est || (asPre ? 'presupuesto' : 'enviada')) as Inv['est'],
    cli: base?.cli || '', dni: base?.dni || '', cdir: base?.cdir || findCli(base?.cli, '')?.dir || '', ctel: base?.ctel || '', cmail: base?.cmail || '',
    mat: base?.mat || '', marca: base?.marca || '', modelo: base?.modelo || '', anio: base?.anio || '', km: base?.km || '', color: base?.color || '',
    fecha: base?.fecha || hoy(), venc: base?.venc || vencDef(base?.fecha), igic: base?.igic ?? 7, notas: base?.notas || '',
    entr: base?.entr || '', valid: base?.valid || 12, exen: base?.exen || '', rmot: '',
  }));
  const [lin, setLin] = useState<Lin[]>(() => base ? base.lin.map(l => ({ ...l })) : [{ d: '', c: 1, p: 0 }]);
  const set = (p: Partial<typeof f>) => setF(o => ({ ...o, ...p }));
  const pre = f.est != 'enviada', converting = !!i0 && isPre(i0) && !pre;
  const num = R ? base!.num : i0 && !converting ? i0.num : nextNum(pre ? 'presupuesto' : 'factura');
  const title = R ? 'Factura rectificativa' : i0 ? (isPre(i0) ? 'Editar presupuesto' : 'Editar factura') : pre ? 'Nuevo presupuesto' : 'Nueva factura';

  function save() {
    const e = checkCli(f); if (e) return toast(e);
    if (R && !f.rmot.trim()) return toast('Escribe el motivo de la rectificación.');
    if (pre && !f.entr) return toast('Indica la fecha prevista de entrega del vehículo.');
    if (pre && f.valid < 12) return toast('La validez del presupuesto debe ser de al menos 12 días hábiles.');
    const L = cleanLin(lin);
    if (!L.length) return toast('Añade al menos un concepto con descripción o precio.');
    if (L.some(l => !l.t)) return toast('Marca en cada línea si es pieza o mano de obra.');
    if (L.some(l => l.ex) && !f.exen.trim()) return toast('Escribe el motivo de la exención de IGIC.');
    const fecha = converting && f.fecha == i0!.fecha ? hoy() : f.fecha;
    const o: Inv = {
      ...(i0 || {} as Inv), id: i0?.id || newId(), num, est: i0?.est == 'pagada' ? 'pagada' : f.est,
      cli: f.cli.trim(), dni: f.dni.trim(), cdir: f.cdir.trim(), ctel: f.ctel, cmail: f.cmail,
      mat: f.mat.trim(), marca: f.marca.trim(), modelo: f.modelo.trim(), anio: f.anio, km: f.km, color: f.color, veh: (f.marca + ' ' + f.modelo).trim(),
      fecha, venc: converting && f.venc == (i0!.venc || '') ? vencDef(fecha) : (f.venc || vencDef(fecha)), igic: f.igic, notas: f.notas, lin: L,
      entr: pre ? f.entr : (i0?.entr || ''), valid: pre ? f.valid : (i0?.valid || 12), exen: L.some(l => l.ex) ? f.exen.trim() : '',
      frech: f.est == 'rechazado' ? (i0?.frech || hoy()) : undefined, emp: empSnap(),
      ...(R ? { rect: R.num, rmot: f.rmot.trim(), envios: [] } : {}),
    };
    if (D.inv.some(x => x.id != o.id && x.num.toLowerCase() == o.num.toLowerCase())) return toast('Ya existe un documento con el número ' + o.num + '.');
    if (i0) D.inv = D.inv.map(x => x.id == o.id ? o : x); else D.inv.push(o);
    upsertCliFromDoc(o); commit();
    toast((pre ? 'Presupuesto ' : R ? 'Rectificativa ' : 'Factura ') + o.num + ' guardado' + (pre ? '' : 'a') + '.');
    after(o.id);
  }

  return (
    <div className="form">
      <div className="fh"><h2>{title}</h2><span className="numtag">{num}</span></div>
      {R && <div className="callout">Rectifica a la factura <b>{R.num}</b> del {R.fecha}. Las líneas llegan en negativo para anularla; cámbialas si solo corriges una parte. La factura original no se modifica.
        <Field label="Motivo de la rectificación *" span><input value={f.rmot} onChange={e => set({ rmot: e.target.value })} /></Field></div>}
      <div className="grid3">
        {!R && <Field label="Tipo"><select value={f.est} onChange={e => set({ est: e.target.value as Inv['est'] })}>
          <option value="enviada">{i0 && isPre(i0) ? 'Pasar a factura' : 'Factura'}</option>
          {!(i0 && !isPre(i0)) && <option value="presupuesto">Presupuesto</option>}
          {i0 && isPre(i0) && <option value="rechazado">Presupuesto rechazado</option>}
        </select></Field>}
        <Field label="Fecha de emisión"><input type="date" value={f.fecha} onChange={e => set({ fecha: e.target.value })} /></Field>
        {pre ? <>
          <Field label="Entrega prevista *"><input type="date" value={f.entr} onChange={e => set({ entr: e.target.value })} /></Field>
          <Field label="Validez (días hábiles, mín. 12)"><input type="number" min={12} value={f.valid} onChange={e => set({ valid: +e.target.value })} /></Field>
        </> : <Field label="Vencimiento"><input type="date" value={f.venc} onChange={e => set({ venc: e.target.value })} /></Field>}
      </div>
      {converting && <p className="callout">Al guardar, este presupuesto pasa a factura con el siguiente número de factura. No se puede deshacer.</p>}
      <ClientBlock f={f} set={set} />
      <fieldset className="blk">
        <legend>Conceptos</legend>
        <LinesEd lin={lin} set={setLin} perLine docRate={f.igic} />
        <div className="grid3"><IgicPick v={f.igic} set={v => set({ igic: v })} /></div>
        {lin.some(l => l.ex) && <Field label="Motivo de la exención de IGIC * (artículo y norma)" span><input value={f.exen} onChange={e => set({ exen: e.target.value })} placeholder="Ej.: exento de IGIC, art. 10 Ley 20/1991" /></Field>}
        <MiniTotals lin={lin} igic={f.igic} />
      </fieldset>
      <Field label="Notas" span><textarea rows={2} value={f.notas} onChange={e => set({ notas: e.target.value })} /></Field>
      <div className="acts sticky"><button className="btn ghost" onClick={closeModal}>Cancelar</button><button className="btn" onClick={save}>Guardar</button></div>
    </div>
  );
}

/* ===== Fotos (compresión a 1000 px) y cámara ===== */
function imgComp(file: Blob, max = 1000, q = 0.72): Promise<string> {
  return new Promise((res, rej) => {
    const fr = new FileReader(); fr.onerror = rej;
    fr.onload = () => { const im = new Image(); im.onerror = rej; im.onload = () => { const s = Math.min(1, max / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(im.width * s)); c.height = Math.max(1, Math.round(im.height * s)); const x = c.getContext('2d')!; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height); res(c.toDataURL('image/jpeg', q)); }; im.src = fr.result as string; };
    fr.readAsDataURL(file);
  });
}
export const imgToData = (file: Blob, max = 500) => new Promise<string>((res, rej) => {
  const fr = new FileReader(); fr.onerror = rej;
  fr.onload = () => { const im = new Image(); im.onerror = rej; im.onload = () => { const s = Math.min(1, max / im.width), c = document.createElement('canvas'); c.width = im.width * s; c.height = im.height * s; c.getContext('2d')!.drawImage(im, 0, 0, c.width, c.height); res(c.toDataURL('image/png')); }; im.src = fr.result as string; };
  fr.readAsDataURL(file);
});
function Camera({ onShot, onClose, count }: { onShot: (d: string) => void; onClose: () => void; count: number }) {
  const v = useRef<HTMLVideoElement>(null), [err, setErr] = useState('');
  useEffect(() => {
    let st: MediaStream | null = null, dead = false;
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      .then(s => { if (dead) { s.getTracks().forEach(t => t.stop()); return; } st = s; if (v.current) { v.current.srcObject = s; v.current.play().catch(() => {}); } })
      .catch(() => setErr('No se puede abrir la cámara. Usa «Subir fotos».'));
    return () => { dead = true; st?.getTracks().forEach(t => t.stop()); };
  }, []);
  const shot = () => { const el = v.current; if (!el || !el.videoWidth) return; const s = Math.min(1, 1000 / Math.max(el.videoWidth, el.videoHeight)), c = document.createElement('canvas'); c.width = Math.round(el.videoWidth * s); c.height = Math.round(el.videoHeight * s); c.getContext('2d')!.drawImage(el, 0, 0, c.width, c.height); onShot(c.toDataURL('image/jpeg', 0.72)); };
  return (
    <div className="cam">
      {err ? <p>{err}</p> : <video ref={v} playsInline muted autoPlay />}
      <div className="cam-b"><span>{count} de 12 fotos</span><button className="btn ghost light" onClick={onClose}>Listo</button>{!err && <button className="btn" onClick={shot} disabled={count >= 12}><I n="cam" /> Hacer foto</button>}</div>
    </div>
  );
}

/* ===== Orden de trabajo ===== */
export function OTForm({ id, after }: { id?: number; after: (id: number) => void }) {
  const o0 = id ? D.ot.find(x => x.id == id) : undefined;
  const c0 = o0 ? findCli(o0.cli, '') : undefined;
  const [f, setF] = useState(() => ({
    num: o0?.num || nextNum('ot'), fecha: o0?.fecha || hoy(), entr: o0?.entr || '',
    cli: o0?.cli || '', dni: o0?.dni || '', cdir: o0?.cdir || c0?.dir || '', ctel: o0?.ctel || c0?.tel || '', cmail: o0?.cmail || c0?.mail || '',
    mat: o0?.mat || '', marca: o0?.marca || '', modelo: o0?.modelo || '', anio: o0?.anio || '', km: o0?.km || '', color: o0?.color || '',
    notas: o0?.notas || '', igic: o0?.igic ?? 7,
  }));
  const [lin, setLin] = useState<Lin[]>(() => o0 && o0.lin.length ? o0.lin.map(l => ({ ...l })) : [{ d: '', c: 1, p: 0 }]);
  const [fotos, setFotos] = useState(() => (o0?.fotos || []).map(x => ({ ...x })));
  const [cam, setCam] = useState(false);
  const fileIn = useRef<HTMLInputElement>(null);
  const set = (p: Partial<typeof f>) => setF(o => ({ ...o, ...p }));
  async function addFiles(fs: FileList | null) {
    if (!fs) return; const add: { id: string; data: string }[] = [];
    for (const file of Array.from(fs)) { if (fotos.length + add.length >= 12) { toast('Máximo 12 fotos por orden.'); break; } try { add.push({ id: uuid(), data: await imgComp(file) }); } catch { toast('No se ha podido leer una de las fotos.'); } }
    setFotos(a => [...a, ...add]);
  }
  function save() {
    const e = checkCli(f); if (e) return toast(e);
    if (!f.entr) return toast('Indica la fecha prevista de entrega del vehículo.');
    if (!f.num.trim()) return toast('Escribe el número de la orden.');
    if (D.ot.some(x => x.id != id && x.num.toLowerCase() == f.num.trim().toLowerCase())) return toast('Ya existe una orden con el número ' + f.num + '.');
    const L = cleanLin(lin);
    if (L.some(l => !l.t)) return toast('Marca en cada trabajo si es pieza o mano de obra.');
    const o: OT = {
      id: o0?.id || newId(), num: f.num.trim(), fecha: f.fecha || hoy(), entr: f.entr, cli: f.cli.trim(), dni: f.dni.trim(), cdir: f.cdir.trim(), ctel: f.ctel.trim(), cmail: f.cmail.trim(),
      mat: f.mat.trim(), marca: f.marca.trim(), modelo: f.modelo.trim(), anio: f.anio, km: f.km, color: f.color, veh: (f.marca + ' ' + f.modelo).trim(),
      notas: f.notas, igic: f.igic, lin: L, fotos, pres: o0?.pres || '', term: !!o0?.term, fterm: o0?.fterm || '', firma: o0?.firma || '', ffirma: o0?.ffirma || '', emp: empSnap(), envios: o0?.envios || [],
    };
    if (o0) D.ot = D.ot.map(x => x.id == o.id ? o : x); else D.ot.push(o);
    upsertCliFromDoc(o); commit();
    toast('Orden ' + o.num + (o0 ? ' guardada.' : ' creada.'));
    after(o.id);
  }
  return (
    <div className="form">
      {cam && <Camera count={fotos.length} onClose={() => setCam(false)} onShot={d => setFotos(a => a.length >= 12 ? a : [...a, { id: uuid(), data: d }])} />}
      <div className="fh"><h2>{o0 ? 'Editar orden de trabajo' : 'Nueva orden de trabajo'}</h2><span className="numtag">{f.num}</span></div>
      <div className="grid3">
        <Field label="Número"><input value={f.num} onChange={e => set({ num: e.target.value })} /></Field>
        <Field label="Fecha de entrada"><input type="date" value={f.fecha} onChange={e => set({ fecha: e.target.value })} /></Field>
        <Field label="Entrega prevista *"><input type="date" value={f.entr} onChange={e => set({ entr: e.target.value })} /></Field>
      </div>
      <ClientBlock f={f} set={set} contact />
      <Field label="Observaciones (daños, avería, lo que pide el cliente)" span><textarea rows={3} value={f.notas} onChange={e => set({ notas: e.target.value })} /></Field>
      <fieldset className="blk">
        <legend>Fotos del vehículo <span className="cnt">{fotos.length}/12</span></legend>
        <div className="fgrid">{fotos.map((x, k) => <div key={x.id} className="ph"><img src={x.data} alt={'Foto ' + (k + 1)} /><button title="Quitar foto" onClick={() => setFotos(a => a.filter(y => y.id != x.id))}><I n="x" s={14} /></button></div>)}</div>
        <div className="acts left">
          <button className="btn ghost sm" disabled={fotos.length >= 12} onClick={() => (navigator.mediaDevices as any)?.getUserMedia ? setCam(true) : fileIn.current?.click()}><I n="cam" s={16} /> Hacer foto</button>
          <button className="btn ghost sm" disabled={fotos.length >= 12} onClick={() => fileIn.current?.click()}>Subir fotos</button>
          <input ref={fileIn} type="file" accept="image/*" multiple hidden onChange={e => { addFiles(e.target.files); e.target.value = ''; }} />
        </div>
      </fieldset>
      <fieldset className="blk">
        <legend>Trabajos a realizar</legend>
        <LinesEd lin={lin} set={setLin} perLine={false} docRate={f.igic} />
        <div className="grid3"><IgicPick v={f.igic} set={v => set({ igic: v })} /></div>
        <MiniTotals lin={lin} igic={f.igic} />
        <p className="sub">{o0?.pres ? 'Esta orden ya tiene el presupuesto ' + o0.pres + '; los cambios aquí no lo modifican.' : 'El presupuesto se genera solo al marcar la orden como terminada (si tiene trabajos).'}</p>
      </fieldset>
      <div className="acts sticky"><button className="btn ghost" onClick={closeModal}>Cancelar</button><button className="btn" onClick={save}>{o0 ? 'Guardar' : 'Crear orden'}</button></div>
    </div>
  );
}

/* ===== Firma con el dedo ===== */
export function SignPad({ title, sub, onOk, onCancel }: { title: string; sub: string; onOk: (d: string) => void; onCancel?: () => void }) {
  const cv = useRef<HTMLCanvasElement>(null), st = useRef({ dr: false, any: false, x: 0, y: 0 });
  useEffect(() => {
    const c = cv.current!, r = devicePixelRatio || 1, w = c.clientWidth || 320, h = 220;
    c.width = Math.round(w * r); c.height = Math.round(h * r);
    const x = c.getContext('2d')!; x.scale(r, r); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.lineWidth = 2.4; x.lineCap = 'round'; x.lineJoin = 'round'; x.strokeStyle = '#15171a';
  }, []);
  const pt = (e: React.PointerEvent) => { const b = cv.current!.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  const clear = () => { const c = cv.current!, x = c.getContext('2d')!; x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.restore(); st.current.any = false; };
  return (
    <div className="form">
      <h2>{title}</h2><p className="sub">{sub}</p>
      <canvas ref={cv} className="pad" aria-label="Recuadro de firma"
        onPointerDown={e => { e.preventDefault(); cv.current!.setPointerCapture(e.pointerId); const [x, y] = pt(e); Object.assign(st.current, { dr: true, any: true, x, y }); const g = cv.current!.getContext('2d')!; g.beginPath(); g.arc(x, y, 1.2, 0, 7); g.fillStyle = '#15171a'; g.fill(); }}
        onPointerMove={e => { const s = st.current; if (!s.dr) return; const [x, y] = pt(e); const g = cv.current!.getContext('2d')!; g.beginPath(); g.moveTo(s.x, s.y); g.lineTo(x, y); g.stroke(); s.x = x; s.y = y; }}
        onPointerUp={() => { st.current.dr = false; }} onPointerCancel={() => { st.current.dr = false; }} />
      <div className="acts">{onCancel && <button className="btn ghost" onClick={onCancel}>Cancelar</button>}<button className="btn ghost" onClick={clear}>Borrar</button>
        <button className="btn" onClick={() => st.current.any ? onOk(cv.current!.toDataURL('image/png')) : toast('El cliente todavía no ha firmado.')}>Aceptar firma</button></div>
    </div>
  );
}

/* ===== Cliente ===== */
export function ClientForm({ id }: { id?: number }) {
  const c0 = id ? D.cli.find(x => x.id == id) : undefined;
  const [f, setF] = useState({ nombre: c0?.nombre || '', dni: c0?.dni || '', tel: c0?.tel || '', dir: c0?.dir || '', mail: c0?.mail || '' });
  const [vs, setVs] = useState<Veh[]>(() => c0 && c0.vehs.length ? c0.vehs.map(v => ({ ...v })) : [{ mat: '', marca: '', modelo: '', anio: '', color: '' }]);
  const set = (p: Partial<typeof f>) => setF(o => ({ ...o, ...p }));
  const upV = (k: number, p: Partial<Veh>) => setVs(a => a.map((v, j) => j == k ? { ...v, ...p } : v));
  function save() {
    if (f.nombre.trim().split(/\s+/).length < 2) return toast('Escribe nombre y apellidos del cliente.');
    if (!f.dni.trim()) return toast('Escribe el DNI o CIF del cliente.');
    if (!f.dir.trim()) return toast('Escribe la dirección del cliente.');
    const o: Cli = { id: c0?.id || newId(), nombre: f.nombre.trim(), dni: f.dni.trim(), tel: f.tel.trim(), dir: f.dir.trim(), mail: f.mail.trim(), vehs: vs.filter(v => (v.mat + v.marca + v.modelo).trim()) };
    if (c0) D.cli = D.cli.map(x => x.id == o.id ? o : x); else D.cli.push(o);
    commit(); closeModal(); toast('Cliente guardado.');
  }
  return (
    <div className="form">
      <div className="fh"><h2>{c0 ? 'Editar cliente' : 'Nuevo cliente'}</h2></div>
      <div className="grid2">
        <Field label="Nombre y apellidos *" span><input value={f.nombre} onChange={e => set({ nombre: e.target.value })} /></Field>
        <Field label="DNI / CIF *"><input value={f.dni} onChange={e => set({ dni: e.target.value })} /></Field>
        <Field label="Teléfono"><input inputMode="tel" value={f.tel} onChange={e => set({ tel: e.target.value })} /></Field>
        <Field label="Dirección *" span><input value={f.dir} onChange={e => set({ dir: e.target.value })} /></Field>
        <Field label="Correo electrónico" span><input type="email" value={f.mail} onChange={e => set({ mail: e.target.value })} /></Field>
      </div>
      <fieldset className="blk">
        <legend>Vehículos</legend>
        {vs.map((v, k) => (
          <div className="vrow" key={k}>
            <input className="plate" placeholder="Matrícula" value={v.mat} onChange={e => upV(k, { mat: e.target.value.toUpperCase() })} />
            <input placeholder="Marca" value={v.marca} onChange={e => upV(k, { marca: e.target.value })} />
            <input placeholder="Modelo" value={v.modelo} onChange={e => upV(k, { modelo: e.target.value })} />
            <input placeholder="Año" value={v.anio} onChange={e => upV(k, { anio: e.target.value })} />
            <input placeholder="Color" value={v.color} onChange={e => upV(k, { color: e.target.value })} />
            <button className="icon" title="Quitar vehículo" onClick={() => setVs(a => a.filter((_, j) => j != k))}><I n="x" s={16} /></button>
          </div>
        ))}
        <button className="btn ghost sm" onClick={() => setVs(a => [...a, { mat: '', marca: '', modelo: '', anio: '', color: '' }])}><I n="plus" s={15} /> Añadir vehículo</button>
      </fieldset>
      <div className="acts sticky"><button className="btn ghost" onClick={closeModal}>Cancelar</button><button className="btn" onClick={save}>Guardar cliente</button></div>
    </div>
  );
}

/* ===== Usuario ===== */
export function UserForm({ id }: { id?: number }) {
  const u0 = id ? D.usr.find(x => x.id == id) : undefined;
  const [f, setF] = useState({ nombre: u0?.nombre || '', email: u0?.email || '', pass: CLOUD ? '' : (u0?.pass || ''), rol: (u0?.rol || 'Usuario') as Rol });
  const set = (p: Partial<typeof f>) => setF(o => ({ ...o, ...p }));
  const [busy, setBusy] = useState(false);
  async function save() {
    if (!f.nombre.trim() || !f.email.trim()) return toast('Escribe el nombre y el correo' + (CLOUD ? '.' : ' o usuario.'));
    const min = CLOUD ? 8 : 4;
    if (CLOUD && u0 ? (f.pass && f.pass.length < min) : f.pass.length < min) return toast('La contraseña debe tener al menos ' + min + ' caracteres.');
    if (D.usr.some(x => x.id != id && norm(x.email) == norm(f.email))) return toast('Ya hay un usuario con ese correo.');
    if (u0 && u0.id == me?.id && f.rol != 'Administrador') return toast('No puedes quitarte a ti mismo el rol de administrador.');
    if (CLOUD) {
      setBusy(true);
      const c = await import('./cloud');
      try { await c.userSave({ uid: u0?.uid, nombre: f.nombre.trim(), email: f.email.trim(), pass: f.pass, rol: f.rol }); closeModal(); toast('Usuario guardado.'); }
      catch (e: any) { toast(c.errMsg(e)); }
      finally { setBusy(false); }
      return;
    }
    const o: Usr = { id: u0?.id || newId(), nombre: f.nombre.trim(), email: f.email.trim(), pass: f.pass, rol: f.rol };
    if (u0) D.usr = D.usr.map(x => x.id == o.id ? o : x); else D.usr.push(o);
    if (me && o.id == me.id) setSession(o);
    commit(); closeModal(); toast('Usuario guardado.');
  }
  return (
    <div className="form narrow">
      <h2>{u0 ? 'Editar usuario' : 'Nuevo usuario'}</h2>
      <Field label="Nombre"><input value={f.nombre} onChange={e => set({ nombre: e.target.value })} /></Field>
      <Field label={CLOUD ? 'Correo electrónico para entrar' : 'Correo o usuario para entrar'}><input value={f.email} readOnly={CLOUD && !!u0} onChange={e => set({ email: e.target.value })} autoComplete="off" /></Field>
      <Field label={CLOUD ? (u0 ? 'Nueva contraseña (déjala vacía para no cambiarla)' : 'Contraseña (mínimo 8 caracteres)') : 'Contraseña'}><input value={f.pass} onChange={e => set({ pass: e.target.value })} autoComplete="off" /></Field>
      <Field label="Rol" hint={{ Administrador: 'Ve todo y gestiona usuarios, empresa y copias.', Usuario: 'Facturas, presupuestos, órdenes y clientes.', Taller: 'Solo órdenes de trabajo y presupuestos.' }[f.rol]}>
        <select value={f.rol} onChange={e => set({ rol: e.target.value as Rol })}><option>Usuario</option><option>Taller</option><option>Administrador</option></select></Field>
      <div className="acts"><button className="btn ghost" onClick={closeModal}>Cancelar</button><button className="btn" disabled={busy} onClick={save}>{busy ? 'Guardando…' : u0 ? 'Guardar' : 'Crear usuario'}</button></div>
    </div>
  );
}
export const delUser = (u: Usr) => {
  if (D.usr.length < 2) return toast('Debe quedar al menos un usuario.');
  if (u.id == me?.id) return toast('No puedes borrar el usuario con el que has entrado.');
  if (u.rol == 'Administrador' && D.usr.filter(x => x.rol == 'Administrador').length < 2) return toast('Debe quedar al menos un administrador.');
  ask('¿Borrar al usuario ' + u.nombre + '?', async () => { if (CLOUD) { const c = await import('./cloud'); try { await c.userDelete(u); toast('Usuario borrado.'); } catch (e: any) { toast(c.errMsg(e)); } return; } D.usr = D.usr.filter(x => x.id != u.id); commit(); }, 'Borrar', true);
};
export { openModal };
