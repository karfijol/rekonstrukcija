// Projektna dokumentacija: popis, učitavanje i pregled na mjestu stavke.
// PDF se prikazuje na stranici gdje piše traženi tekst (označen žuto), Excel na retku stavke.
import { $, $$, esc, uid, toast, openDialog, safeName, fd, nrmS, searchTokens, matchTokens, markTokens, snippetTokens } from './util.js';
import { S, upsert, remove } from './state.js';
import { getGithubCfg, fileLocalPut, fileLocalGet, fileUpload, fileDownload, pushDocIndex } from './store.js';
import { getPdf, kind } from './import.js';
import { icon } from './icons.js';

const D = () => S.data;
export const ROLES = { troskovnik: 'Troškovnik', tender: 'Tenderski troškovnik', projekt: 'Projekt', statika: 'Statika', instalacije: 'Instalacije', racun: 'Račun', ostalo: 'Ostalo' };
export const docOf = (id) => (D().docs || []).find((d) => d.id === id);
export const refDoc = () => (D().docs || []).find((d) => d.role === 'troskovnik');

// ---------- datoteka ----------
export async function docBlob(doc) {
  let b = await fileLocalGet('doc-' + doc.id);
  if (!b && doc.path && getGithubCfg()) {
    b = await fileDownload(getGithubCfg(), doc.path, doc.type || (doc.name.endsWith('.pdf') ? 'application/pdf' : ''));
    if (b) await fileLocalPut('doc-' + doc.id, b).catch(() => {});
  }
  return b;
}
export async function addDoc(file, role = 'ostalo') {
  const doc = { id: uid('d'), name: file.name, type: file.type || '', size: file.size, role, path: '', date: new Date().toISOString().slice(0, 10) };
  await fileLocalPut('doc-' + doc.id, file);
  const cfg = getGithubCfg();
  if (cfg) {
    doc.path = `dokumenti/${safeName(file.name)}`;
    try { await fileUpload(cfg, doc.path, file); } catch (e) { doc.path = ''; toast('Dokument nije poslan na GitHub: ' + esc(e.message), 5000); }
  }
  upsert('docs', doc);
  if (cfg && doc.path) pushDocIndex(cfg, D().docs).catch(() => {});
  return doc;
}

// ---------- gumbi za stavke ----------
// links: [{doc, find, page, row, label}]
export function linkButtons(links) {
  return links.filter((l) => docOf(l.doc)).map((l, i) => {
    const d = docOf(l.doc);
    const where = l.row ? `red ${l.row}` : l.page ? `str. ${l.page}` : '';
    return `<button type="button" class="btn sm ghost" data-doclink='${esc(JSON.stringify(l))}'>${icon('file')} ${esc(l.label || shortName(d))}${where ? ` · ${where}` : ''}</button>`;
  }).join('');
}
export function bindLinkButtons(root) {
  $$('[data-doclink]', root).forEach((b) => b.onclick = (e) => { e.preventDefault(); openDocAt(JSON.parse(b.dataset.doclink)); });
  bindSearchButtons(root);
}
const shortName = (d) => d.name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').slice(0, 42);

// ---------- preglednik ----------
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/\s+/g, ' ');

