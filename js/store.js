// Pohrana: lokalno u pregledniku + sinkronizacija s PRIVATNIM GitHub repozitorijem
// (isti model kao „Moje financije”: kod u javnom repozitoriju, podaci u privatnom).
// Datoteke ponuda (PDF, Word, Excel, slike) čuvaju se u pregledniku (IndexedDB) i u mapi ponude/ privatnog repozitorija.

const KEY = 'rekonstrukcija-v1';
const CFG = 'rekonstrukcija-github';
export const COLS = ['items', 'secs', 'phases', 'materials', 'offers', 'costs', 'contacts', 'docs'];

export const emptyData = () => ({
  app: 'rekonstrukcija', version: 1, updatedAt: null,
  settings: { title: '', reserve: 15, pdv: 25 },
  grps: {}, secs: [], items: [], phases: [], materials: [], offers: [], costs: [], contacts: [], docs: [],
  deleted: {},
});

export function loadLocal() {
  try { const d = JSON.parse(localStorage.getItem(KEY)); if (d && d.app === 'rekonstrukcija') return { ...emptyData(), ...d }; } catch (e) {}
  return emptyData();
}
export function saveLocal(data) {
  data.updatedAt = new Date().toISOString();
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { console.error(e); }
}

export function getGithubCfg() { try { return JSON.parse(localStorage.getItem(CFG)) || null; } catch (e) { return null; } }
export function setGithubCfg(cfg) { if (cfg) localStorage.setItem(CFG, JSON.stringify(cfg)); else localStorage.removeItem(CFG); }

// Spajanje dviju verzija (npr. laptop i mobitel): po svakom zapisu pobjeđuje novija izmjena (polje u),
// obrisani zapisi (deleted[id] = vrijeme) se ne vraćaju.
export function merge(a, b) {
  const out = { ...emptyData(), ...a };
  out.deleted = { ...(a.deleted || {}) };
  for (const [k, t] of Object.entries(b.deleted || {})) out.deleted[k] = Math.max(out.deleted[k] || 0, t);
  for (const c of COLS) {
    const m = new Map();
    for (const x of [...(a[c] || []), ...(b[c] || [])]) {
      const o = m.get(x.id);
      if (!o || (x.u || 0) > (o.u || 0)) m.set(x.id, x);
    }
    out[c] = [...m.values()].filter((x) => !(out.deleted[x.id] && out.deleted[x.id] >= (x.u || 0)));
  }
  // postavke: novije pobjeđuju; prazna polja dopunjuju se iz druge verzije (npr. novi uređaj bez podataka)
  const [hi, lo] = (a.settingsU || 0) >= (b.settingsU || 0) ? [a, b] : [b, a];
  const filled = (x) => x !== '' && x != null && !(Array.isArray(x) && !x.length);
  const st = { ...emptyData().settings, ...(lo.settings || {}) };
  for (const [k, v] of Object.entries(hi.settings || {})) if (filled(v) || (hi.settingsU || 0) > (lo.settingsU || 0)) st[k] = v;
  out.settings = st; out.settingsU = Math.max(a.settingsU || 0, b.settingsU || 0);
  out.grps = { ...(b.grps || {}), ...(a.grps || {}) };
  return out;
}

function toB64Bytes(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
const toB64 = (str) => toB64Bytes(new TextEncoder().encode(str));
function b64Bytes(b64) {
  const bin = atob(b64.replace(/\n/g, '')); const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

const ghHeaders = (cfg) => ({ Authorization: `Bearer ${cfg.token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' });
async function gh(cfg, path, opts = {}) {
  const res = await fetch(`https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${encodeURI(path)}`, { ...opts, headers: { ...ghHeaders(cfg), ...(opts.headers || {}) } });
  if (res.status === 404) return null;
  if (!res.ok) { const e = new Error(`GitHub ${res.status}: ${(await res.text()).slice(0, 200)}`); e.status = res.status; throw e; }
  return res.json();
}
async function blobB64(cfg, f) {
  if (f.content && f.encoding !== 'none') return f.content;
  const res = await fetch(`https://api.github.com/repos/${cfg.owner}/${cfg.repo}/git/blobs/${f.sha}`, { headers: ghHeaders(cfg) });
  if (!res.ok) throw new Error(`GitHub ${res.status}`);
  return (await res.json()).content;
}

export async function pullGithub(cfg) {
  const f = await gh(cfg, cfg.path || 'rekonstrukcija.json');
  if (!f) return { data: null, sha: null };
  return { data: JSON.parse(new TextDecoder().decode(b64Bytes(await blobB64(cfg, f)))), sha: f.sha };
}
// Popis dokumenata (dokumenti/index.json) – rezervna kopija, da se veze ne izgube ako stariji uređaj prepiše podatke.
export async function pullDocIndex(cfg) {
  const f = await gh(cfg, 'dokumenti/index.json').catch(() => null);
  if (!f) return [];
  try { return JSON.parse(new TextDecoder().decode(b64Bytes(await blobB64(cfg, f)))); } catch (e) { return []; }
}
export async function pushDocIndex(cfg, docs) {
  const old = await gh(cfg, 'dokumenti/index.json').catch(() => null);
  const body = { message: 'Popis dokumenata', content: toB64(JSON.stringify(docs, null, 1)) };
  if (old?.sha) body.sha = old.sha;
  await gh(cfg, 'dokumenti/index.json', { method: 'PUT', body: JSON.stringify(body) });
}
export async function pushGithub(cfg, data, sha) {
  const body = { message: `Ažuriranje podataka ${new Date().toISOString().slice(0, 16)}`, content: toB64(JSON.stringify(data, null, 1)) };
  if (sha) body.sha = sha;
  const r = await gh(cfg, cfg.path || 'rekonstrukcija.json', { method: 'PUT', body: JSON.stringify(body) });
  return r.content.sha;
}

// ---- datoteke ponuda ----
let dbp;
function idb() {
  if (!dbp) dbp = new Promise((ok, no) => {
    const r = indexedDB.open('rekonstrukcija-datoteke', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('f');
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
  return dbp;
}
export async function fileLocalPut(id, blob) {
  const db = await idb();
  return new Promise((ok, no) => { const t = db.transaction('f', 'readwrite'); t.objectStore('f').put(blob, id); t.oncomplete = ok; t.onerror = () => no(t.error); });
}
export async function fileLocalGet(id) {
  const db = await idb();
  return new Promise((ok) => { const r = db.transaction('f').objectStore('f').get(id); r.onsuccess = () => ok(r.result || null); r.onerror = () => ok(null); });
}
export async function fileUpload(cfg, path, blob) {
  const b64 = toB64Bytes(new Uint8Array(await blob.arrayBuffer()));
  const old = await gh(cfg, path).catch(() => null);
  const body = { message: `Ponuda: ${path.split('/').pop()}`, content: b64 };
  if (old?.sha) body.sha = old.sha;
  await gh(cfg, path, { method: 'PUT', body: JSON.stringify(body) });
}
export async function fileDownload(cfg, path, type) {
  const f = await gh(cfg, path);
  if (!f) return null;
  return new Blob([b64Bytes(await blobB64(cfg, f))], { type: type || 'application/octet-stream' });
}
