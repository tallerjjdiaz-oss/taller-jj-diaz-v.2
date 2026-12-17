import React, { useState } from 'react';
import { canFolder, pickFolder, pickBrowser, createVault, useExisting, unlock, forget, storeLabel, storeKind, MAIN } from './vault';
import { Field, I } from './ui';
import logoInk from './assets/logo-ink.png';

const installed = () => matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;

function Shell({ children, wide }: { children: React.ReactNode; wide?: boolean }) {
  return <div className="login-wrap"><div className={'login vault' + (wide ? ' wide' : '')}><img className="login-logo" src={logoInk} alt="J.J Díaz" />{children}</div></div>;
}

/* ===== Primera vez en este dispositivo: dónde están los datos ===== */
export function VaultSetup() {
  const [step, setStep] = useState<'pick' | 'pass' | 'exists'>('pick');
  const [label, setLabel] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const [p1, setP1] = useState(''), [p2, setP2] = useState('');
  const folderOk = canFolder();

  async function choose(mode: 'new' | 'open' | 'browser') {
    setErr('');
    const r = mode == 'browser' ? await pickBrowser() : await pickFolder();
    if (!r.ok) { if (r.msg) setErr(r.msg); return; }
    setLabel(r.label);
    if (mode == 'open' || (mode != 'new' && r.exists)) {
      if (!r.exists) return setErr(`En «${r.label}» no está el archivo ${MAIN}. Elige la carpeta donde lo guardaste.`);
      return useExisting();
    }
    setStep(r.exists ? 'exists' : 'pass');
  }
  async function create(e: React.FormEvent) {
    e.preventDefault(); setErr('');
    if (p1.length < 8) return setErr('La contraseña maestra debe tener al menos 8 caracteres.');
    if (p1 != p2) return setErr('Las dos contraseñas no coinciden.');
    setBusy(true);
    try { await createVault(p1); } catch (x: any) { setErr(x?.message || String(x)); setBusy(false); }
  }

  if (step == 'exists') return (
    <Shell>
      <h2 className="center">Esta carpeta ya tiene datos</h2>
      <p className="sub center">En «{label}» ya hay un archivo {MAIN}. Ábrelo con su contraseña maestra o elige otra carpeta para empezar de cero.</p>
      <button className="btn full" onClick={() => useExisting()}>Abrir estos datos</button>
      <button className="btn ghost full" onClick={() => setStep('pick')}>Elegir otra carpeta</button>
    </Shell>
  );
  if (step == 'pass') return (
    <Shell>
      <form onSubmit={create} className="vform">
        <h2 className="center">Contraseña maestra</h2>
        <p className="sub center">Cifra todos los datos guardados en «{label}». Se pedirá al abrir la app en cada dispositivo.</p>
        <Field label="Contraseña maestra (mínimo 8 caracteres)"><input type="password" value={p1} onChange={e => setP1(e.target.value)} autoComplete="new-password" autoFocus /></Field>
        <Field label="Repite la contraseña"><input type="password" value={p2} onChange={e => setP2(e.target.value)} autoComplete="new-password" /></Field>
        <p className="warnbox">Apúntala en un sitio seguro. <b>Si se olvida, los datos no se pueden recuperar</b>: ni nosotros podemos abrirlos.</p>
        {err && <p className="err" role="alert">{err}</p>}
        <button className="btn full" disabled={busy}>{busy ? 'Cifrando…' : 'Crear y continuar'}</button>
        <button type="button" className="btn ghost full" disabled={busy} onClick={() => setStep('pick')}>Volver</button>
      </form>
    </Shell>
  );
  return (
    <Shell wide>
      <h2 className="center">¿Dónde se guardan los datos?</h2>
      <p className="sub center">Todo queda en un archivo cifrado dentro de una carpeta tuya. Para ver los mismos datos en el ordenador y en el móvil, usa una carpeta de Google Drive.</p>
      {folderOk ? <div className="choices">
        <button className="choice" onClick={() => choose('new')}>
          <span className="ch-ic"><I n="plus" s={22} /></span>
          <span><b>Crear datos nuevos</b><small>Elige o crea una carpeta. Dentro se guardará {MAIN} y la carpeta de fotos.</small></span>
        </button>
        <button className="choice" onClick={() => choose('open')}>
          <span className="ch-ic"><I n="doc" s={22} /></span>
          <span><b>Abrir datos existentes</b><small>Elige la carpeta donde ya está {MAIN} (por ejemplo, la que creaste en el otro dispositivo).</small></span>
        </button>
      </div> : <p className="warnbox">Este navegador no permite guardar en carpetas{window.self !== window.top ? ' cuando la app va dentro de otra página' : ''}. Abre la app en <b>Chrome</b> o <b>Edge</b> (en Android, Chrome) para usar una carpeta.</p>}
      <button className="linkbtn" onClick={() => choose('browser')}>{folderOk ? 'Guardar solo en este navegador (sin carpeta, no se comparte)' : 'Usar la app guardando los datos cifrados en este navegador'}</button>
      {err && <p className="err" role="alert">{err}</p>}
      {!installed() && <p className="sub small center">Consejo: instala la app (menú del navegador → «Instalar aplicación») para abrirla como un programa.</p>}
    </Shell>
  );
}

/* ===== Desbloquear con la contraseña maestra ===== */
export function VaultUnlock() {
  const [p, setP] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  async function go(e: React.FormEvent) {
    e.preventDefault(); setErr(''); if (!p) return setErr('Escribe la contraseña maestra.');
    setBusy(true); const m = await unlock(p); setBusy(false);
    if (m) { setErr(m); setP(''); }
  }
  return (
    <Shell>
      <form onSubmit={go} className="vform">
        <p className="where"><I n={storeKind() == 'folder' ? 'doc' : 'user'} s={16} /> {storeLabel()}</p>
        <Field label="Contraseña maestra"><input type="password" value={p} onChange={e => setP(e.target.value)} autoComplete="current-password" autoFocus /></Field>
        {err && <p className="err" role="alert">{err}</p>}
        <button className="btn full" disabled={busy}>{busy ? 'Abriendo…' : 'Abrir'}</button>
        <button type="button" className="linkbtn" disabled={busy} onClick={() => forget()}>Usar otra carpeta</button>
      </form>
    </Shell>
  );
}