let V = null; // stanje preglednika
// Izvor dokumenta: projektni dokument (link.doc) ili datoteka ponude (link.offer + link.file).
export async function resolveLink(link) {
  if (link.doc) { const d = docOf(link.doc); if (!d) return null; return { name: d.name, type: d.type, key: 'doc:' + d.id, blob: () => docBlob(d) }; }
  const o = D().offers.find((x) => x.id === link.offer); const f = o?.files?.find((x) => x.id === link.file);
  if (!f) return null;
  return { name: f.name, type: f.type, key: 'f:' + f.id, blob: async () => {
    let b = await fileLocalGet(f.id);
    if (!b && f.path && getGithubCfg()) { b = await fileDownload(getGithubCfg(), f.path, f.type); if (b) await fileLocalPut(f.id, b).catch(() => {}); }
    return b;
  } };
}
export async function openDocAt(link) {
  const src = await resolveLink(link); if (!src) return toast('Dokument nije pronađen.');
  let dlg = $('#docv');
  if (!dlg) { dlg = document.createElement('dialog'); dlg.id = 'docv'; dlg.className = 'docv'; document.body.appendChild(dlg); }
  dlg.innerHTML = `<div class="dv-h"><div><b>${esc(src.name)}</b><div class="src" id="dvInfo">Učitavam…</div></div>
    <div class="acts"><span id="dvNav"></span><button class="btn sm ghost" id="dvFull">${icon('ext')} Otvori cijeli</button><button class="btn sm" id="dvClose">${icon('x')} Zatvori</button></div></div><div class="dv-b" id="dvBody"></div>`;
  dlg.showModal();
  $('#dvClose', dlg).onclick = () => dlg.close();
  const blob = await src.blob().catch(() => null);
  if (!blob) { $('#dvInfo', dlg).textContent = 'Dokument nije dostupan na ovom uređaju. Povežite GitHub u Postavkama ili ga učitajte u Dokumentima.'; return; }
  const file = new File([blob], src.name, { type: blob.type || src.type });
  const k = kind(file);
  V = { page: link.page || 1 };
  $('#dvFull', dlg).onclick = () => { const u = URL.createObjectURL(file); const a = document.createElement('a'); a.href = u + (k === 'pdf' && V?.page ? '#page=' + V.page : ''); a.target = '_blank'; if (k !== 'pdf' && k !== 'image') a.download = src.name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 120000); };
  try {
    if (k === 'pdf') await showPdf(dlg, file, link);
    else if (k === 'xlsx') showXlsx(dlg, await file.arrayBuffer(), link);
    else if (k === 'docx') await showDocx(dlg, file, link);
    else if (k === 'image') { $('#dvBody', dlg).innerHTML = `<img src="${URL.createObjectURL(file)}" style="max-width:100%">`; $('#dvInfo', dlg).textContent = ''; }
    else { $('#dvInfo', dlg).textContent = 'Ovu vrstu dokumenta preglednik ne prikazuje – kliknite „Otvori cijeli”.'; }
  } catch (e) { $('#dvInfo', dlg).textContent = 'Prikaz nije uspio: ' + e.message; }
}

async function showDocx(dlg, file, link) {
  const r = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() });
  const body = $('#dvBody', dlg);
  const dom = new DOMParser().parseFromString(r.value, 'text/html');
  dom.querySelectorAll('script,style,iframe,object,embed').forEach((x) => x.remove());
  dom.querySelectorAll('*').forEach((el) => [...el.attributes].forEach((a) => { if (/^on/i.test(a.name) || (a.name === 'href' && !/^https?:/i.test(a.value))) el.removeAttribute(a.name); }));
  body.innerHTML = `<div class="dv-doc">${dom.body.innerHTML}</div>`;
  $('#dvNav', dlg).innerHTML = '';
  const fk = searchTokens(link.term || link.find); const q = fk.length > 0; let first = null, n = 0;
  if (q) $$('.dv-doc tr, .dv-doc p, .dv-doc li', body).forEach((el) => { if (el.closest('.hit') || el.querySelector('tr')) return; if (matchTokens(el.textContent, fk)) { el.classList.add('hit'); n++; first = first || el; } });
  if (link.term) $$('.hit', body).forEach((el) => {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); const nodes = []; while (w.nextNode()) nodes.push(w.currentNode);
    const tk = searchTokens(link.term);
    nodes.forEach((tn) => { const h = markTokens(tn.data, tk); if (h.includes('<mark>')) { const span = document.createElement('span'); span.innerHTML = h; tn.replaceWith(span); } });
  });
  $('#dvInfo', dlg).textContent = q ? (n ? `„${link.term || link.find}” pronađeno` : `„${link.find}” nije pronađeno`) : '';
  if (first) setTimeout(() => first.scrollIntoView({ block: 'center' }), 50);
  const hitEls = $$('.dv-doc .hit', body);
  if (hitEls.length > 1) hitNav(dlg, hitEls.length, (i) => { hitEls.forEach((x) => x.classList.remove('cur')); hitEls[i].classList.add('cur'); hitEls[i].scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 'Mjesto');
}

