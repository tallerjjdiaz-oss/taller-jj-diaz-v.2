import React, { useLayoutEffect, useRef, useState } from 'react';
import { D, Inv, OT, Emp, calc, eur, fdate, pct, isPre, cliOf, lineRate, commit, hoy, vencDef } from './store';
import logoInk from './assets/logo-ink.png';
import { toast } from './ui';

export const DOC_W = 718; // 190 mm a 96 ppp
const A4_H = Math.round(DOC_W * 277 / 190); // alto útil del folio con márgenes de 10 mm

/* ===== Piezas comunes del documento ===== */
const L = ({ v, pre = '' }: { v?: string; pre?: string }) => v ? <div>{pre}{v}</div> : null;
function Party({ title, name, rows }: { title: string; name: string; rows: [string, string | undefined][] }) {
  return <div className="d-party"><div className="d-lab">{title}</div><b>{name || '—'}</b>{rows.map(([p, v], k) => <L key={k} pre={p} v={v} />)}</div>;
}
function Vehicle({ x }: { x: { mat: string; marca: string; modelo: string; anio: string; km: string; color: string; veh?: string } }) {
  const V: [string, string][] = ([['Matrícula', x.mat], ['Marca', x.marca], ['Modelo', x.modelo], ['Año', x.anio], ['Kilómetros', x.km ? x.km + ' km' : ''], ['Color', x.color]] as [string, string][]).filter(v => v[1]);
  if (!x.marca && !x.modelo && x.veh) V.splice(1, 0, ['Vehículo', x.veh]);
  if (!V.length) return null;
  return <div className="d-veh"><div className="d-lab">Vehículo</div><div className="d-vg">{V.map(([t, v]) => <div key={t}><small>{t}</small><b>{v}</b></div>)}</div></div>;
}
function Lines({ x, mix }: { x: { lin: Inv['lin']; igic: number }; mix: boolean }) {
  const k = calc(x);
  return (
    <table className="d-tab">
      <thead><tr><th>Concepto</th><th className="r">Cant.</th><th className="r">Precio unit.</th><th className="r">Importe</th></tr></thead>
      <tbody>{x.lin.map((l, n) => (
        <tr key={n}><td>{l.d}{(l.t || mix) && <small>{[l.t == 'mo' ? 'Mano de obra (horas)' : l.t == 'pieza' ? 'Pieza' : '', mix ? (l.ex ? 'Exento de IGIC' : 'IGIC ' + pct(lineRate(l, x.igic) as number) + ' %') : ''].filter(Boolean).join(' · ')}</small>}</td>
          <td className="r">{String(l.c).replace('.', ',')}</td><td className="r">{eur(l.p)}</td><td className="r">{eur(k.ls[n])}</td></tr>
      ))}</tbody>
    </table>
  );
}
function Totals({ x }: { x: { lin: Inv['lin']; igic: number } }) {
  const k = calc(x), mix = k.gr.length > 1 || k.ex != 0;
  return (
    <div className="d-tot">
      <div><span>Subtotal</span><span>{eur(k.base)}</span></div>
      {!mix ? <div><span>IGIC ({pct(k.gr.length ? k.gr[0].r : x.igic)} %)</span><span>{eur(k.ig)}</span></div>
        : <>{k.gr.map(g => <React.Fragment key={g.r}><div><span>Base {pct(g.r)} %</span><span>{eur(g.b)}</span></div><div><span>IGIC {pct(g.r)} %</span><span>{eur(g.ig)}</span></div></React.Fragment>)}
          {k.ex != 0 && <div><span>Base exenta</span><span>{eur(k.ex)}</span></div>}</>}
      <div className="d-grand"><span>Total</span><b>{eur(k.total)}</b></div>
    </div>
  );
}
function Sign({ title, img }: { title: string; img?: string }) {
  return <div className="d-sign"><div className="d-lab">{title}</div>{img ? <img src={img} alt="" /> : <div className="d-sp" />}</div>;
}
const empOf = (x: { emp?: Partial<Emp> }) => { const e: any = {}; (['nombre', 'cif', 'tel', 'mail', 'dir'] as const).forEach(k => e[k] = (x.emp && x.emp[k]) || D.emp[k] || ''); return e as Emp; };
function Head({ title, num }: { title: string; num: string }) {
  return <><div className="d-logo"><img src={D.emp.logo || logoInk} alt="" /></div><div className="d-head"><h1>{title}</h1><div className="d-num">{num}</div></div></>;
}
const Lopd = ({ t }: { t?: string }) => t ? <div className="d-lopd">{t}</div> : null;

