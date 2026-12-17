import React, { useEffect, useState } from 'react';
import { CLOUD, D, loadData, restoreSession, useStore, me, role, setSession, getSaveState } from './store';
import { ModalHost, ToastHost, I, ask } from './ui';
import { Facturas, Clientes, Admin, Login } from './pages';
import { newInvoice, newOT } from './views';
import logoInk from './assets/logo-ink.png';
import { useVault, vaultBoot, lock, storeLabel, retrySave } from './vault';
import { VaultSetup, VaultUnlock } from './vaultui';

type Page = 'f' | 'c' | 'a';

/* Entrada: el logo se "escribe" de izquierda a derecha, como una firma. Se puede saltar tocando. */
function Splash({ done }: { done: () => void }) {
  useEffect(() => { const t = setTimeout(done, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1900); return () => clearTimeout(t); }, []);
  return <div className="splash" onClick={done}><img src={logoInk} alt="J.J Díaz" /><span className="splash-line" /></div>;
}

export default function App() {
  useStore();
  const [ready, setReady] = useState(false), [splash, setSplash] = useState(true), [page, setPage] = useState<Page>('f');
  const vs = useVault();
  useEffect(() => { (CLOUD ? loadData() : vaultBoot()).then(() => { if (CLOUD) restoreSession(); setReady(true); }); }, []);
  useEffect(() => { const h = (e: BeforeUnloadEvent) => { if (getSaveState() == 'busy') { e.preventDefault(); e.returnValue = ''; } }; addEventListener('beforeunload', h); return () => removeEventListener('beforeunload', h); }, []);
  if (splash) return <Splash done={() => setSplash(false)} />;
  if (!ready) return null;
  if (!CLOUD && vs == 'none') return <><VaultSetup /><ToastHost /></>;
  if (!CLOUD && vs != 'open') return <><VaultUnlock /><ToastHost /></>;
  const setup = !CLOUD && !D.usr.some(u => u.pass && u.email);
  if (!me) return <div className="login-wrap"><Login setup={setup} /><ToastHost /></div>;

  const r = role(), taller = r == 'Taller', admin = r == 'Administrador';
  const tabs: [Page, string, string][] = taller ? [['f', 'Órdenes y presupuestos', 'wrench']] : [['f', 'Facturas', 'doc'], ['c', 'Clientes', 'user']];
  if (admin) tabs.push(['a', 'Administración', 'cog']);
  const cur: Page = tabs.some(t => t[0] == page) ? page : 'f';
  const ss = getSaveState();
  return (
    <div className="app">
      <header className="top">
        <div className="brand"><img src={logoInk} alt="J.J Díaz" /><span className="brand-t">Facturación</span></div>
        <nav className="nav" aria-label="Secciones">{tabs.map(([k, t, ic]) => <button key={k} className={cur == k ? 'on' : ''} aria-current={cur == k ? 'page' : undefined} onClick={() => setPage(k)}><I n={ic} s={17} /><span>{t}</span></button>)}</nav>
        <div className="top-r">
          <button className={'save ' + ss} title={{ ok: CLOUD ? 'Todo guardado en la nube' : 'Todo guardado, cifrado, en: ' + storeLabel(), busy: 'Guardando…', err: 'No se ha podido guardar. Pulsa para reintentar.' }[ss]} onClick={() => { if (ss == 'err' && !CLOUD) retrySave().catch(() => {}); }}><i />{{ ok: 'Guardado', busy: 'Guardando…', err: 'Error al guardar · reintentar' }[ss]}</button>
          {!taller && <button className="btn" onClick={() => newInvoice()}><I n="plus" s={16} /><span>Nueva factura</span></button>}
          <button className={'btn ' + (taller ? '' : 'ghost')} onClick={newOT}><I n="wrench" s={16} /><span>Orden de trabajo</span></button>
          <button className="me" title={'Salir (' + me.nombre + ')'} onClick={() => ask(CLOUD ? '¿Cerrar la sesión de ' + me!.nombre + '?' : '¿Salir y cerrar los datos?', () => { setSession(null); if (!CLOUD) lock(); }, 'Salir', false, CLOUD ? undefined : 'Se guarda todo y, al volver, se pedirá la contraseña maestra y el usuario.')}><span>{me.nombre.slice(0, 1).toUpperCase()}</span><I n="out" s={16} /></button>
        </div>
      </header>
      <main className="main">{cur == 'f' ? <Facturas /> : cur == 'c' ? <Clientes /> : <Admin />}</main>
      <ModalHost /><ToastHost />
    </div>
  );
}