// ---------- pretraga svih dokumenata ----------
const TX = new Map(); // tekst po izvoru: [{loc:{page|row}, text}]
async function textsOf(link) {
  const src = await resolveLink(link); if (!src) return [];
  if (TX.has(src.key)) return TX.get(src.key);
  const blob = await src.blob().catch(() => null); if (!blob) return [];
  const file = new File([blob], src.name, { type: blob.type || src.type }); const k = kind(file); let out = [];
  try {
    if (k === 'pdf') { const lib = await getPdf(); const pdf = await lib.getDocument({ data: await file.arrayBuffer() }).promise; for (let p = 1; p <= pdf.numPages; p++) { const tc = await (await pdf.getPage(p)).getTextContent(); out.push({ loc: { page: p }, text: tc.items.map((i) => i.str).join(' ') }); } }
    else if (k === 'xlsx') { const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' }); const n = wb.SheetNames[wb.SheetNames.length > 1 ? 1 : 0]; let best = null; for (const nm of wb.SheetNames) { const rows = XLSX.utils.sheet_to_json(wb.Sheets[nm], { header: 1, raw: false, defval: '' }); if (!best || rows.length > best.length) best = rows; } out = best.map((r, i) => ({ loc: { row: i + 1 }, text: r.join(' ') })); }
    else if (k === 'docx') { const r = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() }); out = r.value.split(/\n+/).filter((t) => t.trim()).map((t) => ({ loc: { find: t.trim().slice(0, 50) }, text: t })); }
  } catch (e) {}
  TX.set(src.key, out); return out;
}
export function allSources() {
  const docs = (D().docs || []).map((d) => ({ link: { doc: d.id }, name: d.name }));
  const files = D().offers.flatMap((o) => (o.files || []).map((f) => ({ link: { offer: o.id, file: f.id }, name: `${f.name} (ponuda: ${o.supplier || '—'})` })));
  return [...docs, ...files];
}
export async function searchDocs(term, onHit, onProgress) {
  const toks = searchTokens(term); if (toks.join('').length < 2) return 0; let n = 0;
  const all = allSources();
  for (const [si, s] of all.entries()) {
    onProgress?.(si + 1, all.length, s.name);
    for (const t of await textsOf(s.link)) {
      if (!matchTokens(t.text, toks)) continue;
      onHit({ ...s, link: { ...s.link, ...t.loc, find: t.loc.find ? t.loc.find : term, term }, loc: t.loc, snipHtml: snippetTokens(t.text, toks) }); n++;
    }
  }
  return n;
}
export async function warmDocs() { for (const s of allSources()) await textsOf(s.link).catch(() => {}); }
export const searchButton = (term) => `<button type="button" class="btn sm ghost" data-dsearch="${esc(term)}">${icon('search')} Traži u dokumentima</button>`;
export function bindSearchButtons(root) { $$('[data-dsearch]', root).forEach((b) => b.onclick = (e) => { e.preventDefault(); searchDialog(b.dataset.dsearch); }); }
export function searchDialog(term = '') {
  let dlg = $('#dsrch'); if (!dlg) { dlg = document.createElement('dialog'); dlg.id = 'dsrch'; document.body.appendChild(dlg); }
  dlg.className = 'wide';
  dlg.innerHTML = `<div class="dlg-f"><h2>Traži u dokumentima</h2><div class="filters"><input id="dsQ" value="${esc(term)}" placeholder="npr. HEA 240, parket, Ø10"><button class="btn" id="dsGo" style="flex:none">Traži</button><button class="btn ghost" id="dsX" style="flex:none">Zatvori</button></div><div id="dsRes" class="small"></div></div>`;
  dlg.showModal();
  const go = async () => {
    const res = $('#dsRes', dlg); res.innerHTML = '<p class="muted">Tražim kroz sve dokumente i ponude…</p>'; const hits = [];
    const n = await searchDocs($('#dsQ', dlg).value, (h) => hits.push(h));
    const first = {}, cnt = {}; hits.forEach((h, i) => { if (!(h.name in first)) first[h.name] = i; cnt[h.name] = (cnt[h.name] || 0) + 1; });
    res.innerHTML = n ? Object.entries(first).map(([name, i]) => `<div class="rec" style="cursor:pointer" data-hit="${i}"><b>${esc(name)}</b><span class="src">${cnt[name] === 1 ? '1 mjesto' : cnt[name] + ' mjesta'}</span><span>${hits[i].snipHtml}</span></div>`).join('') : '<p class="muted">Nema pogodaka.</p>';
    $$('[data-hit]', res).forEach((el) => el.onclick = () => openDocAt(hits[+el.dataset.hit].link));
  };
  $('#dsGo', dlg).onclick = go; $('#dsQ', dlg).onkeydown = (e) => { if (e.key === 'Enter') go(); };
  $('#dsX', dlg).onclick = () => dlg.close();
  if (term) go();
}

