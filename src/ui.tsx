import React, { useEffect, useRef, useSyncExternalStore } from 'react';

/* ===== Ventana modal única (pila sencilla) ===== */
type M = { node: React.ReactNode; wide?: boolean; doc?: boolean; k: number } | null;
let modal: M = null, mver = 0, mk = 0;
const msubs = new Set<() => void>();
const memit = () => { mver++; msubs.forEach(f => f()); };
export const openModal = (node: React.ReactNode, opts: { wide?: boolean; doc?: boolean } = {}) => { modal = { node, ...opts, k: ++mk }; memit(); };
export const closeModal = () => { modal = null; memit(); };
export const modalOpen = () => !!modal;

export function ModalHost() {
  useSyncExternalStore(f => { msubs.add(f); return () => msubs.delete(f); }, () => mver);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key == 'Escape' && modal) closeModal(); };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  }, []);
  useEffect(() => { if (modal && box.current) { box.current.scrollTop = 0; const f = box.current.querySelector<HTMLElement>('input:not([readonly]),select,textarea,button'); f?.focus({ preventScroll: true }); } }, [modal?.k]);
  if (!modal) return null;
  return (
    <div className="ov" onMouseDown={e => { if (e.target === e.currentTarget) closeModal(); }}>
      <div key={modal.k} ref={box} className={'sheet' + (modal.wide ? ' wide' : '') + (modal.doc ? ' docsheet' : '')} role="dialog" aria-modal="true">
        {modal.node}
      </div>
    </div>
  );
}

/* ===== Avisos ===== */
let tmsg = '', tver = 0, tT: any;
const tsubs = new Set<() => void>();
export function toast(m: string) { tmsg = m; tver++; tsubs.forEach(f => f()); clearTimeout(tT); tT = setTimeout(() => { tmsg = ''; tver++; tsubs.forEach(f => f()); }, 4200); }
export function ToastHost() {
  useSyncExternalStore(f => { tsubs.add(f); return () => tsubs.delete(f); }, () => tver);
  return <div className={'toast' + (tmsg ? ' on' : '')} role="status">{tmsg}</div>;
}

/* ===== Confirmación ===== */
export function ask(title: string, onOk: () => void, label = 'Aceptar', danger = false, text?: string) {
  openModal(
    <div className="ask">
      <h2>{title}</h2>
      {text && <p className="sub">{text}</p>}
      <div className="acts">
        <button className="btn ghost" onClick={closeModal}>Cancelar</button>
        <button className={'btn' + (danger ? ' danger' : '')} onClick={() => { closeModal(); onOk(); }}>{label}</button>
      </div>
    </div>
  );
}

/* ===== Campos ===== */
export function Field({ label, children, span, hint }: { label: string; children: React.ReactNode; span?: boolean; hint?: string }) {
  return <label className={'fld' + (span ? ' span' : '')}><span className="fl">{label}</span>{children}{hint && <small className="hint">{hint}</small>}</label>;
}

/* ===== Iconos (trazo fino) ===== */
const P: Record<string, string> = {
  plus: 'M12 5v14M5 12h14', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
  print: 'M7 9V3h10v6M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2M7 14h10v7H7z',
  send: 'M21 3 3 10.5l7 3 3 7zM10 13.5 21 3', down: 'M12 4v11M7 11l5 5 5-5M5 20h14', x: 'M6 6l12 12M18 6 6 18',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4', trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', car: 'M5 16h14M3 16v-3l2-5h14l2 5v3M7 19a1.5 1.5 0 1 0 0-.01M17 19a1.5 1.5 0 1 0 0-.01',
  cam: 'M4 8h3l2-3h6l2 3h3v11H4zM12 11a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', check: 'M5 12l4 4 10-10', out: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
  doc: 'M7 3h7l5 5v13H7zM14 3v5h5', wrench: 'M14.7 6.3a4 4 0 0 0 5.2 5.2l-8.6 8.6a2.1 2.1 0 0 1-3-3l8.6-8.6a4 4 0 0 1-2.2-2.2zM14.7 6.3 17 4l3 3-2.3 2.3', cog: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1', user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', back: 'M15 5l-7 7 7 7', pen: 'M3 21c4-1 6-3 9-8l4-7 3 2-4 7c-3 5-6 7-12 6z',
};
export const I = ({ n, s = 18 }: { n: string; s?: number }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={P[n]} /></svg>
);
