/* Alerta de instalación PWA — MejoratuAI */
(function () {
  var standalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;
  if (standalone) return; // ya está instalada: no molestar

  var KEY = 'pwa-install-shown';
  var deferred = null;
  var ua = navigator.userAgent;
  var isIOS = /iphone|ipad|ipod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferred = e;
  });
  window.addEventListener('appinstalled', function () { close(); });

  var appName =
    (document.querySelector('meta[name="application-name"]') || {}).content ||
    document.title || 'esta app';
  var iconEl = document.querySelector('link[rel="apple-touch-icon"]');
  var icon = iconEl ? iconEl.href : '';

  var root;

  function css() {
    var s = document.createElement('style');
    s.textContent =
      '.pwa-ov{position:fixed;inset:0;background:rgba(0,0,0,.55);display:flex;align-items:flex-end;justify-content:center;z-index:2147483000;animation:pwaF .25s ease}' +
      '@media(min-width:640px){.pwa-ov{align-items:center}}' +
      '.pwa-card{background:var(--pwa-bg,#111);color:var(--pwa-fg,#fff);width:min(420px,100%);border-radius:20px 20px 0 0;padding:24px;font-family:inherit;box-shadow:0 -10px 40px rgba(0,0,0,.35);animation:pwaU .3s ease}' +
      '@media(min-width:640px){.pwa-card{border-radius:20px}}' +
      '.pwa-head{display:flex;gap:14px;align-items:center;margin-bottom:12px}' +
      '.pwa-head img{width:56px;height:56px;border-radius:14px}' +
      '.pwa-head h3{margin:0;font-size:18px}' +
      '.pwa-card p,.pwa-card li{font-size:15px;line-height:1.5;opacity:.9}' +
      '.pwa-card ol{padding-left:20px;margin:8px 0 0}' +
      '.pwa-btns{display:flex;gap:10px;margin-top:20px}' +
      '.pwa-btns button{flex:1;padding:13px;border-radius:12px;border:0;font-size:15px;font-weight:600;cursor:pointer;font-family:inherit}' +
      '.pwa-yes{background:var(--pwa-accent,#7c5cff);color:var(--pwa-accent-fg,#fff)}' +
      '.pwa-no{background:transparent;color:inherit;border:1px solid rgba(127,127,127,.4)!important}' +
      '@keyframes pwaF{from{opacity:0}}@keyframes pwaU{from{transform:translateY(40px);opacity:0}}';
    document.head.appendChild(s);
  }

  function close() {
    if (root) { root.remove(); root = null; }
  }

  function instructions() {
    if (isIOS) {
      return '<p>Para instalarla en tu iPhone/iPad:</p><ol>' +
        '<li>Pulsa el botón <b>Compartir</b> (cuadrado con flecha ↑) de Safari.</li>' +
        '<li>Elige <b>Añadir a pantalla de inicio</b>.</li>' +
        '<li>Pulsa <b>Añadir</b>.</li></ol>';
    }
    return '<p>Abre el menú del navegador (⋮ o ⋯) y elige <b>Instalar aplicación</b> o <b>Añadir a pantalla de inicio</b>.</p>';
  }

  function render(body, showInstall) {
    close();
    root = document.createElement('div');
    root.className = 'pwa-ov';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.innerHTML =
      '<div class="pwa-card">' +
      '<div class="pwa-head">' + (icon ? '<img src="' + icon + '" alt="">' : '') +
      '<h3>¿Instalar ' + appName + '?</h3></div>' + body +
      '<div class="pwa-btns">' +
      '<button class="pwa-no" type="button">' + (showInstall ? 'Ahora no' : 'Entendido') + '</button>' +
      (showInstall ? '<button class="pwa-yes" type="button">Instalar</button>' : '') +
      '</div></div>';
    document.body.appendChild(root);
    root.querySelector('.pwa-no').onclick = close;
    root.addEventListener('click', function (e) { if (e.target === root) close(); });
    var yes = root.querySelector('.pwa-yes');
    if (yes) yes.onclick = install;
  }

  function install() {
    if (!deferred) { render(instructions(), false); return; }
    deferred.prompt();
    deferred.userChoice.finally(function () { deferred = null; close(); });
  }

  function show() {
    if (sessionStorage.getItem(KEY)) return; // una vez por apertura, no en cada pantalla
    sessionStorage.setItem(KEY, '1');
    css();
    if (isIOS) render(instructions(), false);
    else render('<p>Tenla en tu pantalla de inicio y ábrela como una app, a pantalla completa y más rápido.</p>', true);
  }

  function start() { setTimeout(show, 1500); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.getRegistration().then(function (r) {
        if (!r) navigator.serviceWorker.register('./sw.js') // ruta relativa: vale en GitHub Pages (subcarpeta);
      });
    });
  }
})();