// gumbi za skakanje između pogodaka (zajednički za PDF, Excel i Word)
function hitNav(dlg, count, go, label) {
  if (count < 1) return;
  const box = document.createElement('span'); box.className = 'dv-hits';
  box.innerHTML = `<button class="btn sm ghost icon-only" data-h="-1" aria-label="Prethodni pogodak">${icon('left')}</button><span class="small" data-hc></span><button class="btn sm ghost icon-only" data-h="1" aria-label="Sljedeći pogodak">${icon('right')}</button>`;
  $('#dvNav', dlg).prepend(box);
  let cur = 0;
  const set = (i) => { cur = (i + count) % count; box.querySelector('[data-hc]').textContent = `${label} ${cur + 1}/${count}`; go(cur); };
  box.querySelectorAll('[data-h]').forEach((b) => b.onclick = () => set(cur + +b.dataset.h));
  return set;
}
async function showPdf(dlg, file, link) {
  const lib = await getPdf();
  const pdf = await lib.getDocument({ data: await file.arrayBuffer(), useSystemFonts: true }).promise;
  const toks = searchTokens(link.term || link.find); const want = toks.length > 0;
  // stranice na kojima pišu sve tražene riječi
  let hits = [];
  if (want) for (let p = 1; p <= pdf.numPages; p++) { const tc = await (await pdf.getPage(p)).getTextContent(); if (matchTokens(tc.items.map((i) => i.str).join(' '), toks)) hits.push(p); }
  let page = link.page && (!hits.length || hits.includes(link.page)) ? link.page : hits[0] || link.page || 1;
  let zoom = 1;
  V.page = page;
  const info = () => { $('#dvInfo', dlg).textContent = `Stranica ${page} od ${pdf.numPages}` + (want ? (hits.length ? ` · „${link.term || link.find}” na ${hits.length === 1 ? 'str. ' + hits[0] : hits.length + ' stranica: ' + hits.join(', ')}` : ` · „${link.term || link.find}” nije pronađeno`) : ''); };
  $('#dvNav', dlg).innerHTML = `<span class="dv-pg"><button class="btn sm ghost icon-only" id="dvPrev" aria-label="Prethodna stranica" title="Prethodna stranica">${icon('left')}</button><span class="small">str.</span><button class="btn sm ghost icon-only" id="dvNext" aria-label="Sljedeća stranica" title="Sljedeća stranica">${icon('right')}</button></span><button class="btn sm ghost icon-only" id="dvZo" aria-label="Umanji">${icon('zout')}</button><button class="btn sm ghost icon-only" id="dvZi" aria-label="Povećaj">${icon('zin')}</button>`;
  const render = async () => {
    V.page = page; info();
    const pg = await pdf.getPage(page);
    const body = $('#dvBody', dlg); const w = Math.max(320, body.clientWidth - 8) * zoom;
    const base = pg.getViewport({ scale: 1 }); const scale = w / base.width; const vp = pg.getViewport({ scale });
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const c = document.createElement('canvas'); c.width = Math.floor(vp.width * dpr); c.height = Math.floor(vp.height * dpr); c.style.width = vp.width + 'px'; c.style.height = vp.height + 'px';
    const ctx = c.getContext('2d'); ctx.scale(dpr, dpr);
    await pg.render({ canvasContext: ctx, viewport: vp }).promise;
    const wrap = document.createElement('div'); wrap.className = 'dv-page'; wrap.style.width = vp.width + 'px'; wrap.style.height = vp.height + 'px'; wrap.appendChild(c);
    let first = null;
    if (want) {
      const tc = await pg.getTextContent();
      // spoji tekst stranice i označi dijelove koji pripadaju traženom izrazu
      let s = '', map = [];
      tc.items.forEach((it, i) => { const t = nrmS(it.str).replace(/ /g, ''); for (const ch of t) { s += ch; map.push(i); } });
      const mark = new Set();
      for (const q of toks) { let from = 0, at; while ((at = s.indexOf(q, from)) > -1) { for (let j = at; j < at + q.length; j++) mark.add(map[j]); from = at + q.length; } }
      for (const i of mark) {
        const it = tc.items[i]; const tr = lib.Util.transform(vp.transform, it.transform);
        const h = Math.hypot(tr[2], tr[3]); const x = tr[4], y = tr[5] - h; const wd = it.width * scale;
        const m = document.createElement('i'); m.className = 'dv-hl'; Object.assign(m.style, { left: x - 2 + 'px', top: y - 2 + 'px', width: wd + 4 + 'px', height: h + 4 + 'px' });
        wrap.appendChild(m); if (!first || y < first) first = y;
      }
    }
    body.innerHTML = ''; body.appendChild(wrap);
    body.scrollTop = first != null ? Math.max(0, first - 120) : 0;
  };
  $('#dvPrev', dlg).onclick = () => { if (page > 1) { page--; render(); } };
  $('#dvNext', dlg).onclick = () => { if (page < pdf.numPages) { page++; render(); } };
  $('#dvZi', dlg).onclick = () => { zoom = Math.min(4, zoom * 1.4); render(); };
  $('#dvZo', dlg).onclick = () => { zoom = Math.max(0.5, zoom / 1.4); render(); };
  if (hits.length > 1) { const set = hitNav(dlg, hits.length, (i) => { page = hits[i]; render(); }, 'Mjesto'); const k = hits.indexOf(page); if (set) { $('[data-hc]', dlg).textContent = `Mjesto ${(k > -1 ? k : 0) + 1}/${hits.length}`; const nav = $('.dv-hits', dlg); nav.querySelectorAll('[data-h]').forEach((b) => b.onclick = () => { const j = Math.max(0, hits.indexOf(page)); set(j + +b.dataset.h); }); } }
  await render();
}

