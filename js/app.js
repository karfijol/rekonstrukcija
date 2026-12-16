// Rekonstrukcija kuće – glavna logika: navigacija, pregled, faze, troškovi, kontakti, postavke.
import { $, $$, esc, eur, eur2, qty, pct, fd, ds, pd, today, uid, DAY, toast, openDialog, download, parseNum, searchTokens, matchTokens, markTokens, snippetTokens } from './util.js';
import { S, onChange, save, upsert, remove, setSettings, replaceAll, syncPull, syncPush, syncState } from './state.js';
import { getGithubCfg, setGithubCfg, pullGithub, merge, emptyData } from './store.js';
import { getClaudeCfg, setClaudeCfg, testClaude } from './import.js';
import { makeCtx, overall, refTotal } from './compare.js';
import { renderTroskovnik, renderPonude, renderEditor, renderUsporedba, renderMaterijal, openEditor, askTypeFor, urg, orderDate, secLabel, editItem, editMaterial, itemTitle } from './offers.js';
import { APP_VERSION, versionLabel, checkForUpdate } from './version.js';
import { icon } from './icons.js';
import { composeMail, telHref } from './mail.js';
import { renderDokumenti, linkButtons, bindLinkButtons, addDoc, searchDialog, searchDocs, openDocAt, warmDocs } from './docs.js';

const D = () => S.data;
const VIEWS = { pregled: renderPregled, ponude: renderPonude, uredi: renderEditor, usporedba: renderUsporedba, troskovnik: renderTroskovnik, materijal: renderMaterijal, faze: renderFaze, troskovi: renderTroskovi, kontakti: renderKontakti, dokumenti: renderDokumenti, postavke: renderPostavke };
let view = 'pregled';

function route() {
  const h = location.hash.slice(1);
  view = VIEWS[h] ? h : 'pregled';
  if (!D().items.length && !['postavke'].includes(view)) view = 'dobrodoslica';
  $$('.view').forEach((v) => v.classList.toggle('on', v.id === 'v-' + (view === 'dobrodoslica' ? 'pregled' : view)));
  $$('#nav a').forEach((a) => a.classList.toggle('active', a.getAttribute('href') === '#' + (view === 'uredi' ? 'ponude' : view)));
  render();
  window.scrollTo(0, 0);
}
function render() {
  if (document.activeElement?.classList.contains('price-in') || document.activeElement?.id === 'gQ') return; // ne prekidaj unos
  $('#brandSub').textContent = D().settings.title || 'kuće';
  if (view === 'dobrodoslica') { if (D().items.length) return route(); return renderWelcome($('#v-pregled')); }
  const el = $('#v-' + view);
  try { VIEWS[view](el); } catch (e) { console.error(e); el.innerHTML = `<div class="note bad">Greška pri prikazu: ${esc(e.message)}</div>`; }
  labelStacks(el);
}
// Na mobitelu tablice postaju kartice: svaka ćelija dobiva naziv stupca.
function labelStacks(root) {
  $$('table.stack', root).forEach((t) => { const hs = [...(t.tHead?.rows[0]?.cells || [])].map((c) => c.textContent.trim()); $$('tbody tr, tfoot tr', t).forEach((tr) => [...tr.cells].forEach((td, i) => { if (!td.dataset.l) td.dataset.l = hs[i] || ''; })); });
}
onChange(render);
addEventListener('hashchange', route);

// ---------------- dobrodošlica ----------------
function renderWelcome(el) {
  el.innerHTML = `<div class="head"><div><h1>Rekonstrukcija kuće</h1><p>Praćenje faza, ponuda, materijala i troškova.</p></div></div>
  <div class="grid"><div class="card"><h2>1. Učitajte početne podatke</h2><p>Odaberite datoteku <b>rekonstrukcija-pocetni-podaci.json</b> iz mape „Projekt kuća”. U njoj su referentni troškovnik (86 stavki), faze radova i popis materijala.</p>
   <label class="btn" for="wImp">Odaberi datoteku</label><input type="file" id="wImp" accept=".json,application/json" hidden>
   <p class="muted small">Ili uvezite samo Excel troškovnik s cijenama:</p><label class="btn ghost" for="wXls">Uvezi troškovnik (Excel)</label><input type="file" id="wXls" accept=".xlsx,.xls" hidden></div>
  <div class="card"><h2>2. Ili se povežite s GitHubom</h2><p>Ako ste aplikaciju već postavili na drugom uređaju, povežite isti privatni repozitorij i podaci će se preuzeti.</p><a class="btn ghost" href="#postavke">Postavke sinkronizacije</a></div></div>`;
  $('#wImp', el).onchange = async (e) => { const f = e.target.files[0]; if (!f) return; try { const d = JSON.parse(await f.text()); if (d.app !== 'rekonstrukcija') throw new Error('To nije datoteka ove aplikacije.'); replaceAll(merge(D(), d)); toast('Podaci učitani.'); location.hash = '#pregled'; route(); } catch (err) { toast(esc(err.message)); } };
  $('#wXls', el).onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const { extract, parseTroskovnik } = await import('./import.js');
    const t = parseTroskovnik((await extract(f)).rows); if (!t.items.length) return toast('Nisam našao stavke troškovnika.');
    const now = Date.now(); D().items = t.items.map((i) => ({ ...i, faza: '', u: now })); D().secs = t.secs; D().grps = t.grps; D().settings.refFile = f.name; save(); location.hash = '#troskovnik'; route();
  };
}