/* ===== Factura / presupuesto / rectificativa ===== */
export function InvDoc({ i }: { i: Inv }) {
  const e = empOf(i), c = cliOf(i.cli) || ({} as any), k = calc(i), mix = k.gr.length > 1 || k.ex != 0, pre = isPre(i);
  const orig = i.rect ? D.inv.find(x => x.num == i.rect) : null, rby = D.inv.filter(x => x.rect && x.rect == i.num).map(x => x.num);
  return (
    <div className="doc">
      <Head title={pre ? 'Presupuesto' : i.rect ? 'Factura rectificativa' : 'Factura'} num={i.num} />
      {i.rect && <div className="d-note">Rectifica a la factura <b>{i.rect}</b>{orig ? ' de fecha ' + fdate(orig.fecha) : ''}. Motivo: {i.rmot || '—'}</div>}
      {rby.length > 0 && <div className="d-note">Rectificada por: {rby.join(', ')}</div>}
      <div className="d-dates">
        <div><div className="d-lab">Fecha de emisión</div>{fdate(i.fecha)}</div>
        {pre ? <><div><div className="d-lab">Validez</div>{i.valid || 12} días hábiles</div><div><div className="d-lab">Entrega prevista</div>{fdate(i.entr)}</div></>
          : <div><div className="d-lab">Vencimiento</div>{fdate(i.venc || vencDef(i.fecha))}</div>}
      </div>
      <div className="d-parties">
        <Party title="Emisor" name={e.nombre} rows={[['NIF: ', e.cif], ['', e.dir], ['', e.tel], ['', e.mail]]} />
        <Party title={pre ? 'Cliente' : 'Facturar a'} name={i.cli} rows={[['NIF: ', i.dni], ['', i.cdir || c.dir], ['', i.ctel || c.tel], ['', i.cmail || c.mail]]} />
      </div>
      <Vehicle x={i} />
      <Lines x={i} mix={mix} />
      <Totals x={i} />
      {!pre && !i.rect && <div className="d-small">Garantía de la reparación: tres meses o 2.000 kilómetros desde la entrega del vehículo, incluidos materiales y mano de obra (art. 16 del Real Decreto 1457/1986).</div>}
      {k.ex != 0 && i.exen && <div className="d-small">Operación exenta de IGIC: {i.exen}</div>}
      {i.notas && <div className="d-notes"><div className="d-lab">Notas</div>{i.notas}</div>}
      <div className={'d-signs' + (pre ? ' two' : '')}>
        {pre && <Sign title="Conforme del cliente (firma y fecha)" />}
        <Sign title="Firma" img={D.emp.firma} />
      </div>
      <Lopd t={D.emp.lopd || i.emp?.lopd} />
    </div>
  );
}

/* ===== Orden de trabajo ===== */
export function OTDoc({ o }: { o: OT }) {
  const e = empOf(o), c = cliOf(o.cli) || ({} as any);
  return (
    <div className="doc">
      <Head title="Orden de trabajo" num={o.num} />
      <div className="d-dates">
        <div><div className="d-lab">Fecha de entrada</div>{fdate(o.fecha)}</div>
        <div><div className="d-lab">Entrega prevista</div>{fdate(o.entr)}</div>
        {o.pres && <div><div className="d-lab">Presupuesto</div>{o.pres}</div>}
      </div>
      <div className="d-parties">
        <Party title="Emisor" name={e.nombre} rows={[['NIF: ', e.cif], ['', e.dir], ['', e.tel], ['', e.mail]]} />
        <Party title="Cliente" name={o.cli} rows={[['NIF: ', o.dni], ['', o.cdir || c.dir], ['', o.ctel || c.tel], ['', o.cmail || c.mail]]} />
      </div>
      <Vehicle x={o} />
      {o.notas && <div className="d-notes"><div className="d-lab">Observaciones</div>{o.notas}</div>}
      {o.lin.length > 0 && <><div className="d-lab" style={{ marginTop: 18 }}>Trabajos a realizar</div><Lines x={o} mix={false} /><Totals x={o} /></>}
      {o.fotos.length > 0 && <div className="d-fotos"><div className="d-lab">Fotos del vehículo</div><div>{o.fotos.map(f => <img key={f.id} src={f.data} alt="" />)}</div></div>}
      <div className="d-signs two">
        <Sign title="Firma del cliente" img={o.firma} />
        <Sign title="Firma" img={D.emp.firma} />
      </div>
      <Lopd t={D.emp.lopd || o.emp?.lopd} />
    </div>
  );
}