// označi pojam unutar teksta (vraća HTML)
function markHtml(text, term) {
  const s = String(text ?? ''); if (!term) return esc(s);
  const nm = (x) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
  const ns = s.normalize('NFC').split('').map((ch) => nm(ch).charAt(0) || ch).join(''), nt = nm(String(term).trim()); if (!nt) return esc(s);
  let out = '', from = 0, i;
  while ((i = ns.indexOf(nt, from)) > -1) { out += esc(s.slice(from, i)) + '<mark>' + esc(s.slice(i, i + nt.length)) + '</mark>'; from = i + nt.length; }
  return out + esc(s.slice(from));
}
function showXlsx(dlg, buf, link) {
  const wb = XLSX.read(buf, { type: 'array' });
  let best = null;
  for (const n of wb.SheetNames) { const rows = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: false, defval: '', blankrows: true }); if (!best || rows.length > best.rows.length) best = { n, rows }; }
  const rows = best.rows; const cols = Math.min(8, Math.max(...rows.slice(0, 300).map((r) => r.length), 1));
  let target = link.row || 0;
  if (!target && link.find) { const tk = searchTokens(link.find); const i = rows.findIndex((r) => matchTokens(r.join(' '), tk)); if (i > -1) target = i + 1; }
  const mk = searchTokens(link.term || (link.row ? '' : link.find));
  const hitRows = mk.length ? rows.map((r, i) => (matchTokens(r.join(' '), mk) ? i + 1 : 0)).filter(Boolean) : [];
  if (!target && hitRows.length) target = hitRows[0];
  $('#dvInfo', dlg).textContent = `${best.n}${hitRows.length > 1 ? ` · „${link.term}” u ${hitRows.length} redaka` : target ? ` · red ${target}` : ''}`;
  $('#dvNav', dlg).innerHTML = '';
  const from = 0, to = rows.length;
  $('#dvBody', dlg).innerHTML = `<table class="dv-x"><tbody>${rows.slice(from, to).map((r, i) => { const n = from + i + 1; return `<tr id="dvr${n}" class="${n === target || hitRows.includes(n) ? 'hit' : ''}"><th>${n}</th>${Array.from({ length: cols }, (_, c) => `<td>${markTokens(r[c] ?? '', mk)}</td>`).join('')}</tr>`; }).join('')}</tbody></table>`;
  if (target) {
    // red s cijenom je često ispod dugog opisa: označi i opis iznad (do prethodnog retka s jedinicom mjere)
    for (let n = target - 1; n > 0 && n > target - 12; n--) { const r = rows[n - 1] || []; if (String(r[2] || '').trim() || /UKUPNO/i.test(String(r[1] || ''))) break; $('#dvr' + n, dlg)?.classList.add('ctx'); if (String(r[0] || '').trim()) break; }
    setTimeout(() => $('#dvr' + target, dlg)?.scrollIntoView({ block: 'center' }), 50);
  }
  if (hitRows.length > 1) { const set = hitNav(dlg, hitRows.length, (i) => { $$('.dv-x tr.cur', dlg).forEach((x) => x.classList.remove('cur')); const tr = $('#dvr' + hitRows[i], dlg); tr?.classList.add('cur'); tr?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 'Mjesto'); setTimeout(() => set?.(Math.max(0, hitRows.indexOf(target))), 60); }
}

