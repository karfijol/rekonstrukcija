// Verzija aplikacije. Kod svake nove verzije promijeniti OVDJE i u version.json (isti broj).
export const APP_VERSION = '1.2.4';
export const APP_DATE = '2026-12-17';

const fmtDate = (d) => { const [y, m, dd] = (d || '').split('-'); return y ? `${+dd}. ${+m}. ${y}.` : ''; };
export const versionLabel = () => `v${APP_VERSION} · ${fmtDate(APP_DATE)}`;

const cmp = (a, b) => {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d; }
  return 0;
};

// Pita GitHub Pages koja je verzija objavljena (uvijek s mreže, nikad iz spremljene kopije).
export async function fetchRemoteVersion() {
  const r = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

// Briše spremljene datoteke aplikacije i ponovno učitava stranicu s novom verzijom.
// Podaci (localStorage) i dijeljeni račun ostaju netaknuti.
export async function applyUpdate() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.update().catch(() => {});
  } catch (e) {}
  try {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('rekonstrukcija') && k !== 'rekonstrukcija-dijeljeno').map((k) => caches.delete(k)));
  } catch (e) {}
  const u = new URL(location.href); u.searchParams.delete('akcija'); u.searchParams.set('v', Date.now());
  location.replace(u.href);
}

const SKIP_KEY = 'rekonstrukcija-preskoci-verziju';

// Provjera pri pokretanju. manual=true: poziv iz Postavki (javi i kad nema ništa novo).
export async function checkForUpdate({ manual = false, toast, esc } = {}) {
  let remote;
  try { remote = await fetchRemoteVersion(); }
  catch (e) { if (manual) toast('Provjera nije uspjela – nema interneta ili version.json nije na GitHubu.'); return null; }
  const newer = remote?.version && cmp(remote.version, APP_VERSION) > 0;
  if (!newer) { if (manual) toast(`✓ Imate najnoviju verziju (v${APP_VERSION}).`); return remote; }
  if (!manual && sessionStorage.getItem(SKIP_KEY) === remote.version) return remote;
  showUpdateBanner(remote, esc);
  return remote;
}

function showUpdateBanner(remote, esc = (s) => s) {
  document.getElementById('updBanner')?.remove();
  const el = document.createElement('div');
  el.id = 'updBanner';
  el.className = 'upd-banner';
  el.setAttribute('role', 'dialog');
  el.innerHTML = `
    
    <div class="upd-txt">
      <b>Dostupna je nova verzija v${esc(remote.version)}</b>
      <span class="muted small">Trenutno učitana: v${APP_VERSION}${remote.date ? ` · objavljena ${fmtDate(remote.date)}` : ''}</span>
      ${remote.changes ? `<span class="small">${esc(remote.changes)}</span>` : ''}
      <span class="muted small">Vaši podaci ostaju sačuvani.</span>
    </div>
    <div class="upd-btns"><button class="btn sm" id="updYes">Učitaj novu verziju</button><button class="btn ghost sm" id="updNo">Kasnije</button></div>`;
  document.body.appendChild(el);
  el.querySelector('#updYes').onclick = () => { el.querySelector('#updYes').textContent = 'Učitavam…'; applyUpdate(); };
  el.querySelector('#updNo').onclick = () => { sessionStorage.setItem(SKIP_KEY, remote.version); el.remove(); };
}