// ---------------- pregled ----------------
function phaseBudget(ctx, p) { return D().items.filter((i) => i.faza === p.id).reduce((a, i) => a + refTotal(ctx, i), 0) + (+p.extra || 0); }
const spent = (f) => D().costs.filter(f).reduce((a, c) => a + (+c.amount || 0), 0);
function renderPregled(el) {
  const ctx = makeCtx(D()); const all = overall(ctx);
  const extra = D().phases.reduce((a, p) => a + (+p.extra || 0), 0);
  const plan = all.ref + extra; const res = plan * (+D().settings.reserve || 0) / 100;
  const paid = spent((c) => c.paid === 'da'), com = spent((c) => c.paid !== 'da');
  const late = D().materials.filter((m) => urg(m)[1] === 't-late').length, soon = D().materials.filter((m) => urg(m)[1] === 't-soon').length;
  const todo = D().materials.filter((m) => ['t-late', 't-soon'].includes(urg(m)[1])).sort((a, b) => orderDate(a) - orderDate(b));
  const ph = [...D().phases].sort((a, b) => a.n - b.n);
  const nowPh = ph.filter((p) => p.status !== 'gotovo').slice(0, 4);
  const max = Math.max(1, ...ph.map((p) => Math.max(phaseBudget(ctx, p), spent((c) => c.phase === p.id))));
  const recs = all.secs.filter((s) => s.opts.length || s.selfIds.length);
  el.innerHTML = `
  <div class="head"><div><h1>${esc(D().settings.title || 'Rekonstrukcija kuće')}</h1><p>${esc(D().settings.opis || '')}</p></div>
   <div class="acts"><button class="btn" id="pNew">${icon('plus')} Ponuda</button><a class="btn ghost" href="#troskovi">${icon('plus')} Trošak</a></div></div>
  <div class="card search-card"><label class="search-box" for="gQ">${icon('search')}<input id="gQ" type="search" placeholder="Traži pojam u aplikaciji i svim dokumentima – npr. HEA 240, parket, Kovač, Ø10" value="${esc(gTerm)}" autocomplete="off" enterkeyhint="search" aria-label="Traži"></label>
   <div id="gRes"></div></div>
  <div class="kpis">
   <div class="kpi"><div class="l">Plan (troškovnik + ostalo)</div><div class="v">${eur(plan)}</div><div class="d">s PDV-om · rezerva ${eur(res)}</div></div>
   <div class="kpi hi"><div class="l">Najpovoljnije prema ponudama</div><div class="v">${eur(all.best + extra)}</div><div class="d">${all.covered}/${all.secs.length} skupina riješeno</div></div>
   ${all.selfSave ? `<div class="kpi"><div class="l">Ušteda vlastitim radom</div><div class="v good">${eur(all.selfSave)}</div><div class="d">${all.selfUnknown ? `<span class="warn">privremeno – ${all.selfUnknown} stavki bez cijene materijala</span>` : 'radovi koje radite sami'}</div></div>` : ''}
   <div class="kpi"><div class="l">Plaćeno</div><div class="v">${eur(paid)}</div><div class="d">ugovoreno još ${eur(com)}</div></div>
   <div class="kpi"><div class="l">Narudžbe materijala</div><div class="v ${late ? 'bad' : ''}">${late} kasni · ${soon}</div><div class="d">treba naručiti u 21 dan</div></div>
  </div>
  <div class="grid">
   <div class="card"><h2>Što treba naručiti</h2>${todo.length ? `<table class="stack"><thead><tr><th>Materijal</th><th>Do</th><th></th></tr></thead><tbody>${todo.map((m) => { const u = urg(m); return `<tr class="click" onclick="location.hash='#materijal'"><td>${esc(m.name)}</td><td>${fd(ds(orderDate(m)))}</td><td><span class="tag ${u[1]}">${esc(u[0])}</span></td></tr>`; }).join('')}</tbody></table>` : '<div class="empty">Ništa hitno. Narudžbe se ovdje pojavljuju 21 dan unaprijed.</div>'}</div>
   <div class="card"><h2>Faze u tijeku i sljedeće</h2>${nowPh.map((p) => `<div class="rowbar" style="grid-template-columns:minmax(0,1fr) auto"><div><b>${esc(p.n + '. ' + p.name)}</b><div class="src">${fd(p.start)} – ${fd(p.end)}</div></div><span class="tag ${p.status === 'u tijeku' ? 't-run' : ''}">${esc(p.status)}${+p.pct ? ' ' + p.pct + ' %' : ''}</span></div>`).join('') || '<div class="empty">Sve faze su gotove.</div>'}</div>
  </div>
  <div class="card"><div class="card-h"><h2>Preporuke iz ponuda</h2><a class="small" href="#usporedba">Detaljna usporedba →</a></div>
   ${recs.length ? `<table class="stack"><thead><tr><th>Skupina radova</th><th>Najpovoljnije</th><th class="n">Iznos</th><th class="n">Prema referenci</th></tr></thead><tbody>${recs.map((s) => `<tr><td>${esc(secLabel(s.sec))}</td><td>${!s.ids.length ? 'radim sam' : s.best ? esc(s.best.offer.supplier + (s.best.offer.variant === 'R' ? ' · samo rad + moj materijal' : ' · rad + materijal')) : '<span class="warn small">nijedna ponuda nije potpuna</span>'}${s.ids.length && s.selfIds.length ? ` · ${s.selfIds.length} stavki radim sam` : ''}</td><td class="n">${s.settled ? eur(s.planned) : ''}</td><td class="n ${s.settled && s.planned <= s.ref ? 'good' : 'bad'}">${s.settled ? pct((s.planned / s.ref - 1) * 100) : ''}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Kad unesete ponude izvođača, ovdje će pisati tko je najpovoljniji za svaku skupinu radova.</div>'}</div>
  <div class="card"><h2>Proračun po fazama</h2><p class="muted small">Siva traka: plan iz troškovnika s PDV-om (+ stavke izvan troškovnika). Crvena: plaćeno i ugovoreno.</p>
   ${ph.map((p) => { const b = phaseBudget(ctx, p), s = spent((c) => c.phase === p.id); return `<div class="rowbar"><span>${esc(p.n + '. ' + p.name)}</span><div class="track"><i class="plan" style="width:${b / max * 100}%"></i><i class="real ${s > b ? 'over' : ''}" style="width:${s / max * 100}%"></i></div><span class="muted small nowrap">${eur(s)} / ${eur(b)}</span></div>`; }).join('')}</div>
  ${(D().settings.napomene || []).length ? `<div class="card" id="napomene"><h2>Na što paziti</h2><ul style="margin:0;padding-left:20px;display:grid;gap:8px">${D().settings.napomene.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></div>` : ''}`;
  $('#pNew', el).onclick = () => askNew();
  const q = $('#gQ', el);
  q.onfocus = () => { if (!warmed) { warmed = true; warmDocs(); } };
  q.oninput = () => { clearTimeout(gT); gTerm = q.value; gT = setTimeout(() => globalSearch(el), 350); };
  q.onkeydown = (e) => { if (e.key === 'Enter') { clearTimeout(gT); globalSearch(el); } if (e.key === 'Escape') { q.value = gTerm = ''; globalSearch(el); } };
  if (gTerm) globalSearch(el);
}

// ---------------- tražilica ----------------
let gTerm = '', gT, warmed = false, gRun = 0;
const nrm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/\s+/g, ' ');
function searchApp(term) {
  const toks = searchTokens(term); if (toks.join('').length < 2) return [];
  const has = (...v) => matchTokens(v.join(' '), toks);
  const out = []; const d = D();
  const ph = (id) => d.phases.find((p) => p.id === id);
  for (const it of d.items) if (has(it.rb, it.opis, it.sub, it.jm)) out.push({ g: 'Troškovnik', title: `${it.rb} ${itemTitle(it)}`, text: it.opis + ' ' + it.sub, open: () => editItem(it.id) });
  for (const m of d.materials) if (has(m.name, m.note, m.supplier)) out.push({ g: 'Materijal', title: m.name, text: m.name + ' ' + (m.note || '') + ' ' + (m.supplier || ''), open: () => editMaterial(m.id) });
  for (const o of d.offers) {
    if (has(o.supplier, o.note, ...(o.files || []).map((f) => f.name))) out.push({ g: 'Ponude', title: `${o.supplier || 'Ponuda'}${o.type === 'trgovina' ? ' (trgovina)' : ''}`, text: [o.note, ...(o.files || []).map((f) => f.name)].join(' ') || o.supplier, open: () => openEditor(o.id) });
  }
  for (const c of d.costs) if (has(c.desc, c.supplier, c.note, c.cat)) out.push({ g: 'Troškovi', title: `${c.desc} · ${eur2(c.amount)}`, text: [c.desc, c.supplier, c.note].join(' · '), open: () => editCost(c.id) });
  for (const c of d.contacts) if (has(c.name, c.role, c.phone, c.email, c.note)) out.push({ g: 'Kontakti', title: c.name || c.role, text: [c.role, c.phone, c.email, c.note].join(' · '), open: () => editContact(c.id) });
  for (const p of d.phases) if (has(p.name, p.note)) out.push({ g: 'Faze', title: `${p.n}. ${p.name}`, text: p.name + ' ' + (p.note || ''), open: () => editPhase(p.id) });
  (d.settings.napomene || []).forEach((n, i) => { if (has(n)) out.push({ g: 'Napomene', title: 'Na što paziti', text: n, open: () => showNote(i) }); });
  return out;
}
const plDok = (n) => (n % 10 === 1 && n % 100 !== 11 ? 'dokument' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'dokumenta' : 'dokumenata');
function showNote(i) {
  if (view !== 'pregled') location.hash = '#pregled';
  setTimeout(() => { const li = $$('#napomene li')[i]; if (!li) return; li.scrollIntoView({ behavior: 'smooth', block: 'center' }); li.classList.add('flash'); setTimeout(() => li.classList.remove('flash'), 2500); }, 100);
}
async function globalSearch(el) {
  const box = $('#gRes', el); if (!box) return;
  const term = gTerm.trim(); const run = ++gRun;
  if (searchTokens(term).join('').length < 2) { box.innerHTML = ''; return; }
  const app = searchApp(term); const docHits = []; const toks = searchTokens(term);
  // rezultati se samo dodaju (ne crtaju ponovno), da klik na rezultat radi i dok pretraga još traje
  const groups = {}; app.forEach((r, i) => (groups[r.g] = groups[r.g] || []).push(i));
  box.innerHTML = `<div class="gs-head small muted" id="gsStatus">Pretražujem dokumente…</div>
   ${Object.entries(groups).map(([g, ix]) => `<div class="gs-grp"><div class="gs-g">${esc(g)} <span class="muted">${ix.length}</span></div>${ix.slice(0, 12).map((i) => `<button type="button" class="gs-r" data-a="${i}"><b>${markTokens(app[i].title, toks)}</b><span>${snippetTokens(app[i].text, toks)}</span></button>`).join('')}${ix.length > 12 ? `<div class="src">… i još ${ix.length - 12}</div>` : ''}</div>`).join('')}
   <div id="gsDocs"></div>`;
  box.onclick = (e) => {
    const a = e.target.closest('[data-a]'); if (a) { app[+a.dataset.a].open(); return; }
    const d = e.target.closest('[data-d]'); if (d) openDocAt(docHits[+d.dataset.d].link);
  };
  const docsEl = $('#gsDocs', box); const grpEl = {};
  const addHit = (h) => {
    if (run !== gRun) return;
    const i = docHits.push(h) - 1;
    // jedan rezultat po dokumentu; u dokumentu se označe sva mjesta i može se skakati između njih
    let g = grpEl[h.name];
    if (!g) {
      if (!docsEl.querySelector('.gs-g')) docsEl.insertAdjacentHTML('beforeend', `<div class="gs-g">${icon('file')} Dokumenti <span class="muted" data-dn></span></div>`);
      docsEl.insertAdjacentHTML('beforeend', `<button type="button" class="gs-r" data-d="${i}"><b>${esc(h.name)} <span class="tag" data-n>1 mjesto</span></b><span>${h.snipHtml}</span></button>`);
      g = grpEl[h.name] = { el: docsEl.lastElementChild, n: 0 };
      docsEl.querySelector('[data-dn]').textContent = Object.keys(grpEl).length;
    }
    g.n++; g.el.querySelector('[data-n]').textContent = g.n === 1 ? '1 mjesto' : `${g.n} mjesta`;
  };
  const status = (t) => { if (run === gRun) { const s = $('#gsStatus', box); if (s) s.innerHTML = t; } };
  await searchDocs(term, addHit, (i, n, name) => status(`Pretražujem dokumente ${i}/${n}: ${esc(name)}`));
  if (run !== gRun) return;
  status(`Pretraga završena: ${app.length} u aplikaciji, ${Object.keys(grpEl).length} ${plDok(Object.keys(grpEl).length)}.`);
  if (!app.length && !docHits.length) docsEl.innerHTML = '<div class="empty">Pojam nije pronađen ni u aplikaciji ni u dokumentima.</div>';
}
function askNew() {
  openDialog(`<h2>Nova ponuda</h2><div class="act"><button class="btn ghost" value="cancel">Odustani</button><button class="btn ghost" name="t" value="trgovina">Trgovina</button><button class="btn" name="t" value="izvodac">Izvođač</button></div>`, (fd, f, sub) => openEditor(null, { type: sub?.value || 'izvodac' }));
}

// ---------------- faze ----------------
const PH_ST = ['planirano', 'u tijeku', 'gotovo'];
function renderFaze(el) {
  const ctx = makeCtx(D());
  const ph = [...D().phases].sort((a, b) => a.n - b.n);
  const withD = ph.filter((p) => p.start && p.end);
  let gantt = '<div class="empty">Upišite datume faza.</div>';
  if (withD.length) {
    const a = Math.min(...withD.map((p) => pd(p.start))), b = Math.max(...withD.map((p) => pd(p.end))) + DAY, span = b - a;
    const x = (d) => Math.max(0, Math.min(100, (d - a) / span * 100));
    const months = []; let m = new Date(new Date(a).getFullYear(), new Date(a).getMonth(), 1); while (m < b) { months.push(new Date(m)); m = new Date(m.getFullYear(), m.getMonth() + 1, 1); }
    const t = today(); const tl = t >= a && t <= b ? `<i style="left:${x(t)}%;width:2px;background:var(--bad)"></i>` : '';
    gantt = `<div class="rowbar" style="margin:0"><span></span><div style="position:relative;height:18px;font-size:12px;color:var(--muted)">${months.map((d) => `<span style="position:absolute;left:${x(d)}%">${d.toLocaleDateString('hr-HR', { month: 'short' })}</span>`).join('')}</div><span></span></div>` +
      withD.map((p) => { const l = x(pd(p.start)), w = Math.max(0.8, x(new Date(pd(p.end).getTime() + DAY)) - l); const col = p.status === 'gotovo' ? 'var(--good)' : p.status === 'u tijeku' ? 'var(--brick)' : 'color-mix(in srgb,var(--muted) 55%,transparent)';
        return `<div class="rowbar click" data-p="${p.id}" style="cursor:pointer"><span class="small">${esc(p.n + '. ' + p.name)}</span><div class="track" style="height:20px;background:transparent;border-left:1px solid var(--line)">${tl}<i style="left:${l}%;width:${w}%;background:${col}"></i><i style="left:${l}%;width:${w * (+p.pct || 0) / 100}%;background:var(--yel);top:auto;height:5px"></i></div><span class="muted tiny">${Math.round((pd(p.end) - pd(p.start)) / DAY) + 1} d</span></div>`; }).join('');
  }
  el.innerHTML = `<div class="head"><div><h1>Faze radova</h1><p>Plan faze = stavke troškovnika u toj fazi (s PDV-om) + ostali troškovi izvan troškovnika.</p></div><div class="acts"><button class="btn" id="fNew">${icon('plus')} Faza</button></div></div>
  <div class="card scroll"><div style="min-width:620px">${gantt}</div></div>
  <div class="card scroll"><table class="stack"><thead><tr><th>Faza</th><th>Početak</th><th>Završetak</th><th>Status</th><th class="n">Plan</th><th class="n">Potrošeno</th></tr></thead><tbody>
   ${ph.map((p) => `<tr class="click" data-p="${p.id}"><td><b>${esc(p.n + '. ' + p.name)}</b>${p.note ? `<div class="src">${esc(p.note)}</div>` : ''}</td><td>${fd(p.start)}</td><td>${fd(p.end)}</td><td><span class="tag ${p.status === 'gotovo' ? 't-done' : p.status === 'u tijeku' ? 't-run' : ''}">${esc(p.status)}${+p.pct ? ' ' + p.pct + ' %' : ''}</span></td><td class="n">${eur(phaseBudget(ctx, p))}</td><td class="n">${eur(spent((c) => c.phase === p.id))}</td></tr>`).join('')}
  </tbody></table></div>`;
  $$('[data-p]', el).forEach((r) => r.onclick = () => editPhase(r.dataset.p));
  $('#fNew', el).onclick = () => editPhase(null);
}
function editPhase(id) {
  const p = id ? D().phases.find((x) => x.id === id) : { id: uid('p'), n: D().phases.length + 1, name: '', start: '', end: '', status: 'planirano', pct: 0, extra: 0, note: '' };
  openDialog(`<h2>${id ? 'Faza' : 'Nova faza'}</h2><div class="form">
   <label>Redni broj<input name="n" inputmode="numeric" value="${esc(p.n)}"></label><label class="full">Naziv<input name="name" required value="${esc(p.name)}"></label>
   <label>Početak<input type="date" name="start" value="${esc(p.start)}"></label><label>Završetak<input type="date" name="end" value="${esc(p.end)}"></label>
   <label>Status<select name="status">${PH_ST.map((s) => `<option ${s === p.status ? 'selected' : ''}>${s}</option>`).join('')}</select></label><label>Dovršeno %<input name="pct" inputmode="numeric" value="${esc(p.pct)}"></label>
   <label class="full">Troškovi izvan troškovnika s PDV-om (€)<input name="extra" inputmode="decimal" value="${esc(p.extra || '')}"></label>
   <label class="full">Bilješke<textarea name="note">${esc(p.note)}</textarea></label></div>
   <div class="act">${id ? '<button class="btn danger left" name="x" value="del">Obriši</button>' : ''}<button class="btn ghost" value="cancel">Odustani</button><button class="btn">Spremi</button></div>`, (fd, f, sub) => {
    if (sub?.value === 'del') { remove('phases', p.id); return; }
    upsert('phases', { ...p, n: parseNum(fd.get('n')) || p.n, name: fd.get('name'), start: fd.get('start'), end: fd.get('end'), status: fd.get('status'), pct: parseNum(fd.get('pct')) || 0, extra: parseNum(fd.get('extra')) || 0, note: fd.get('note') });
  });
}

// ---------------- troškovi ----------------
const CATS = ['materijal', 'rad', 'usluga / najam', 'projekt i dozvole', 'ostalo'];
function renderTroskovi(el) {
  const c = [...D().costs].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const tot = Math.max(1, spent(() => true));
  const mo = {}; D().costs.filter((x) => x.paid === 'da' && x.date).forEach((x) => { const k = x.date.slice(0, 7); mo[k] = (mo[k] || 0) + (+x.amount || 0); });
  const mx = Math.max(1, ...Object.values(mo));
  const pn = (id) => { const p = D().phases.find((x) => x.id === id); return p ? p.n + '. ' + p.name : '—'; };
  el.innerHTML = `<div class="head"><div><h1>Troškovi</h1><p>Plaćeno ${eur(spent((x) => x.paid === 'da'))} · ugovoreno, neplaćeno ${eur(spent((x) => x.paid !== 'da'))}</p></div><div class="acts"><button class="btn ghost" id="cCsv">${icon('download')} Izvoz (Excel)</button><button class="btn" id="cNew">${icon('plus')} Trošak</button></div></div>
  <div class="grid"><div class="card"><h2>Po vrsti</h2>${CATS.map((k) => { const s = spent((x) => x.cat === k); return `<div class="rowbar"><span>${k}</span><div class="track"><i class="real" style="width:${s / tot * 100}%"></i></div><span class="muted small">${eur(s)}</span></div>`; }).join('')}</div>
  <div class="card"><h2>Plaćeno po mjesecima</h2>${Object.keys(mo).sort().map((k) => `<div class="rowbar"><span>${k.slice(5)}/${k.slice(0, 4)}</span><div class="track"><i style="width:${mo[k] / mx * 100}%;background:var(--yel)"></i></div><span class="muted small">${eur(mo[k])}</span></div>`).join('') || '<p class="muted">Pojavit će se kad upišete plaćene troškove.</p>'}</div></div>
  <div class="card scroll">${c.length ? `<table class="stack"><thead><tr><th>Datum</th><th>Opis</th><th>Faza</th><th>Vrsta</th><th class="n">Iznos</th><th>Plaćeno</th></tr></thead><tbody>${c.map((x) => `<tr class="click" data-c="${x.id}"><td>${fd(x.date)}</td><td><b>${esc(x.desc)}</b>${(x.links || []).length ? ' ' + icon('clip', 'mute') : ''}${x.supplier ? `<div class="src">${esc(x.supplier)}</div>` : ''}</td><td class="small">${esc(pn(x.phase))}</td><td>${esc(x.cat)}</td><td class="n">${eur2(x.amount)}</td><td><span class="tag ${x.paid === 'da' ? 't-done' : 't-soon'}">${x.paid === 'da' ? 'plaćeno' : 'ugovoreno'}</span></td></tr>`).join('')}</tbody></table>` : '<div class="empty">Još nema troškova.</div>'}</div>`;
  $$('[data-c]', el).forEach((r) => r.onclick = () => editCost(r.dataset.c));
  $('#cNew', el).onclick = () => editCost(null);
  $('#cCsv', el).onclick = () => {
    const aoa = [['Datum', 'Opis', 'Faza', 'Vrsta', 'Dobavljač', 'Iznos €', 'Plaćeno', 'Bilješke'], ...c.map((x) => [x.date, x.desc, pn(x.phase), x.cat, x.supplier || '', +x.amount || 0, x.paid, x.note || ''])];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Troškovi');
    download(`Troskovi-${ds(today())}.xlsx`, new Blob([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })]));
  };
}
function editCost(id) {
  const c = id ? D().costs.find((x) => x.id === id) : { id: uid('k'), date: ds(today()), phase: '', desc: '', cat: 'materijal', supplier: '', amount: '', paid: 'da', note: '' };
  const f = openDialog(`<h2>${id ? 'Trošak' : 'Novi trošak'}</h2>${(c.links || []).length ? `<div class="acts">${linkButtons(c.links)}</div>` : ''}<div class="form">
   <label>Datum<input type="date" name="date" value="${esc(c.date)}"></label><label>Iznos s PDV-om (€)<input name="amount" required inputmode="decimal" value="${esc(c.amount)}"></label>
   <label class="full">Opis<input name="desc" required value="${esc(c.desc)}"></label>
   <label>Faza<select name="phase"><option value="">—</option>${[...D().phases].sort((a, b) => a.n - b.n).map((p) => `<option value="${p.id}" ${p.id === c.phase ? 'selected' : ''}>${esc(p.n + '. ' + p.name)}</option>`).join('')}</select></label>
   <label>Vrsta<select name="cat">${CATS.map((k) => `<option ${k === c.cat ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
   <label>Dobavljač / izvođač<input name="supplier" list="supL" value="${esc(c.supplier)}"><datalist id="supL">${D().contacts.map((x) => `<option value="${esc(x.name)}">`).join('')}</datalist></label>
   <label>Plaćeno<select name="paid"><option value="da" ${c.paid === 'da' ? 'selected' : ''}>da</option><option ${c.paid !== 'da' ? 'selected' : ''}>ne – ugovoreno</option></select></label>
   <label class="full">Bilješke<textarea name="note">${esc(c.note || '')}</textarea></label>
   <label class="full">Priloži račun ili drugi dokument (PDF, slika…)<input type="file" name="att" multiple accept=".pdf,.doc,.docx,.xls,.xlsx,image/*"></label></div>
   <div class="act">${id ? '<button class="btn danger left" name="x" value="del">Obriši</button>' : ''}<button class="btn ghost" value="cancel">Odustani</button><button class="btn">Spremi</button></div>`, async (fd, f, sub) => {
    if (sub?.value === 'del') { remove('costs', c.id); return; }
    const links = [...(c.links || [])];
    for (const file of fd.getAll('att')) if (file && file.size) { const d = await addDoc(file, 'racun'); links.push({ doc: d.id }); }
    upsert('costs', { ...c, links, date: fd.get('date'), amount: parseNum(fd.get('amount')) || 0, desc: fd.get('desc'), phase: fd.get('phase'), cat: fd.get('cat'), supplier: fd.get('supplier'), paid: fd.get('paid'), note: fd.get('note') });
  });
  bindLinkButtons(f);
}

// ---------------- kontakti ----------------
function renderKontakti(el) {
  const c = [...D().contacts].sort((a, b) => (a.role || '').localeCompare(b.role || '', 'hr'));
  el.innerHTML = `<div class="head"><div><h1>Kontakti</h1><p>Izvođači, trgovine, projektanti. Ponuditelji se dodaju sami kad spremite ponudu.</p></div><div class="acts"><button class="btn" id="kNew">${icon('plus')} Kontakt</button></div></div>
  ${c.length ? `<div class="contacts">${c.map((x) => { const n = D().offers.filter((o) => (o.supplier || '').toLowerCase() === (x.name || '').toLowerCase()).length; const ini = (x.name || x.role || '?').replace(/[^A-Za-zČĆŽŠĐčćžšđ ]/g, '').split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
    return `<div class="contact card"><div class="ct-top click" data-k="${x.id}"><span class="avatar">${esc(ini || '?')}</span><div><b>${esc(x.name || '—')}</b><div class="src">${esc(x.role || '')}${n ? ` · ${n} ponuda` : ''}</div></div></div>
     ${x.phone || x.email ? `<div class="src">${esc(x.phone || '')}${x.phone && x.email ? ' · ' : ''}${esc(x.email || '')}</div>` : ''}${x.note ? `<div class="src">${esc(x.note)}</div>` : ''}
     <div class="acts">${x.phone ? `<a class="btn sm" href="${esc(telHref(x.phone))}">${icon('phone')} Nazovi</a>` : ''}${x.email ? `<button class="btn sm ${x.phone ? 'ghost' : ''}" data-mail="${x.id}">${icon('mail')} E-pošta</button>` : ''}<button class="btn sm ghost" data-k="${x.id}">Uredi</button></div></div>`; }).join('')}</div>` : '<div class="empty">Nema kontakata.</div>'}`;
  $$('[data-k]', el).forEach((r) => r.onclick = () => editContact(r.dataset.k));
  $$('[data-mail]', el).forEach((b) => b.onclick = () => composeMail(D().contacts.find((x) => x.id === b.dataset.mail)));
  $('#kNew', el).onclick = () => editContact(null);
}
function editContact(id) {
  const c = id ? D().contacts.find((x) => x.id === id) : { id: uid('c'), name: '', role: '', phone: '', email: '', note: '' };
  openDialog(`<h2>${id ? 'Kontakt' : 'Novi kontakt'}</h2><div class="form">
   <label class="full">Ime / tvrtka<input name="name" value="${esc(c.name)}"></label><label>Uloga<input name="role" list="roles" value="${esc(c.role)}"><datalist id="roles">${['Izvođač', 'Trgovina', 'Statičar', 'Projektant', 'Nadzor', 'Elektroinstalater', 'Vodoinstalater', 'Krovopokrivač', 'Stolar'].map((r) => `<option value="${r}">`).join('')}</datalist></label>
   <label>Telefon<input name="phone" type="tel" value="${esc(c.phone)}"></label><label class="full">E-pošta<input name="email" type="email" value="${esc(c.email)}"></label>
   <label class="full">Bilješke<textarea name="note">${esc(c.note)}</textarea></label></div>
   <div class="act">${id ? '<button class="btn danger left" name="x" value="del">Obriši</button>' : ''}<button class="btn ghost" value="cancel">Odustani</button><button class="btn">Spremi</button></div>`, (fd, f, sub) => {
    if (sub?.value === 'del') { remove('contacts', c.id); return; }
    upsert('contacts', { ...c, name: fd.get('name'), role: fd.get('role'), phone: fd.get('phone'), email: fd.get('email'), note: fd.get('note') });
  });
}

// ---------------- postavke ----------------
function renderPostavke(el) {
  const g = getGithubCfg() || {}; const c = getClaudeCfg() || {}; const st = D().settings;
  const theme = localStorage.getItem('rekonstrukcija-tema') || 'auto';
  el.innerHTML = `<div class="head"><div><h1>Postavke</h1><p>${versionLabel()}</p></div></div>
  <div class="grid">
  <div class="card"><h2>Projekt</h2><div class="form"><label class="full">Naziv / adresa<input id="sTitle" value="${esc(st.title)}"></label><label class="full">Kratki opis<input id="sOpis" value="${esc(st.opis || '')}"></label><label class="full">Na što paziti (svaka napomena u svom retku)<textarea id="sNap" rows="6">${esc((st.napomene || []).join('\n'))}</textarea></label><label>Rezerva (%)<input id="sRes" inputmode="decimal" value="${esc(st.reserve)}"></label><label>PDV (%)<input id="sPdv" inputmode="decimal" value="${esc(st.pdv)}"></label>
   <label>Tema<select id="sTheme"><option value="auto" ${theme === 'auto' ? 'selected' : ''}>prema uređaju</option><option value="light" ${theme === 'light' ? 'selected' : ''}>svijetla</option><option value="dark" ${theme === 'dark' ? 'selected' : ''}>tamna</option></select></label></div>
   <div class="acts" style="margin-top:12px"><button class="btn" id="sSave">Spremi</button></div></div>
  <div class="card"><h2>Sinkronizacija (GitHub)</h2><p class="muted small">Podaci i datoteke ponuda u <b>privatnom</b> repozitoriju, npr. <code>rekonstrukcija-podaci</code>. Token: Fine-grained, samo taj repozitorij, Contents: Read and write.</p>
   <div class="form"><label>Korisnik<input id="gO" value="${esc(g.owner || '')}" placeholder="karfijol"></label><label>Repozitorij<input id="gR" value="${esc(g.repo || '')}" placeholder="rekonstrukcija-podaci"></label>
   <label>Datoteka<input id="gP" value="${esc(g.path || 'rekonstrukcija.json')}"></label><label class="full">Token<input id="gT" type="password" value="${esc(g.token || '')}" autocomplete="off"></label></div>
   <div class="acts" style="margin-top:12px"><button class="btn" id="gSave">Spremi i poveži</button>${g.token ? '<button class="btn ghost" id="gNow">Sinkroniziraj sada</button><button class="btn danger" id="gOff">Odspoji</button>' : ''}</div><p class="small" id="gMsg"></p></div>
  <div class="card"><h2>Claude – čitanje ponuda</h2><p class="muted small">Opcionalno. Čita skenirane i fotografirane ponude, slobodne formate i ponude trgovina te ih povezuje sa stavkama. Ključ s console.anthropic.com, sprema se samo na ovom uređaju i šalje izravno Anthropicu. Preporuka: mjesečni limit potrošnje u konzoli.</p>
   <div class="form"><label class="full">API ključ<input id="aK" type="password" value="${esc(c.key || '')}" autocomplete="off"></label><label>Model<select id="aM"><option value="claude-sonnet-5-5" ${c.model !== 'claude-haiku-5-5' ? 'selected' : ''}>Claude Sonnet 5.5 (točnije)</option><option value="claude-haiku-5-5" ${c.model === 'claude-haiku-5-5' ? 'selected' : ''}>Claude Haiku 5.5 (jeftinije)</option></select></label></div>
   <div class="acts" style="margin-top:12px"><button class="btn" id="aSave">Spremi i provjeri</button>${c.key ? '<button class="btn danger" id="aOff">Ukloni ključ</button>' : ''}</div><p class="small" id="aMsg"></p></div>
  <div class="card"><h2>Podaci</h2><p class="muted small">Sigurnosna kopija svih podataka (bez tokena i ključeva). Datoteke ponuda su u pregledniku i na GitHubu.</p>
   <div class="acts"><button class="btn ghost" id="dExp">Izvezi kopiju (JSON)</button><label class="btn ghost" for="dImp">Uvezi kopiju</label><input type="file" id="dImp" accept=".json" hidden><button class="btn ghost" id="dUpd">Provjeri novu verziju</button></div></div>
  </div>`;
  $('#sSave', el).onclick = () => { setSettings({ title: $('#sTitle').value, opis: $('#sOpis').value, napomene: $('#sNap').value.split('\n').map((x) => x.trim()).filter(Boolean), reserve: parseNum($('#sRes').value) ?? 15, pdv: parseNum($('#sPdv').value) ?? 25 }); const t = $('#sTheme').value; localStorage.setItem('rekonstrukcija-tema', t); document.documentElement.dataset.theme = t === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : t; toast('Spremljeno.'); };
  const gMsg = (t, ok = true) => { $('#gMsg').innerHTML = t; $('#gMsg').className = 'small ' + (ok ? 'good' : 'bad'); };
  $('#gSave', el).onclick = async () => {
    const cfg = { owner: $('#gO').value.trim(), repo: $('#gR').value.trim(), path: $('#gP').value.trim() || 'rekonstrukcija.json', token: $('#gT').value.trim() };
    if (!cfg.owner || !cfg.repo || !cfg.token) return gMsg('Upišite korisnika, repozitorij i token.', false);
    gMsg('Povezujem…');
    try { await pullGithub(cfg); setGithubCfg(cfg); await syncPull(); gMsg('Povezano. Podaci se sinkroniziraju nakon svake promjene.'); if (view === 'postavke') renderPostavke(el); }
    catch (e) { gMsg(esc(e.message), false); }
  };
  $('#gNow', el) && ($('#gNow', el).onclick = async () => { await syncPull(); gMsg('Sinkronizirano.'); });
  $('#gOff', el) && ($('#gOff', el).onclick = () => { setGithubCfg(null); syncState('Podaci: samo na ovom uređaju'); renderPostavke(el); });
  const aMsg = (t, ok = true) => { $('#aMsg').innerHTML = t; $('#aMsg').className = 'small ' + (ok ? 'good' : 'bad'); };
  $('#aSave', el).onclick = async () => { const cfg = { key: $('#aK').value.trim(), model: $('#aM').value }; if (!cfg.key) return aMsg('Upišite ključ.', false); aMsg('Provjeravam…'); try { await testClaude(cfg); setClaudeCfg(cfg); aMsg('Ključ radi.'); } catch (e) { aMsg(esc(e.message), false); } };
  $('#aOff', el) && ($('#aOff', el).onclick = () => { setClaudeCfg(null); renderPostavke(el); });
  $('#dExp', el).onclick = () => download(`rekonstrukcija-kopija-${ds(today())}.json`, new Blob([JSON.stringify(D(), null, 1)], { type: 'application/json' }));
  $('#dImp', el).onchange = async (e) => { const f = e.target.files[0]; if (!f) return; try { const d = JSON.parse(await f.text()); if (d.app !== 'rekonstrukcija') throw new Error('To nije kopija ove aplikacije.'); replaceAll(merge(D(), d)); toast('Kopija uvezena i spojena s postojećim podacima.'); } catch (err) { toast(esc(err.message)); } };
  $('#dUpd', el).onclick = () => checkForUpdate({ manual: true, toast, esc });
}

// ---------------- pokretanje ----------------
$$('[data-ic]').forEach((el) => { el.innerHTML = icon(el.dataset.ic); });
$('#appVer').textContent = versionLabel();
route();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
syncPull();
setTimeout(() => checkForUpdate({ toast, esc }), 2500);
// Datoteka podijeljena iz druge aplikacije (npr. PDF ponude iz e-pošte na Androidu)
(async () => {
  if (new URLSearchParams(location.search).get('akcija') !== 'dijeljeno') return;
  try {
    const c = await caches.open('rekonstrukcija-dijeljeno'); const keys = await c.keys(); const files = [];
    for (const k of keys) { const r = await c.match(k); const b = await r.blob(); files.push(new File([b], decodeURIComponent(r.headers.get('x-name') || 'ponuda'), { type: b.type })); await c.delete(k); }
    history.replaceState(null, '', location.pathname + '#ponude');
    if (files.length) askTypeFor(files);
  } catch (e) {}
})();