// ---------- povezivanje dokumenta sa stavkom ----------
export function linkEditorHtml(links) {
  const docs = D().docs || [];
  return `<details class="full"><summary class="small">Poveži s dokumentom</summary><div class="form" style="margin-top:8px">
    <label class="full">Dokument<select name="lnDoc"><option value="">—</option>${docs.map((d) => `<option value="${d.id}">${esc(d.name)}</option>`).join('')}</select></label>
    <label>Tekst koji se traži (npr. HEA 240)<input name="lnFind"></label><label>Stranica (PDF) ili red (Excel)<input name="lnPos" inputmode="numeric"></label>
    ${links.length ? `<label class="full">Postojeće veze<select name="lnDel"><option value="">zadrži sve</option>${links.map((l, i) => `<option value="${i}">ukloni: ${esc(docOf(l.doc)?.name || '?')} ${esc(l.find || '')}</option>`).join('')}</select></label>` : ''}
  </div></details>`;
}
export function applyLinkEditor(fdata, links) {
  let out = [...links];
  const del = fdata.get('lnDel'); if (del !== null && del !== '') out.splice(+del, 1);
  const doc = fdata.get('lnDoc');
  if (doc) { const d = docOf(doc); const pos = parseInt(fdata.get('lnPos'), 10) || 0; const xl = /\.(xlsx|xls)$/i.test(d?.name || ''); out.push({ doc, find: fdata.get('lnFind') || '', ...(pos ? (xl ? { row: pos } : { page: pos }) : {}) }); }
  return out;
}

