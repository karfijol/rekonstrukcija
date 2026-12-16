// Stanje aplikacije: podaci, spremanje i sinkronizacija s GitHubom.
import { loadLocal, saveLocal, getGithubCfg, pullGithub, pushGithub, merge, emptyData, pullDocIndex } from './store.js';

export const S = { data: loadLocal(), sha: null, syncing: false, listeners: [] };
export const onChange = (fn) => S.listeners.push(fn);
const emit = () => S.listeners.forEach((f) => f());

let pushT;
export function save({ silent = false } = {}) {
  saveLocal(S.data);
  if (!silent) emit();
  clearTimeout(pushT);
  if (getGithubCfg()) pushT = setTimeout(() => syncPush(), 1500);
}
export function upsert(col, obj) {
  obj.u = Date.now();
  const a = S.data[col]; const i = a.findIndex((x) => x.id === obj.id);
  if (i > -1) a[i] = obj; else a.push(obj);
  save();
  return obj;
}
export function remove(col, id) {
  S.data[col] = S.data[col].filter((x) => x.id !== id);
  S.data.deleted[id] = Date.now();
  save();
}
export function setSettings(patch) {
  S.data.settings = { ...S.data.settings, ...patch }; S.data.settingsU = Date.now(); save();
}
export function replaceAll(d) { S.data = { ...emptyData(), ...d }; save(); }

export function syncState(text, cls = '') {
  const el = document.getElementById('syncState'); if (!el) return;
  el.textContent = text; el.className = 'sync ' + cls;
}

export async function syncPull() {
  const cfg = getGithubCfg(); if (!cfg) { syncState('Podaci: samo na ovom uređaju'); return; }
  syncState('Sinkroniziram…');
  try {
    const r = await pullGithub(cfg); S.sha = r.sha;
    const idx = await pullDocIndex(cfg).catch(() => []);
    if (idx.length) { const known = new Set((S.data.docs || []).map((d) => d.id)); if (idx.some((d) => !known.has(d.id) && !S.data.deleted?.[d.id])) { S.data = merge(S.data, { ...emptyData(), docs: idx }); saveLocal(S.data); } }
    if (r.data) {
      const before = JSON.stringify(S.data);
      S.data = merge(S.data, r.data);
      saveLocal(S.data); emit();
      if (JSON.stringify(merge(r.data, S.data)) !== JSON.stringify(r.data) || before !== JSON.stringify(S.data)) await syncPush();
    } else await syncPush();
    stamp();
  } catch (e) { syncState('⚠️ GitHub nedostupan – radim lokalno', 'err'); }
}
const stamp = () => syncState('Sinkronizirano ' + new Date().toLocaleTimeString('hr-HR', { hour: '2-digit', minute: '2-digit' }), 'on');

export async function syncPush(retry = true) {
  const cfg = getGithubCfg(); if (!cfg || S.syncing) return;
  S.syncing = true;
  try {
    if (!S.sha) { const r = await pullGithub(cfg); S.sha = r.sha; if (r.data) { S.data = merge(S.data, r.data); saveLocal(S.data); } }
    S.sha = await pushGithub(cfg, S.data, S.sha); stamp();
  } catch (e) {
    if (retry && (e.status === 409 || e.status === 422)) {
      // netko je u međuvremenu spremio s drugog uređaja: spoji i pošalji ponovno
      S.syncing = false;
      const r = await pullGithub(cfg); S.sha = r.sha; if (r.data) { S.data = merge(S.data, r.data); saveLocal(S.data); emit(); }
      return syncPush(false);
    }
    syncState('⚠️ Sinkronizacija nije uspjela', 'err'); console.error(e);
  } finally { S.syncing = false; }
}
