import React, { useState } from 'react';
import { CLOUD, D, Inv, OT, commit, useStore, isPre, hoy, vencDef, nextNum, FP, cliOf, role } from './store';
import { openModal, closeModal, toast, ask, I } from './ui';
import { InvDoc, OTDoc, Scaled, printDoc, makePdf, saveFile, fileName, SendPanel } from './docs';
import { InvoiceForm, OTForm, SignPad } from './forms';

/* ===== Abrir cosas ===== */
export const openInv = (id: number) => openModal(<InvView id={id} />, { doc: true });
/* Las fotos se descargan/descifran al abrir la orden, no al arrancar (así la app abre rápido) */
const loadPh = async (o: OT) => { if (CLOUD) { const c = await import('./cloud'); await c.loadFotos(o); } else { const v = await import('./vault'); await v.loadPhotos(o); } };
const fotos = (id: number) => { const o = D.ot.find(x => x.id == id); if (o && o.fotos.some(f => !f.data)) loadPh(o); };
export const openOT = (id: number) => { fotos(id); openModal(<OTView id={id} />, { doc: true }); };
/* Antes de crear un documento se relee el archivo por si otro dispositivo acaba de crear uno (evita números repetidos) */
const fresh = async () => { if (!CLOUD) { const v = await import('./vault'); await v.checkOutside(); } };
export const newInvoice = async (asPre = false) => { await fresh(); openModal(<InvoiceForm asPre={asPre} after={openInv} />, { wide: true }); };
export const editInvoice = (id: number) => openModal(<InvoiceForm id={id} after={openInv} />, { wide: true });
export const rectify = (id: number) => openModal(<InvoiceForm rectOf={id} after={openInv} />, { wide: true });
export const newOT = async () => { await fresh(); openModal(<OTForm after={id => askSign(id, true)} />, { wide: true }); };
export const editOT = async (id: number) => { const o = D.ot.find(x => x.id == id); if (o && o.fotos.some(f => !f.data)) await loadPh(o); openModal(<OTForm id={id} after={openOT} />, { wide: true }); };

/* ===== Estados ===== */
export function setCobro(i: Inv, v: 'enviada' | 'pagada') {
  if (v == 'pagada' && i.est != 'pagada') return askPago(i);
  i.est = v; delete i.fpago; delete i.fpm; commit(); toast(i.num + ' marcada como pendiente de cobro.');
}
function askPago(i: Inv) {
  openModal(
    <div className="form narrow">
      <h2>¿Cómo se ha cobrado {i.num}?</h2>
      <div className="paygrid">{Object.keys(FP).map(k => (
        <button key={k} className="pay" onClick={() => { i.est = 'pagada'; i.fpago = hoy(); i.fpm = k; commit(); closeModal(); toast(i.num + ' cobrada (' + FP[k] + ').'); }}>{FP[k]}</button>
      ))}</div>
      <div className="acts"><button className="btn ghost" onClick={closeModal}>Cancelar</button></div>
    </div>
  );
}
export function setTipo(i: Inv, v: string) {
  if (!isPre(i)) return;
  if (v == 'factura') {
    const c = cliOf(i.cli);
    if (!((i.cdir || c?.dir || '').trim())) return toast('Falta la dirección del cliente. Edita el presupuesto y añádela antes de pasarlo a factura.');
    return ask('¿Pasar ' + i.num + ' a factura?', () => {
      const old = i.num; i.num = nextNum('factura'); i.est = 'enviada'; i.fecha = hoy(); i.venc = vencDef(i.fecha); delete i.frech;
      D.ot.forEach(o => { if (o.pres == old) o.pres = i.num; });
      commit(); toast('El presupuesto ' + old + ' es ahora la factura ' + i.num + '.');
    }, 'Pasar a factura', false, 'Recibirá el siguiente número de factura y no se puede deshacer.');
  }
  i.est = v as Inv['est']; if (v == 'rechazado') i.frech = hoy(); else delete i.frech; commit();
}