// ---------- pogled Dokumenti ----------
export function renderDokumenti(el) {
  const docs = [...(D().docs || [])].sort((a, b) => Object.keys(ROLES).indexOf(a.role) - Object.keys(ROLES).indexOf(b.role) || a.name.localeCompare(b.name, 'hr'));
  el.innerHTML = `<div class="head"><div><h1>Dokumenti</h1><p>Projekt, statika, troškovnik i računi. Iz stavke troškovnika ili materijala otvaraju se na mjestu gdje stavka piše.</p></div>
   <div class="acts"><button class="btn ghost" id="docS">${icon('search')} Traži u dokumentima</button><label class="btn" for="docIn">${icon('upload')} Dodaj dokumente</label><input type="file" id="docIn" multiple hidden></div></div>
  <div class="card">${docs.length ? `<table class="stack"><thead><tr><th>Dokument</th><th>Vrsta</th><th class="n">Veličina</th><th>Na GitHubu</th><th></th></tr></thead><tbody>
   ${docs.map((d) => `<tr><td><b>${esc(d.name)}</b></td><td><select data-role="${d.id}" style="min-height:36px;padding:4px 8px;width:auto">${Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${k === d.role ? 'selected' : ''}>${v}</option>`).join('')}</select></td><td class="n">${Math.round((d.size || 0) / 1024)} kB</td><td>${d.path ? `<span class="good">${icon('check')}</span>` : '<span class="warn small">samo na ovom uređaju</span>'}</td>
   <td class="nowrap"><button class="btn sm ghost" data-dopen="${d.id}">Otvori</button> <button class="btn sm danger" data-ddel="${d.id}" aria-label="Ukloni">${icon('x')}</button></td></tr>`).join('')}</tbody></table>` : '<div class="empty">Još nema dokumenata.</div>'}</div>
  ${D().offers.some((o) => (o.files || []).length) ? `<div class="card"><h2>Datoteke ponuda</h2><table class="stack"><thead><tr><th>Datoteka</th><th>Ponuda</th><th></th></tr></thead><tbody>${D().offers.flatMap((o) => (o.files || []).map((f) => `<tr><td>${esc(f.name)}</td><td>${esc(o.supplier || '—')}</td><td><button class="btn sm ghost" data-fopen='${esc(JSON.stringify({ offer: o.id, file: f.id }))}'>Otvori</button></td></tr>`)).join('')}</tbody></table></div>` : ''}
  <p class="muted small">Vrsta „Troškovnik” označava referentni troškovnik: iz svake stavke troškovnika otvara se na njezinom retku.</p>`;
  $('#docIn', el).onchange = async (e) => { for (const f of e.target.files) { const r = /troškovnik|troskovnik/i.test(f.name) ? (/tender/i.test(f.name) ? 'tender' : 'troskovnik') : /račun|racun/i.test(f.name) ? 'racun' : /proracun|statik/i.test(f.name) ? 'statika' : 'ostalo'; await addDoc(f, r); } toast('Dokumenti dodani.'); };
  $$('[data-dopen]', el).forEach((b) => b.onclick = () => openDocAt({ doc: b.dataset.dopen }));
  $('#docS', el).onclick = () => searchDialog('');
  $$('[data-fopen]', el).forEach((b) => b.onclick = () => openDocAt(JSON.parse(b.dataset.fopen)));
  $$('[data-role]', el).forEach((s) => s.onchange = () => { const d = docOf(s.dataset.role); if (s.value === 'troskovnik') (D().docs || []).filter((x) => x.role === 'troskovnik' && x.id !== d.id).forEach((x) => upsert('docs', { ...x, role: 'ostalo' })); upsert('docs', { ...d, role: s.value }); });
  $$('[data-ddel]', el).forEach((b) => b.onclick = () => openDialog(`<h2>Ukloniti dokument s popisa?</h2><p>${esc(docOf(b.dataset.ddel).name)}</p><p class="muted small">Datoteka na GitHubu ostaje.</p><div class="act"><button class="btn ghost" value="cancel">Odustani</button><button class="btn danger">Ukloni</button></div>`, () => remove('docs', b.dataset.ddel)));
}