/* ===== Vista escalada en pantalla (el documento siempre se maqueta a 190 mm) ===== */
export function Scaled({ children }: { children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null);
  const [st, setSt] = useState({ s: 1, h: 0, x: 0 });
  useLayoutEffect(() => {
    const f = () => { if (!box.current || !inner.current) return; const w = box.current.clientWidth, s = Math.min(1, w / DOC_W); setSt({ s, h: inner.current.offsetHeight * s, x: Math.max(0, (w - DOC_W * s) / 2) }); };
    f(); const ro = new ResizeObserver(f); if (box.current) ro.observe(box.current); if (inner.current) ro.observe(inner.current);
    return () => ro.disconnect();
  }, []);
  return <div ref={box} className="scaled" style={{ height: st.h || undefined }}><div ref={inner} className="scaled-in" style={{ width: DOC_W, transform: `translateX(${st.x}px) scale(${st.s})` }}>{children}</div></div>;
}

/* ===== Imprimir en una sola hoja ===== */
function fitPrint() {
  const d = document.querySelector('.sheet .doc') as HTMLElement | null; if (!d) return;
  const c = d.cloneNode(true) as HTMLElement;
  c.style.cssText = `position:fixed;left:-9999px;top:0;width:${DOC_W}px;min-height:0`;
  document.body.appendChild(c); const h = c.offsetHeight; c.remove();
  document.documentElement.style.setProperty('--pz', String(h > A4_H ? A4_H / h * 0.99 : 1));
}
addEventListener('beforeprint', fitPrint);
export function printDoc() {
  fitPrint();
  let ok = false; const f = () => { ok = true; };
  addEventListener('beforeprint', f, { once: true });
  try { window.print(); } catch { /* */ }
  setTimeout(() => { removeEventListener('beforeprint', f); if (!ok) toast('Este navegador no deja imprimir desde aquí. Usa «Guardar PDF» y imprímelo desde el archivo.'); }, 900);
}