/* ===== Barra de acciones del documento ===== */
function DocBar({ children }: { children: React.ReactNode }) { return <div className="docbar">{children}</div>; }
function useDocState() { const [mode, setMode] = useState<'doc' | 'print' | 'send'>('doc'); const [busy, setBusy] = useState(false); return { mode, setMode, busy, setBusy }; }

function InvView({ id }: { id: number }) {
  useStore(); const i = D.inv.find(x => x.id == id); const s = useDocState();
  if (!i) return null;
  const pre = isPre(i), taller = role() == 'Taller';
  const pdf = async () => { s.setBusy(true); try { await saveFile(await makePdf(), fileName(pre ? 'Presupuesto' : 'Factura', i.num)); toast('PDF guardado.'); } catch (e: any) { if (e?.code != 'declined') toast('No se pudo generar el PDF.'); } s.setBusy(false); };
  return (
    <>
      <DocBar>
        <button className="btn ghost sm" onClick={closeModal}><I n="x" s={16} /> Cerrar</button>
        <div className="docbar-st">
          {pre ? <span className={'pill ' + i.est}>{i.est == 'rechazado' ? 'Rechazado' : 'Presupuesto'}</span>
            : <span className={'pill ' + i.est}>{i.est == 'pagada' ? 'Cobrada' + (i.fpm ? ' · ' + FP[i.fpm] : '') : 'Pendiente de cobro'}</span>}
          <small>Solo lo ves tú, no sale impreso</small>
        </div>
        <div className="docbar-acts">
          {s.mode == 'print' ? <>
            <button className="btn ghost sm" onClick={() => s.setMode('doc')}>Volver</button>
            <button className="btn ghost sm" disabled={s.busy} onClick={pdf}><I n="down" s={16} /> {s.busy ? 'Generando…' : 'Guardar PDF'}</button>
            <button className="btn sm" onClick={printDoc}><I n="print" s={16} /> Mandar a la impresora</button>
          </> : s.mode == 'doc' ? <>
            {pre && !taller && <button className="btn ghost sm" onClick={() => editInvoice(i.id)}><I n="edit" s={16} /> Editar</button>}
            {!pre && !taller && <button className="btn ghost sm" onClick={() => rectify(i.id)}>Rectificar</button>}
            {!pre && !taller && (i.est == 'pagada'
              ? <button className="btn ghost sm" onClick={() => setCobro(i, 'enviada')}>Marcar pendiente</button>
              : <button className="btn ghost sm" onClick={() => setCobro(i, 'pagada')}><I n="check" s={16} /> Cobrar</button>)}
            {pre && i.est == 'presupuesto' && !taller && <button className="btn ghost sm" onClick={() => setTipo(i, 'factura')}>Pasar a factura</button>}
            <button className="btn ghost sm" onClick={() => s.setMode('send')}><I n="send" s={16} /> Enviar</button>
            <button className="btn sm" onClick={() => s.setMode('print')}><I n="print" s={16} /> Imprimir</button>
          </> : null}
        </div>
      </DocBar>
      {s.mode == 'send' && <SendPanel x={i} kind="inv" onBack={() => s.setMode('doc')} />}
      {s.mode == 'print' && <p className="sub center">Así sale en el folio. Elige mandarla a la impresora de tu equipo o guardarla como PDF.</p>}
      <Scaled><InvDoc i={i} /></Scaled>
    </>
  );
}

