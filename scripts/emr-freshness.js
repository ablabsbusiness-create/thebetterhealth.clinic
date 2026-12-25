// Embedded in each clinic page at build time. Never cache the version response.
(() => {
  const current = document.currentScript.dataset.emrBuild;
  if (!current) return;
  let dirty = false;
  let checking = false;
  let latest = '';
  const cachePrefixes = ['better-kids-', 'better-lungs-', 'better-emr-'];

  // Cache Storage belongs to the whole origin. Only remove legacy clinic caches.
  if ('caches' in window) {
    caches.keys().then(names => Promise.all(names
      .filter(name => cachePrefixes.some(prefix => name.startsWith(prefix)))
      .map(name => caches.delete(name)))).catch(() => {});
  }

  const markDirty = event => {
    if (event.target.closest?.('input, textarea, select, [contenteditable], button, [role="button"]') &&
        !event.target.closest?.('#emr-update-notice')) dirty = true;
  };
  document.addEventListener('input', markDirty, true);
  document.addEventListener('change', markDirty, true);
  document.addEventListener('click', markDirty, true);

  function reloadLatest() {
    if (dirty && !window.confirm('Reload the latest EMR? Unsaved changes may be lost.')) return;
    const url = new URL(location.href);
    url.searchParams.set('__emr_build', latest || String(Date.now()));
    location.replace(url.href);
  }

  function showNotice() {
    const show = () => {
      if (document.getElementById('emr-update-notice')) return;
      const notice = document.createElement('div');
      notice.id = 'emr-update-notice';
      notice.setAttribute('role', 'alert');
      Object.assign(notice.style, {
        position: 'fixed', top: '12px', left: '50%', transform: 'translateX(-50%)',
        zIndex: '2147483647', background: '#173d32', color: '#fff', padding: '14px 18px',
        borderRadius: '10px', boxShadow: '0 4px 18px #0004', font: '600 14px system-ui',
        maxWidth: '90vw'
      });
      notice.append('A newer EMR version is available. ');
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Reload latest';
      button.style.cssText = 'margin-left:8px;padding:6px 10px;cursor:pointer';
      button.addEventListener('click', reloadLatest);
      notice.append(button);
      document.body.appendChild(notice);
    };
    if (document.body) show();
    else document.addEventListener('DOMContentLoaded', show, { once: true });
  }

  async function checkVersion() {
    if (checking || !navigator.onLine) return;
    checking = true;
    try {
      const response = await fetch('/emr/build-version.json?t=' + Date.now(), { cache: 'no-store' });
      if (!response.ok) return;
      const data = await response.json();
      latest = String(data.buildId || '');
      if (!latest || latest === current) return;
      const key = 'emr-refresh:' + current + ':' + latest;
      let alreadyTried = false;
      try { alreadyTried = sessionStorage.getItem(key) === '1'; } catch {}
      if (!dirty && !alreadyTried) {
        try { sessionStorage.setItem(key, '1'); } catch {}
        reloadLatest();
      } else {
        showNotice();
      }
    } catch {
      // Retry when the connection returns.
    } finally {
      checking = false;
    }
  }

  checkVersion();
  window.addEventListener('pageshow', checkVersion);
  window.addEventListener('online', checkVersion);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkVersion(); });
  window.setInterval(() => { if (!document.hidden) checkVersion(); }, 60000);
})();