/* ===== PDF (A4, una hoja) ===== */
export async function makePdf(): Promise<Blob> {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);
  await (document as any).fonts?.ready;
  const src = document.querySelector('.sheet .doc') as HTMLElement;
  const cl = src.cloneNode(true) as HTMLElement;
  cl.style.cssText = `position:fixed;left:-9999px;top:0;width:${DOC_W}px;margin:0;transform:none`;
  document.body.appendChild(cl);
  let cv: HTMLCanvasElement;
  try { cv = await html2canvas(cl, { scale: 2, backgroundColor: '#ffffff', useCORS: true }); } finally { cl.remove(); }
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
  const fw = Math.min(190, 277 * cv.width / cv.height);
  pdf.addImage(cv.toDataURL('image/jpeg', 0.92), 'JPEG', (210 - fw) / 2, 10, fw, fw * cv.height / cv.width);
  return pdf.output('blob');
}
export async function saveFile(blob: Blob, name: string) {
  const w = window as any; let dl: any = null;
  try { dl = w.claude ? await w.claude.use('downloads') : null; } catch { dl = null; }
  if (dl) { await dl.save({ filename: name, data: blob }); return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
export const fileName = (pref: string, num: string) => pref + '-' + String(num).replace(/[^\w-]+/g, '-') + '.pdf';

/* ===== Envío por WhatsApp / correo / compartir ===== */
export function waNum(t: string) {
  let d = String(t || '').replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1); else if (d.startsWith('00')) d = d.slice(2); else if (d.length == 9) d = '34' + d;
  return d.length >= 10 && d.length <= 15 ? d : '';
}
export function SendPanel({ x, kind, onBack }: { x: Inv | OT; kind: 'inv' | 'ot'; onBack: () => void }) {
  const c = cliOf(x.cli) || ({} as any);
  const emp = (x.emp && x.emp.nombre) || D.emp.nombre;
  const isOT = kind == 'ot', tit = isOT ? 'Orden de trabajo' : isPre(x as Inv) ? 'Presupuesto' : 'Factura';
  const art = isOT ? 'su orden de trabajo' : isPre(x as Inv) ? 'el presupuesto' : 'la factura';
  const total = x.lin.length ? calc(x).total : 0;
  const [tel, setTel] = useState(x.ctel || c.tel || '');
  const [mail, setMail] = useState(x.cmail || c.mail || '');
  const [msg, setMsg] = useState(`Hola ${x.cli}, le envío ${art} ${x.num}${emp ? ' de ' + emp : ''}${x.mat ? ' (vehículo ' + x.mat + ')' : ''}${!isOT && total ? ' por importe de ' + eur(total) : ''}. Un saludo.`);
  const [st, setSt] = useState(''), [busy, setBusy] = useState(false);
  const name = fileName(tit.replace(/ /g, '-'), x.num), asunto = tit + ' ' + x.num + (emp ? ' - ' + emp : '');
  const log = (canal: string, dest: string) => { x.envios = [{ canal, dest, fecha: new Date().toISOString() }, ...(x.envios || [])].slice(0, 10); commit(); };
  async function go(canal: 'whatsapp' | 'email' | 'compartir') {
    const t = waNum(tel);
    if (canal == 'whatsapp' && !t) return setSt('Escribe un teléfono válido, por ejemplo 600 123 456.');
    if (canal == 'email' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail.trim())) return setSt('Escribe un correo electrónico válido.');
    setBusy(true); setSt('Generando el PDF…');
    try {
      const blob = await makePdf(), f = new File([blob], name, { type: 'application/pdf' });
      const nav = navigator as any, canFiles = !!(nav.canShare && nav.canShare({ files: [f] }));
      if (canal == 'compartir' || (canal == 'whatsapp' && canFiles && matchMedia('(pointer:coarse)').matches)) {
        if (!canFiles) throw new Error('este dispositivo no permite compartir archivos. Usa WhatsApp o Correo.');
        await nav.share({ files: [f], title: asunto, text: msg });
        log(canal, canal == 'whatsapp' ? t : ''); setSt(canal == 'whatsapp' ? 'Elige WhatsApp y el contacto: el PDF va adjunto.' : 'Compartido.'); return;
      }
      await saveFile(blob, name);
      const url = canal == 'whatsapp' ? 'https://wa.me/' + t + '?text=' + encodeURIComponent(msg) : 'mailto:' + mail.trim() + '?subject=' + encodeURIComponent(asunto) + '&body=' + encodeURIComponent(msg);
      log(canal, canal == 'whatsapp' ? t : mail.trim());
      if (canal == 'email') location.href = url; else window.open(url, '_blank', 'noopener');
      setSt(`El PDF «${name}» se ha descargado. Adjúntalo en ${canal == 'whatsapp' ? 'el chat de WhatsApp con el clip' : 'el correo'}.`);
    } catch (e: any) { setSt(e?.name == 'AbortError' ? '' : 'No se ha podido enviar: ' + (e?.message || e)); }
    finally { setBusy(false); }
  }
  return (
    <div className="send">
      <div className="send-h"><button className="btn ghost sm" onClick={onBack}>Volver al documento</button><h2>Enviar {tit.toLowerCase()} {x.num}</h2></div>
      {isOT && !(x as OT).firma && <p className="warn">Esta orden todavía no está firmada por el cliente.</p>}
      <div className="grid2">
        <label className="fld"><span className="fl">WhatsApp (teléfono)</span><input inputMode="tel" value={tel} onChange={e => setTel(e.target.value)} placeholder="600 123 456" /></label>
        <label className="fld"><span className="fl">Correo electrónico</span><input type="email" value={mail} onChange={e => setMail(e.target.value)} placeholder="cliente@correo.com" /></label>
        <label className="fld span"><span className="fl">Mensaje</span><textarea rows={3} value={msg} onChange={e => setMsg(e.target.value)} /></label>
      </div>
      <div className="acts left">
        <button className="btn wa" disabled={busy} onClick={() => go('whatsapp')}>WhatsApp</button>
        <button className="btn" disabled={busy} onClick={() => go('email')}>Correo</button>
        <button className="btn ghost" disabled={busy} onClick={() => go('compartir')}>Compartir PDF…</button>
      </div>
      <p className="sub" role="status">{st}</p>
      {(x.envios || []).length > 0 && <div className="hist"><b>Envíos anteriores</b>{x.envios!.map((v, k) => <div key={k}>{({ whatsapp: 'WhatsApp', email: 'Correo', compartir: 'Compartido' } as any)[v.canal] || v.canal}{v.dest ? ' a ' + v.dest : ''} · {new Date(v.fecha).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' })}</div>)}</div>}
    </div>
  );
}
export const today = hoy;