/* ===== Orden de trabajo ===== */
export function askSign(id: number, first = false) {
  const o = D.ot.find(x => x.id == id); if (!o) return;
  if (first && o.firma) return openOT(id);
  openModal(<SignPad title="Firma del cliente" sub={`${o.cli} · Orden ${o.num}. ${first ? 'Para terminar de registrar la orden, el cliente firma aquí. ' : ''}Firma con el dedo o con el ratón dentro del recuadro.`}
    onCancel={() => openOT(id)}
    onOk={d => { o.firma = d; o.ffirma = hoy(); commit(); openOT(id); toast('Firma del cliente guardada.'); }} />);
}
export function finishOT(o: OT) {
  if (o.term) return;
  const has = o.lin.filter(l => (l.d || '').trim() || +l.p);
  const mk = has.length > 0 && !o.pres;
  ask('¿Marcar la orden ' + o.num + ' como terminada?', () => {
    o.term = true; o.fterm = hoy(); let msg = 'Orden ' + o.num + ' terminada.';
    if (mk) {
      const pre: Inv = { id: Date.now() * 100 + 7, num: nextNum('presupuesto'), est: 'presupuesto', cli: o.cli, dni: o.dni, cdir: o.cdir, ctel: o.ctel, cmail: o.cmail, mat: o.mat, marca: o.marca, modelo: o.modelo, anio: o.anio, km: o.km, color: o.color, veh: o.veh, fecha: hoy(), venc: vencDef(hoy()), notas: 'Orden de trabajo ' + o.num + (o.notas ? '\n' + o.notas : ''), igic: o.igic, lin: has.map(l => ({ ...l })), emp: o.emp, entr: o.entr || '', valid: 12 };
      D.inv.push(pre); o.pres = pre.num; msg += ' Se ha creado el presupuesto ' + pre.num + '.';
    }
    commit(); openOT(o.id); toast(msg);
  }, 'Marcar terminada', false, mk ? 'Se generará su presupuesto con los trabajos de la orden.' : undefined);
}
function OTView({ id }: { id: number }) {
  useStore(); const o = D.ot.find(x => x.id == id); const s = useDocState();
  if (!o) return null;
  const pdf = async () => { s.setBusy(true); try { await saveFile(await makePdf(), fileName('Orden-de-trabajo', o.num)); toast('PDF guardado.'); } catch { toast('No se pudo generar el PDF.'); } s.setBusy(false); };
  const pres = o.pres ? D.inv.find(x => x.num == o.pres) : null;
  return (
    <>
      <DocBar>
        <button className="btn ghost sm" onClick={closeModal}><I n="x" s={16} /> Cerrar</button>
        <div className="docbar-st"><span className={'pill ' + (o.term ? 'pagada' : 'enviada')}>{o.term ? 'Terminada' : 'En curso'}</span><small>{o.firma ? 'Firmada por el cliente' : 'Sin firma del cliente'}</small></div>
        <div className="docbar-acts">
          {s.mode == 'print' ? <>
            <button className="btn ghost sm" onClick={() => s.setMode('doc')}>Volver</button>
            <button className="btn ghost sm" disabled={s.busy} onClick={pdf}><I n="down" s={16} /> {s.busy ? 'Generando…' : 'Guardar PDF'}</button>
            <button className="btn sm" onClick={printDoc}><I n="print" s={16} /> Mandar a la impresora</button>
          </> : s.mode == 'doc' ? <>
            <button className="btn ghost sm" onClick={() => editOT(o.id)}><I n="edit" s={16} /> Editar</button>
            <button className="btn ghost sm" onClick={() => askSign(o.id)}><I n="pen" s={16} /> {o.firma ? 'Volver a firmar' : 'Firma del cliente'}</button>
            {!o.term && <button className="btn ghost sm" onClick={() => finishOT(o)}><I n="check" s={16} /> Terminar</button>}
            {pres && <button className="btn ghost sm" onClick={() => openInv(pres.id)}>Ver {pres.num}</button>}
            <button className="btn ghost sm" onClick={() => s.setMode('send')}><I n="send" s={16} /> Enviar</button>
            <button className="btn sm" onClick={() => s.setMode('print')}><I n="print" s={16} /> Imprimir</button>
          </> : null}
        </div>
      </DocBar>
      {s.mode == 'send' && <SendPanel x={o} kind="ot" onBack={() => s.setMode('doc')} />}
      <Scaled><OTDoc o={o} /></Scaled>
    </>
  );
}
