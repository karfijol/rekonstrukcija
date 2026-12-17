// Troškovnik, ponude (izvođači i trgovine), usporedba i materijal.
import { $, $$, esc, eur, eur2, qty, pct, fd, ds, pd, today, uid, DAY, toast, openDialog, download, safeName, parseNum } from './util.js';
import { S, upsert, remove, save } from './state.js';
import { getGithubCfg, fileLocalPut, fileLocalGet, fileUpload, fileDownload } from './store.js';
import { extract, kind, parseTroskovnik, matchOfferRows, matchOfferText, matchShopRows, shopRequestXlsx, readWithClaude, getClaudeCfg } from './import.js';
import { icon } from './icons.js';
import { linkButtons, bindLinkButtons, linkEditorHtml, applyLinkEditor, refDoc, addDoc, openDocAt, searchButton } from './docs.js';
import { VARIANTS, VAT, needsMat, makeCtx, refUnit, refTotal, offerUnit, myMaterial, bestShop, sectionOptions, itemBest, materialInsight, shopTable, overall } from './compare.js';

const D = () => S.data;
export const secOf = (id) => D().secs.find((s) => s.id === id);
export const secLabel = (s) => (s ? `${s.grp}.${s.rb} ${s.name.charAt(0) + s.name.slice(1).toLowerCase()}` : '—');
export const itemTitle = (it) => (it.opis.split('\n')[0] || '').replace(/\s+/g, ' ').trim() + (it.sub ? ' – ' + it.sub : '');
const phaseName = (id) => { const p = D().phases.find((x) => x.id === id); return p ? `${p.n}. ${p.name}` : '—'; };
const offerName = (o) => `${o.supplier || 'Bez naziva'}${o.type !== 'trgovina' ? ' · ' + (o.variant === 'R' ? 'samo rad' : 'rad + materijal') : ''}`;
const devCls = (d) => (d == null ? '' : d <= -5 ? 'good' : d >= 10 ? 'bad' : '');

// ======================= TROŠKOVNIK =======================
let trQ = '';
export function renderTroskovnik(el) {
  const ctx = makeCtx(D());
  const tot = D().items.reduce((a, i) => a + (i.ref || 0) * i.kol, 0);
  const q = trQ.toLowerCase();
  el.innerHTML = `
  <div class="head"><div><h1>Referentni troškovnik</h1><p>${esc(D().settings.refFile || 'Troškovnik')} · ${D().items.length} stavki · cijene bez PDV-a služe kao mjerilo za sve ponude</p></div>
   <div class="acts"><label class="btn ghost" for="trImp">Uvezi troškovnik (Excel)</label><input type="file" id="trImp" accept=".xlsx,.xls,.xlsm" hidden></div></div>
  <div class="kpis"><div class="kpi"><div class="l">Ukupno bez PDV-a</div><div class="v">${eur(tot)}</div></div><div class="kpi hi"><div class="l">Ukupno s PDV-om</div><div class="v">${eur(tot * ctx.pdv)}</div><div class="d">PDV ${D().settings.pdv || 25} %</div></div></div>
  <div class="filters"><input type="search" id="trQ" placeholder="Traži stavku…" value="${esc(trQ)}"></div>
  ${D().secs.map((s) => {
    const its = D().items.filter((i) => i.sec === s.id && (!q || (i.opis + ' ' + i.sub).toLowerCase().includes(q)));
    if (!its.length) return '';
    const st = its.reduce((a, i) => a + (i.ref || 0) * i.kol, 0);
    return `<details class="card" ${q ? 'open' : ''}><summary><span>${esc(secLabel(s))}</span> <span class="muted small">· ${its.length} st. · ${eur(st)} bez PDV-a</span></summary>
     <div class="scroll" style="margin-top:10px"><table class="stack"><thead><tr><th>R.br.</th><th>Opis</th><th>Jed.</th><th class="n">Količina</th><th class="n">Jed. cijena</th><th class="n">Ukupno</th><th>Faza</th></tr></thead><tbody>
     ${its.map((i) => `<tr class="click" data-item="${esc(i.id)}"><td>${esc(i.rb)}</td><td><div class="opis" title="${esc(i.opis)}">${esc(itemTitle(i))}</div>${i.note ? `<div class="src" style="color:var(--warn)">⚠ ${esc(i.note)}</div>` : ''}${i.self ? '<span class="tag t-good">radim sam</span>' : ''}</td><td>${esc(i.jm)}</td><td class="n">${qty(i.kol)}</td><td class="n">${eur2(i.ref)}</td><td class="n">${eur((i.ref || 0) * i.kol)}</td><td class="small">${esc(phaseName(i.faza))}</td></tr>`).join('')}
     </tbody></table></div></details>`;
  }).join('') || '<div class="empty">Troškovnik još nije učitan. Uvezite Excel troškovnik s cijenama.</div>'}`;
  $('#trQ', el).oninput = (e) => { trQ = e.target.value; renderTroskovnik(el); $('#trQ', el).focus(); $('#trQ', el).setSelectionRange(trQ.length, trQ.length); };
  $$('[data-item]', el).forEach((r) => r.onclick = () => editItem(r.dataset.item));
  $('#trImp', el).onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const ex = await extract(f); const t = parseTroskovnik(ex.rows);
      if (!t.items.length) return toast('U datoteci nisam našao stavke troškovnika.');
      const old = new Map(D().items.map((i) => [i.id, i]));
      openDialog(`<h2>Uvesti troškovnik?</h2><p>${t.items.length} stavki u ${t.secs.length} skupina. Postojeće stavke s istim retkom zadržavaju fazu; cijene i količine preuzimaju se iz nove datoteke. Ponude ostaju povezane po retku.</p>
       <div class="act"><button class="btn ghost" value="cancel">Odustani</button><button class="btn">Uvezi</button></div>`, () => {
        const now = Date.now();
        D().items = t.items.map((i) => { const o = old.get(i.id) || {}; const keep = {}; ['self', 'selfCost', 'selfMat', 'links', 'note'].forEach((k) => { if (o[k] !== undefined) keep[k] = o[k]; }); return { ...i, ...keep, faza: o.faza || '', u: now }; });
        D().secs = t.secs; D().grps = t.grps; D().settings.refFile = f.name; D().settingsU = now; save();
        (D().docs || []).filter((x) => x.role === 'troskovnik').forEach((x) => upsert('docs', { ...x, role: 'ostalo' }));
        addDoc(f, 'troskovnik').catch(() => {});
        toast('Troškovnik uvezen.');
      });
    } catch (err) { toast('Uvoz nije uspio: ' + esc(err.message)); }
  };
}
export const itemLinks = (it) => [...(refDoc() ? [{ doc: refDoc().id, row: it.row, label: 'Troškovnik' }] : []), ...(it.links || [])];
export function editItem(id) {
  const it = D().items.find((i) => i.id === id);
  const f = openDialog(`<h2>${esc(it.rb)} ${esc(it.sub || '')}</h2><div class="acts">${linkButtons(itemLinks(it))}${searchButton(it.sub || itemTitle(it).split(' ').slice(0, 4).join(' '))}</div><p class="small" style="white-space:pre-wrap;max-height:200px;overflow:auto">${esc(it.opis)}</p>
   <div class="form"><label>Količina (${esc(it.jm)})<input name="kol" inputmode="decimal" value="${esc(it.kol)}"></label><label>Jed. cijena bez PDV-a (€)<input name="ref" inputmode="decimal" value="${esc(it.ref ?? '')}"></label>
   <label>Tko izvodi<select name="self"><option value="">izvođač (prema ponudama)</option><option value="1" ${it.self ? 'selected' : ''}>radim sam</option></select></label>
   <label>Moji dodatni troškovi, s PDV-om (€)<input name="selfCost" inputmode="decimal" value="${esc(it.selfCost ?? '')}" placeholder="najam alata, pomoć…"></label>
   <label class="full">Kad izvođač daje samo rad, materijal za ovu stavku<select name="selfMat"><option value="">procijeni iz opisa (${needsMat({ ...it, selfMat: undefined }) ? 'kupujem ja' : 'nije potreban'})</option><option value="1" ${it.selfMat === true ? 'selected' : ''}>kupujem ja</option><option value="0" ${it.selfMat === false ? 'selected' : ''}>daje izvođač / nije potreban</option></select></label>
   <label class="full">Napomena uz stavku<textarea name="note" rows="2" placeholder="npr. izmjena u odnosu na troškovnik">${esc(it.note || '')}</textarea></label><label class="full">Faza<select name="faza">${D().phases.map((p) => `<option value="${p.id}" ${p.id === it.faza ? 'selected' : ''}>${esc(p.n + '. ' + p.name)}</option>`).join('')}</select></label>${linkEditorHtml(it.links || [])}</div>
   <div class="act"><button class="btn ghost" value="cancel">Odustani</button><button class="btn">Spremi</button></div>`, (fd) => {
    const sm = fd.get('selfMat'); const o = { ...it, kol: parseNum(fd.get('kol')) ?? it.kol, ref: parseNum(fd.get('ref')), faza: fd.get('faza') };
    if (sm === '') delete o.selfMat; else o.selfMat = sm === '1';
    o.links = applyLinkEditor(fd, it.links || []);
    const nt = String(fd.get('note') || '').trim(); if (nt) o.note = nt; else delete o.note;
    o.self = fd.get('self') === '1'; o.selfCost = parseNum(fd.get('selfCost'));
    upsert('items', o);
  });
  bindLinkButtons(f);
}

// ======================= PONUDE: POPIS =======================
export function renderPonude(el) {
  const ctx = makeCtx(D());
  const sum = (o) => {
    let t = 0, n = 0;
    for (const l of o.lines || []) { if (!(+l.price > 0)) continue; n++;
      if (o.type === 'trgovina') { const m = ctx.mats.get(l.ref); t += +l.price * ctx.factor(o) * (+m?.kol || 0); }
      else { const it = ctx.items.get(l.ref); if (it) t += +l.price * ctx.factor(o) * it.kol; } }
    if (o.type === 'trgovina') t += (+o.delivery || 0) * (o.vat === 'bez' ? ctx.pdv : 1);
    return { t, n };
  };
  const list = (type) => D().offers.filter((o) => (o.type === 'trgovina') === (type === 'trgovina')).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const rows = (arr, type) => arr.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Ponuditelj</th>${type === 'trgovina' ? '' : '<th>Varijanta</th>'}<th>Datum</th><th>Obuhvat</th><th class="n">Iznos s PDV-om</th><th>Datoteke</th><th>Status</th></tr></thead><tbody>
    ${arr.map((o) => { const s = sum(o); const secs = type === 'trgovina' ? '' : [...new Set((o.lines || []).filter((l) => +l.price > 0).map((l) => ctx.items.get(l.ref)?.sec))].map((id) => secOf(id)?.name.toLowerCase()).filter(Boolean);
      return `<tr class="click" data-o="${esc(o.id)}"><td><b>${esc(o.supplier || 'Bez naziva')}</b>${o.note ? `<div class="src">${esc(o.note)}</div>` : ''}</td>${type === 'trgovina' ? '' : `<td>${esc(VARIANTS[o.variant] || '')}</td>`}<td>${fd(o.date)}</td>
      <td class="small">${s.n} stavki${secs ? `<div class="src">${esc(secs.slice(0, 3).join(', '))}${secs.length > 3 ? '…' : ''}</div>` : ''}</td><td class="n">${eur(s.t)}${o.vat === 'bez' ? '<div class="src">upisano bez PDV-a</div>' : o.vat === 'nije' ? '<div class="src">nije u sustavu PDV-a</div>' : ''}</td>
      <td class="small">${(o.files || []).length ? icon('clip', 'mute') + ' ' + (o.files || []).length : ''}</td><td><span class="tag ${o.status === 'prihvaćeno' ? 't-good' : o.status === 'odbijeno' ? 't-bad' : ''}">${esc(o.status || 'zaprimljeno')}</span></td></tr>`; }).join('')}
    </tbody></table></div>` : `<div class="empty">${type === 'trgovina' ? 'Još nema ponuda trgovina. Izvezite upit za trgovine u odjeljku Materijal i pošaljite ga.' : 'Još nema ponuda izvođača. Dodajte PDF, Word ili Excel ponudu – cijene se čitaju automatski kad je to moguće.'}</div>`;
  el.innerHTML = `
  <div class="head"><div><h1>Ponude</h1><p>Za svaku ponudu izvođača unesite varijantu: rad + njegov materijal ili samo rad uz vaš materijal.</p></div>
   <div class="acts"><button class="btn" data-new="izvodac">${icon('plus')} Ponuda izvođača</button><button class="btn ghost" data-new="trgovina">${icon('plus')} Ponuda trgovine</button></div></div>
  <div class="card drop" id="dropZone"><span class="drop-ic">${icon('upload')}</span>Povucite ovdje PDF, Word, Excel ili sliku ponude – ili <label class="btn sm ghost" for="dropIn" style="display:inline-flex">odaberite datoteke</label><input type="file" id="dropIn" multiple accept=".pdf,.doc,.docx,.xls,.xlsx,.xlsm,.ods,.csv,.txt,image/*" hidden></div>
  <div class="card"><div class="card-h"><h2>Izvođači</h2><span class="muted small">${list('izvodac').length} ponuda</span></div>${rows(list('izvodac'), 'izvodac')}</div>
  <div class="card"><div class="card-h"><h2>Trgovine – materijal</h2><span class="muted small">${list('trgovina').length} ponuda</span></div>${rows(list('trgovina'), 'trgovina')}</div>`;
  $$('[data-o]', el).forEach((r) => r.onclick = () => openEditor(r.dataset.o));
  $$('[data-new]', el).forEach((b) => b.onclick = () => openEditor(null, { type: b.dataset.new }));
  const dz = $('#dropZone', el);
  const take = (files) => { if (files?.length) askTypeFor([...files]); };
  dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('over'); };
  dz.ondragleave = () => dz.classList.remove('over');
  dz.ondrop = (e) => { e.preventDefault(); dz.classList.remove('over'); take(e.dataTransfer.files); };
  $('#dropIn', el).onchange = (e) => take(e.target.files);
}
export function askTypeFor(files) {
  openDialog(`<h2>Čija je ovo ponuda?</h2><p class="muted">${files.map((f) => esc(f.name)).join(', ')}</p>
   <div class="act"><button class="btn ghost" value="cancel">Odustani</button><button class="btn ghost" name="t" value="trgovina">Trgovina (materijal)</button><button class="btn" name="t" value="izvodac">Izvođač (radovi)</button></div>`, (fd, f, sub) => {
    openEditor(null, { type: sub?.value || 'izvodac', files });
  });
}

// ======================= UREĐIVANJE PONUDE =======================
let E = null; // radna kopija ponude
const texts = {}; // izvučeni tekst po datoteci (samo u memoriji)
let unmatched = [];
export async function openEditor(id, { type = 'izvodac', files = [] } = {}) {
  const o = id ? D().offers.find((x) => x.id === id) : null;
  E = o ? JSON.parse(JSON.stringify(o)) : { id: uid('o'), type, supplier: '', date: ds(today()), valid: '', variant: 'RM', vat: 'bez', discount: 0, delivery: 0, status: 'zaprimljeno', note: '', files: [], lines: [], _new: true };
  unmatched = [];
  location.hash = '#uredi';
  for (const f of files) await addFile(f, true);
  if (files.length) renderEditor($('#v-uredi'));
}
async function addFile(file, auto) {
  const meta = { id: uid('f'), name: file.name || 'ponuda', type: file.type || '', size: file.size, path: '', up: false };
  await fileLocalPut(meta.id, file).catch(() => {});
  E.files.push(meta);
  if (auto && !E.supplier) E.supplier = (file.name || '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/ponuda/i, '').trim();
  if (auto) await autoRead(meta, file, true);
}
async function getFile(meta) {
  let b = await fileLocalGet(meta.id);
  if (!b && meta.path && getGithubCfg()) { b = await fileDownload(getGithubCfg(), meta.path, meta.type); if (b) await fileLocalPut(meta.id, b); }
  if (b && !b.name) b = new File([b], meta.name, { type: meta.type || b.type });
  return b;
}
function setLines(lines, field = 'price', fileId = '') {
  let n = 0;
  for (const l of lines) {
    if (!l.ref || !(+l[field] > 0)) continue;
    const i = E.lines.findIndex((x) => x.ref === l.ref);
    const src = l.src || (l.name ? { find: String(l.name).split(/\s+/).slice(0, 4).join(' ') } : null);
    const v = { ref: l.ref, price: +l[field], note: l.note || '', ...(src && fileId ? { src: { ...src, file: fileId } } : {}) };
    if (i > -1) E.lines[i] = { ...E.lines[i], ...v }; else E.lines.push(v);
    n++;
  }
  return n;
}
async function autoRead(meta, file, quiet) {
  try {
    file = file || await getFile(meta); if (!file) return toast('Datoteka nije dostupna na ovom uređaju.');
    const k = kind(file);
    if (!['xlsx', 'pdf', 'docx', 'text'].includes(k)) { if (!quiet) toast(k === 'image' ? 'Slike čita samo Claude (Postavke → Claude API) ili ručni unos.' : 'Ovu vrstu datoteke ne mogu pročitati – otvorite je i upišite cijene.'); return; }
    const ex = await extract(file); texts[meta.id] = ex.text;
    let lines = [];
    if (E.type === 'trgovina') lines = k === 'xlsx' ? matchShopRows(ex.rows, D().materials) : [];
    else lines = k === 'xlsx' ? matchOfferRows(ex.rows, D().items) : matchOfferText(ex.text, D().items, ex.linePages);
    const n = setLines(lines, 'price', meta.id);
    if (/bez\s+pdv/i.test(ex.text)) E.vat = 'bez'; else if (/nije\s+u\s+sustavu\s+pdv|čl\.?\s*90/i.test(ex.text)) E.vat = 'nije'; else if (/s\s+pdv|uključ\w*\s+pdv/i.test(ex.text) && !n) E.vat = 's';
    toast(n ? `Pročitano ${n} cijena iz „${esc(meta.name)}”. Provjerite ih prije spremanja.` : `U „${esc(meta.name)}” nisam automatski našao cijene. ${getClaudeCfg()?.key ? 'Pokušajte „Pročitaj s Claudeom” ili ' : ''}upišite ih ručno (tekst datoteke je ispod).`, 6000);
  } catch (e) { toast('Čitanje nije uspjelo: ' + esc(e.message), 6000); }
  if (!quiet) renderEditor($('#v-uredi'));
}
async function claudeRead(meta) {
  const btn = $(`[data-ai="${meta.id}"]`); if (btn) { btn.disabled = true; btn.textContent = 'Claude čita…'; }
  try {
    const file = await getFile(meta); const ex = await extract(file).catch(() => ({ text: '' })); texts[meta.id] = ex.text || texts[meta.id] || '';
    const r = await readWithClaude(file, ex, { type: E.type, items: D().items, materials: D().materials });
    if (!r.is_offer) toast('Claude kaže da ovo ne izgleda kao ponuda.', 5000);
    if (r.supplier && (!E.supplier || E._new)) E.supplier = r.supplier;
    if (/^\d{4}-\d{2}-\d{2}$/.test(r.date)) E.date = r.date;
    if (/^\d{4}-\d{2}-\d{2}$/.test(r.valid_until)) E.valid = r.valid_until;
    if (r.vat && r.vat !== 'nepoznato') E.vat = r.vat;
    if (r.delivery) E.delivery = r.delivery;
    if (r.discount_pct) E.discount = r.discount_pct;
    if (r.variant === 'R') E.variant = 'R'; else if (r.variant === 'RM') E.variant = 'RM';
    const n = setLines(r.lines, 'price', meta.id);
    unmatched = r.lines.filter((l) => !l.ref && +l.price > 0);
    let msg = `Claude je pročitao ${n} cijena.`;
    const rLines = r.lines.filter((l) => l.ref && +l.price_r > 0);
    if (E.type !== 'trgovina' && rLines.length) {
      E.variant = 'RM';
      const twin = { ...JSON.parse(JSON.stringify(E)), id: uid('o'), variant: 'R', lines: rLines.map((l) => ({ ref: l.ref, price: +l.price_r, note: '', src: { find: String(l.name).split(/\s+/).slice(0, 4).join(' '), file: meta.id } })), u: Date.now() };
      delete twin._new; upsert('offers', twin);
      msg += ` Ponuda ima i varijantu „samo rad” (${rLines.length} cijena) – spremljena je kao zasebna ponuda.`;
    }
    if (r.notes) msg += ' Napomena: ' + esc(r.notes);
    toast(msg, 8000);
  } catch (e) { toast(esc(e.message), 6000); }
  renderEditor($('#v-uredi'));
}

export function renderEditor(el) {
  if (!E) { el.innerHTML = '<div class="empty">Odaberite ponudu u popisu ponuda.</div>'; return; }
  const ctx = makeCtx(D());
  const isShop = E.type === 'trgovina';
  const have = new Map(E.lines.map((l) => [l.ref, l]));
  const fac = (E.vat === 'bez' ? ctx.pdv : 1) * (1 - (+E.discount || 0) / 100);
  const ai = !!getClaudeCfg()?.key;
  const contacts = D().contacts.map((c) => c.name).filter(Boolean);
  const suppliers = [...new Set([...contacts, ...D().offers.map((o) => o.supplier).filter(Boolean)])];
  el.innerHTML = `
  <div class="head"><div><h1>${E._new ? 'Nova ponuda' : 'Ponuda'} ${isShop ? 'trgovine' : 'izvođača'}</h1><p>${isShop ? 'Upišite jedinične cijene materijala u jedinici s popisa.' : 'Upišite jedinične cijene kako piše u ponudi. Usporedba ih sama preračuna na iznos s PDV-om.'}</p></div>
   <div class="acts"><a class="btn ghost" href="#ponude">${icon('left')} Ponude</a></div></div>
  <div class="card"><div class="form">
    <label>Ponuditelj<input id="eSup" list="supList" value="${esc(E.supplier)}" placeholder="naziv tvrtke ili obrta"><datalist id="supList">${suppliers.map((s) => `<option value="${esc(s)}">`).join('')}</datalist></label>
    <label>Datum ponude<input type="date" id="eDate" value="${esc(E.date)}"></label>
    <label>Vrijedi do<input type="date" id="eValid" value="${esc(E.valid)}"></label>
    ${isShop ? '' : `<label>Varijanta<select id="eVar">${Object.entries(VARIANTS).map(([k, v]) => `<option value="${k}" ${E.variant === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>`}
    <label>Cijene u ponudi<select id="eVat">${Object.entries(VAT).map(([k, v]) => `<option value="${k}" ${E.vat === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
    <label>Popust na sve (%)<input id="eDisc" inputmode="decimal" value="${esc(E.discount || '')}"></label>
    ${isShop ? `<label>Dostava (€, kako piše)<input id="eDel" inputmode="decimal" value="${esc(E.delivery || '')}"></label>` : ''}
    <label>Status<select id="eStat">${['zaprimljeno', 'prihvaćeno', 'odbijeno'].map((s) => `<option ${E.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
    <label class="full">Bilješke<input id="eNote" value="${esc(E.note || '')}" placeholder="rok izvođenja, uvjeti plaćanja, što nije uključeno…"></label>
  </div></div>

  <div class="card"><div class="card-h"><h2>Datoteke ponude</h2><div class="acts"><label class="btn sm ghost" for="eFile">${icon('upload')} Dodaj datoteku</label><label class="btn sm ghost" for="eCam">${icon('camera')} Uslikaj</label></div></div>
   <input type="file" id="eFile" multiple accept=".pdf,.doc,.docx,.xls,.xlsx,.xlsm,.ods,.csv,.txt,image/*" hidden><input type="file" id="eCam" accept="image/*" capture="environment" hidden>
   <div class="files">${E.files.map((f) => `<div class="file"><span>${icon('clip')} ${esc(f.name)}</span><span class="src">${Math.round((f.size || 0) / 1024)} kB${f.up ? ' · na GitHubu' : ''}</span>
     <button class="btn sm ghost" data-open="${f.id}">Otvori</button><button class="btn sm ghost" data-read="${f.id}">Pročitaj cijene</button>${ai ? `<button class="btn sm ghost" data-ai="${f.id}">Pročitaj s Claudeom</button>` : ''}<button class="btn sm danger" data-del="${f.id}" aria-label="Ukloni">${icon('x')}</button></div>`).join('') || '<span class="muted small">Nema datoteka. PDF, Word, Excel ili fotografija ponude.</span>'}</div>
   ${!ai ? '<p class="src">Excel (vraćen tenderski troškovnik) i PDF/Word ispunjenog troškovnika čitaju se automatski. Za skenirane ponude, fotografije i slobodne formate uključite Claude u Postavkama.</p>' : ''}
   ${Object.keys(texts).filter((k) => E.files.some((f) => f.id === k) && texts[k]).map((k) => `<details style="margin-top:10px"><summary>Tekst iz „${esc(E.files.find((f) => f.id === k).name)}”</summary><pre class="text">${esc(texts[k])}</pre></details>`).join('')}
  </div>

  ${unmatched.length ? `<div class="card"><h2>Stavke ponude bez para (${unmatched.length})</h2><p class="muted small">Claude ih nije mogao povezati ${isShop ? 's materijalom' : 'sa stavkom troškovnika'}.</p><div class="scroll"><table><tbody>${unmatched.map((l, i) => `<tr><td>${esc(l.name)}</td><td>${esc(l.jm)}</td><td class="n">${qty(l.kol)}</td><td class="n">${eur2(l.price)}</td><td>${isShop ? `<button class="btn sm ghost" data-addmat="${i}">Dodaj u materijal</button>` : ''}</td></tr>`).join('')}</tbody></table></div></div>` : ''}

  <div class="card"><div class="card-h"><h2>${isShop ? 'Cijene materijala' : 'Cijene po stavkama'}</h2><span class="muted small" id="eCount"></span></div>
  ${isShop ? shopLinesHtml(ctx, have, fac) : contractorLinesHtml(ctx, have, fac)}
  </div>
  <div class="acts" style="position:sticky;bottom:${innerWidth < 860 ? '84px' : '12px'};background:var(--bg);padding:10px 0">
    <button class="btn" id="eSave">Spremi ponudu</button>
    ${!isShop && !E._new ? '<button class="btn ghost" id="eTwin">Dodaj drugu varijantu istog izvođača</button>' : ''}
    ${!E._new ? '<button class="btn danger" id="eDelO">Obriši ponudu</button>' : ''}
  </div>`;

  const bind = (id, key, num) => { const x = $(id, el); if (x) x.onchange = () => { E[key] = num ? parseNum(x.value) || 0 : x.value; if (['vat', 'discount'].includes(key)) renderEditor(el); }; };
  bind('#eSup', 'supplier'); bind('#eDate', 'date'); bind('#eValid', 'valid'); bind('#eVar', 'variant'); bind('#eVat', 'vat'); bind('#eDisc', 'discount', 1); bind('#eDel', 'delivery', 1); bind('#eStat', 'status'); bind('#eNote', 'note');
  $$('[data-p]', el).forEach((inp) => inp.oninput = () => {
    const ref = inp.dataset.p; const v = parseNum(inp.value); const i = E.lines.findIndex((l) => l.ref === ref);
    if (v > 0) { if (i > -1) E.lines[i].price = v; else E.lines.push({ ref, price: v }); } else if (i > -1) E.lines.splice(i, 1);
    const cell = $(`[data-dev="${ref}"]`, el); if (cell) { const r = +inp.dataset.ref; const d = v > 0 && r ? (v * fac / r - 1) * 100 : null; cell.textContent = pct(d); cell.className = 'n small ' + devCls(d); }
    count();
  });
  const count = () => { const c = $('#eCount', el); if (c) c.textContent = `${E.lines.filter((l) => +l.price > 0).length} cijena upisano`; };
  count();
  $$('[data-secopen]', el).forEach((d) => d.ontoggle = () => {});
  $('#eFile', el).onchange = async (e) => { for (const f of e.target.files) await addFile(f, true); renderEditor(el); };
  $('#eCam', el).onchange = async (e) => { for (const f of e.target.files) await addFile(f, false); renderEditor(el); if (ai) claudeRead(E.files[E.files.length - 1]); };
  $$('[data-open]', el).forEach((b) => b.onclick = async () => { const f = E.files.find((x) => x.id === b.dataset.open); const blob = await getFile(f); if (!blob) return toast('Datoteka nije dostupna.'); const u = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = u; a.target = '_blank'; if (!/pdf|image/.test(blob.type)) a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 60000); });
  $$('[data-read]', el).forEach((b) => b.onclick = () => autoRead(E.files.find((x) => x.id === b.dataset.read)));
  $$('[data-ai]', el).forEach((b) => b.onclick = () => claudeRead(E.files.find((x) => x.id === b.dataset.ai)));
  $$('[data-del]', el).forEach((b) => b.onclick = () => { E.files = E.files.filter((x) => x.id !== b.dataset.del); renderEditor(el); });
  $$('[data-addmat]', el).forEach((b) => b.onclick = () => {
    const l = unmatched[+b.dataset.addmat];
    const m = upsert('materials', { id: uid('m'), name: l.name, jm: l.jm || 'kom', kol: l.kol || 1, stavka: '', faza: '', lead: 7, orderDate: '', status: 'treba naručiti', supplier: '', est: null, src: 'RUČNO', note: '' });
    E.lines.push({ ref: m.id, price: +l.price }); unmatched.splice(+b.dataset.addmat, 1); renderEditor(el);
  });
  $('#eSave', el).onclick = () => saveEditor();
  bindSrc(el);
  $('#eTwin', el) && ($('#eTwin', el).onclick = () => {
    const twin = { ...JSON.parse(JSON.stringify(E)), id: uid('o'), variant: E.variant === 'R' ? 'RM' : 'R', lines: [], _new: true };
    E = twin; renderEditor(el); toast('Upišite cijene druge varijante (ili dodajte njezinu datoteku).');
  });
  $('#eDelO', el) && ($('#eDelO', el).onclick = () => openDialog(`<h2>Obrisati ponudu?</h2><p>${esc(offerName(E))}</p><div class="act"><button class="btn ghost" value="cancel">Odustani</button><button class="btn danger">Obriši</button></div>`, () => { remove('offers', E.id); E = null; location.hash = '#ponude'; }));
}
function contractorLinesHtml(ctx, have, fac) {
  const secsWith = new Set(E.lines.map((l) => ctx.items.get(l.ref)?.sec));
  return D().secs.map((s) => {
    const its = D().items.filter((i) => i.sec === s.id); const n = its.filter((i) => have.has(i.id)).length;
    return `<details ${secsWith.has(s.id) || !E.lines.length && D().secs.indexOf(s) === 0 ? 'open' : ''} style="margin:6px 0"><summary>${esc(secLabel(s))} <span class="muted small">${n ? `· ${n}/${its.length} cijena` : ''}</span></summary>
    <div class="scroll"><table class="stack" style="margin-top:6px"><thead><tr><th>Stavka</th><th>Jed.</th><th class="n">Kol.</th><th class="n">Referenca</th><th class="n">Cijena u ponudi</th><th class="n">Razlika</th></tr></thead><tbody>
    ${its.map((i) => { const l = have.get(i.id); const r = refUnit(ctx, i); const d = l && r ? (l.price * fac / r - 1) * 100 : null;
      return `<tr><td><div class="opis" title="${esc(i.opis)}">${esc(i.rb)} ${esc(itemTitle(i))}</div></td><td>${esc(i.jm)}</td><td class="n">${qty(i.kol)}</td><td class="n">${eur2(i.ref)}<div class="src">bez PDV-a</div></td>
      <td class="n"><input class="price-in" data-p="${i.id}" data-ref="${r || ''}" inputmode="decimal" value="${l ? esc(String(l.price).replace('.', ',')) : ''}" aria-label="Cijena za ${esc(i.rb)}"></td><td class="n small ${devCls(d)}" data-dev="${i.id}">${pct(d)}${l?.src?.file ? ` <button type="button" class="btn sm ghost" data-src='${esc(JSON.stringify({ ...l.src, offer: E.id }))}' title="Prikaži u ponudi">${icon('file')}</button>` : ''}</td></tr>`; }).join('')}
    </tbody></table></div></details>`;
  }).join('');
}
function shopLinesHtml(ctx, have, fac) {
  const mats = [...D().materials].sort((a, b) => (have.has(b.id) - have.has(a.id)) || a.name.localeCompare(b.name, 'hr'));
  return `<div class="scroll"><table class="stack"><thead><tr><th>Materijal</th><th>Jed.</th><th class="n">Potrebno</th><th class="n">Najbolje drugdje</th><th class="n">Cijena u ponudi</th></tr></thead><tbody>
  ${mats.map((m) => { const l = have.get(m.id); const other = ctx.shops.filter((o) => o.id !== E.id).map((o) => offerUnit(ctx, o, m.id)).filter((x) => x != null);
    return `<tr><td>${esc(m.name)}<div class="src">${esc(phaseName(m.faza))}</div></td><td>${esc(m.jm)}</td><td class="n">${qty(m.kol)}</td><td class="n">${other.length ? eur2(Math.min(...other)) : ''}</td>
    <td class="n"><input class="price-in" data-p="${m.id}" inputmode="decimal" value="${l ? esc(String(l.price).replace('.', ',')) : ''}" aria-label="Cijena za ${esc(m.name)}">${l?.src?.file ? ` <button type="button" class="btn sm ghost" data-src='${esc(JSON.stringify({ ...l.src, offer: E.id }))}' title="Prikaži u ponudi">${icon('file')}</button>` : ''}</td></tr>`; }).join('')}
  </tbody></table></div>`;
}
async function saveEditor() {
  if (!E.supplier.trim()) { toast('Upišite naziv ponuditelja.'); $('#eSup')?.focus(); return; }
  const o = { ...E }; delete o._new;
  o.lines = o.lines.filter((l) => +l.price > 0);
  upsert('offers', o);
  if (o.supplier && !D().contacts.some((c) => (c.name || '').toLowerCase() === o.supplier.toLowerCase())) upsert('contacts', { id: uid('c'), name: o.supplier, role: o.type === 'trgovina' ? 'Trgovina' : 'Izvođač', phone: '', email: '', note: '' });
  E = null; location.hash = o.type === 'trgovina' ? '#ponude' : '#usporedba';
  toast('Ponuda spremljena.');
  const cfg = getGithubCfg();
  if (cfg) for (const f of o.files.filter((f) => !f.up)) {
    try { const blob = await fileLocalGet(f.id); if (!blob) continue; f.path = `ponude/${o.id}/${f.id}-${safeName(f.name)}`; await fileUpload(cfg, f.path, blob); f.up = true; upsert('offers', { ...o }); }
    catch (e) { toast('Datoteka nije poslana na GitHub: ' + esc(e.message), 5000); }
  }
}

// ======================= USPOREDBA =======================
let selSec = null;
export function renderUsporedba(el) {
  const ctx = makeCtx(D()); const all = overall(ctx);
  const withOffers = all.secs.filter((s) => s.opts.length);
  if (!selSec || !D().secs.some((s) => s.id === selSec)) selSec = (withOffers[0] || all.secs[0])?.sec.id;
  const cur = all.secs.find((s) => s.sec.id === selSec);
  el.innerHTML = `
  <div class="head"><div><h1>Usporedba ponuda</h1><p>Iznosi su s PDV-om. Za varijantu „samo rad” dodaje se vaš materijal po najboljoj ponudi trgovine ili vašoj procjeni.</p></div></div>
  <div class="kpis"><div class="kpi"><div class="l">Referentni troškovnik</div><div class="v">${eur(all.ref)}</div><div class="d">s PDV-om</div></div>
   <div class="kpi hi"><div class="l">Najpovoljnije prema ponudama</div><div class="v">${eur(all.best)}</div><div class="d">${all.covered} od ${all.secs.length} skupina riješeno; ostalo po troškovniku</div></div>
   <div class="kpi"><div class="l">Razlika prema referenci</div><div class="v ${all.best <= all.ref ? 'good' : 'bad'}">${eur(all.best - all.ref)}</div><div class="d">${pct((all.best / all.ref - 1) * 100)}</div></div>
   ${all.selfSave ? `<div class="kpi"><div class="l">Ušteda vlastitim radom</div><div class="v good">${eur(all.selfSave)}</div><div class="d">${all.selfUnknown ? `<span class="warn">privremeno: ${all.selfUnknown} stavki još nema cijenu materijala</span>` : `vaš trošak za te radove ${eur(all.selfMine)}`}</div></div>` : ''}</div>
  <div class="card"><h2>Po skupinama radova</h2><div class="scroll"><table class="stack"><thead><tr><th>Skupina</th><th class="n">Referenca</th><th class="n">Ponuda</th><th>Najpovoljnije</th><th class="n">Iznos</th><th class="n">Razlika</th></tr></thead><tbody>
   ${all.secs.map((s) => `<tr class="click ${s.sec.id === selSec ? 'sel' : ''}" data-s="${s.sec.id}"><td>${esc(secLabel(s.sec))}</td><td class="n">${eur(s.ref)}</td><td class="n">${s.opts.length || ''}</td>
     <td>${!s.ids.length ? '<span class="tag t-good">radim sam</span>' : s.best ? esc(offerName(s.best.offer)) : s.opts.length ? '<span class="warn small">nijedna potpuna</span>' : '<span class="muted small">nema ponuda</span>'}${s.ids.length && s.selfIds.length ? ` <span class="tag t-good">+ ${s.selfIds.length} radim sam</span>` : ''}</td><td class="n">${s.settled ? eur(s.planned) : ''}</td><td class="n ${s.settled ? devCls((s.planned / s.ref - 1) * 100) : ''}">${s.settled ? pct((s.planned / s.ref - 1) * 100) : ''}</td></tr>`).join('')}
  </tbody></table></div></div>
  ${cur ? sectionDetail(ctx, cur) : ''}`;
  $$('[data-s]', el).forEach((r) => r.onclick = () => { selSec = r.dataset.s; renderUsporedba(el); $('#secDetail', el)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  $$('[data-accept]', el).forEach((b) => b.onclick = () => acceptOffer(b.dataset.accept, cur));
  $$('[data-selfall]', el).forEach((b) => b.onclick = () => { const on = b.dataset.selfall === '1'; D().items.filter((i) => i.sec === cur.sec.id).forEach((i) => { i.self = on; i.u = Date.now(); }); save(); toast(on ? 'Označeno: cijelu skupinu radite sami.' : 'Skupina vraćena izvođačima.'); });
  $$('[data-selfone]', el).forEach((b) => b.onclick = () => { const it = D().items.find((i) => i.id === b.dataset.selfone); upsert('items', { ...it, self: true }); toast('Stavka označena: radite sami.'); });
  $$('#secDetail [data-item]', el).forEach((r) => r.onclick = () => editItem(r.dataset.item));
  $$('[data-edit]', el).forEach((b) => b.onclick = () => openEditor(b.dataset.edit));
  bindSrc(el);
}
function bindSrc(el) { $$('[data-src]', el).forEach((b) => b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); openDocAt(JSON.parse(b.dataset.src)); }); }
function sectionDetail(ctx, s) {
  const opts = s.opts; const ids = s.ids;
  let rec;
  if (!opts.length) rec = `<div class="note">Za ovu skupinu još nema ponuda. Pošaljite tenderski troškovnik izvođačima i unesite ponude.</div>`;
  else if (s.best) {
    const second = opts.filter((x) => x.complete && x !== s.best)[0];
    rec = `<div class="rec"><span class="muted small">Najpovoljnije za ${esc(s.sec.name.toLowerCase())}</span><b class="big">${esc(offerName(s.best.offer))} · ${eur(s.best.total)}</b>
      <span>${s.best.total <= s.ref ? `<span class="good">${eur(s.ref - s.best.total)} ispod reference</span>` : `<span class="bad">${eur(s.best.total - s.ref)} iznad reference</span>`} (${pct((s.best.total / s.ref - 1) * 100)})${second ? ` · ${eur(second.total - s.best.total)} jeftinije od sljedeće ponude (${esc(offerName(second.offer))})` : ''}${s.best.offer.variant === 'R' ? ` · uključuje vaš materijal ${eur(s.best.mat)}` : ''}</span>
      <div class="acts"><button class="btn sm" data-accept="${s.best.offer.id}">${s.best.offer.status === 'prihvaćeno' ? icon('check') + ' Prihvaćeno' : 'Prihvati ovu ponudu'}</button></div></div>`;
  } else {
    const c = opts[0];
    rec = `<div class="note">Nijedna ponuda nije potpuna. ${c.matUnknown ? `Za varijantu „samo rad” nedostaju cijene vašeg materijala (${c.matUnknown}×). U odjeljku Materijal unesite ponudu trgovine ili svoju procjenu; ako stavka nema materijal na popisu, dodajte ga ili u troškovniku označite da materijal daje izvođač.` : ''} Najniža uz dopunu nedostajućih stavki referentnim cijenama: <b>${esc(offerName(c.offer))}</b> ${eur(c.totalFilled)}.</div>`;
  }
  const ins = materialInsight(ctx, s.sec).map((x) => `<div class="note ${x.mine < x.implied ? 'good' : ''}"><b>${esc(x.supplier)}</b> za materijal u ${x.n} stavki računa ${eur(x.implied)} (razlika između dviju varijanti). Vaš materijal prema ponudama trgovina: ${eur(x.mine)}. ${x.mine < x.implied ? `Kupnjom materijala sami štedite oko ${eur(x.implied - x.mine)}.` : `Isplativije je da materijal nabavi izvođač (${eur(x.mine - x.implied)} jeftinije).`}</div>`).join('');
  const col = (o) => `<th class="n opt">${esc(o.offer.supplier)}<div class="src">${o.offer.variant === 'R' ? 'samo rad + moj mat.' : 'rad + materijal'}</div><div class="acts" style="justify-content:flex-end;margin-top:4px;gap:4px"><button class="btn sm ghost" data-edit="${o.offer.id}">Otvori</button><button class="btn sm ${o.offer.status === 'prihvaćeno' ? '' : 'ghost'}" data-accept="${o.offer.id}">${o.offer.status === 'prihvaćeno' ? icon('check') : 'Prihvati'}</button></div></th>`;
  const selfBlock = s.selfIds.length ? `<div class="card" style="background:var(--panel2)"><div class="card-h"><h3>Radim sam</h3><span class="good"><b>Ušteda ${eur(s.selfSave)}</b></span></div><div class="scroll"><table class="stack"><thead><tr><th>Stavka</th><th class="n">Izvođač bi naplatio</th><th class="n">Moj trošak</th><th class="n">Ušteda</th></tr></thead><tbody>
    ${s.selfs.map((x) => `<tr class="click" data-item="${x.it.id}"><td><div class="opis">${esc(x.it.rb)} ${esc(itemTitle(x.it))}</div></td><td class="n">${eur(x.alt.total)}<div class="src">${esc(x.alt.src)}</div></td><td class="n">${eur(x.mine)}${x.matUnknown ? '<div class="src warn">materijal bez cijene</div>' : '<div class="src">materijal' + (+x.it.selfCost ? ' + ostalo' : '') + '</div>'}</td><td class="n good"><b>${eur(x.save)}</b></td></tr>`).join('')}
    </tbody></table></div></div>` : '';
  return `<div class="card" id="secDetail"><div class="card-h"><h2>${esc(secLabel(s.sec))}</h2><div class="acts"><span class="muted small">referenca ${eur(s.ref)} s PDV-om</span>${s.ids.length ? `<button class="btn sm ghost" data-selfall="1">Radim sam cijelu skupinu</button>` : ''}${s.selfIds.length ? `<button class="btn sm ghost" data-selfall="0">Sve vrati izvođačima</button>` : ''}</div></div>
   ${selfBlock}${s.ids.length ? rec : ''}${ins}
   ${opts.length ? `<div class="scroll"><table class="cmp"><thead><tr><th>Stavka</th><th class="n">Kol.</th><th class="n">Referenca</th>${opts.map(col).join('')}</tr></thead><tbody>
   ${ids.map((id) => { const it = ctx.items.get(id); const rt = refTotal(ctx, it);
     const vals = opts.map((o) => { const u = offerUnit(ctx, o.offer, id); if (u == null) return null; let v = u * it.kol, mat = 0, unk = 0, noLink = false; if (o.offer.variant === 'R') { const mm = myMaterial(ctx, id); mat = mm.total; unk = mm.unknown; noLink = mm.noLink; v += mat; } return { v, u, mat, unk, noLink }; });
     const ok = vals.filter((x) => x && !x.unk).map((x) => x.v); const min = ok.length ? Math.min(...ok) : null;
     return `<tr><td><div class="opis" title="${esc(it.opis)}">${esc(it.rb)} ${esc(itemTitle(it))}</div><button type="button" class="linkbtn src" data-selfone="${it.id}">radim sam</button></td><td class="n">${qty(it.kol)} ${esc(it.jm)}</td><td class="n">${eur(rt)}</td>
     ${vals.map((x, k) => { if (!x) return '<td class="n miss">—</td>'; const src = ctx.lineMap.get(opts[k].offer.id)?.get(id)?.src; return `<td class="n ${x.v === min && ok.length > 1 ? 'best' : ''}">${src?.file ? `<button type="button" class="linkbtn" data-src='${esc(JSON.stringify({ ...src, offer: opts[k].offer.id }))}' title="Prikaži u ponudi">${eur(x.v)} ${icon('file', 'mute')}</button>` : eur(x.v)}${x.mat ? `<span class="dev muted">rad ${eur(x.v - x.mat)} + mat. ${eur(x.mat)}</span>` : ''}${x.unk ? `<span class="dev warn">${x.noLink ? '+ materijal nije povezan' : '+ materijal bez cijene'}</span>` : ''}<span class="dev ${devCls(rt ? (x.v / rt - 1) * 100 : null)}">${rt ? pct((x.v / rt - 1) * 100) : ''}</span></td>`; }).join('')}</tr>`; }).join('')}
   </tbody><tfoot>
     <tr><td>Ukupno ponuđeno</td><td></td><td class="n">${eur(s.ref)}</td>${opts.map((o) => `<td class="n">${eur(o.total)}</td>`).join('')}</tr>
     <tr><td class="small muted">Obuhvat</td><td></td><td></td>${opts.map((o) => `<td class="n small ${o.complete ? 'good' : 'warn'}">${o.priced}/${o.n}${o.matUnknown ? ` · ${o.matUnknown}× mat. ?` : ''}</td>`).join('')}</tr>
     <tr><td class="small muted">Uz referencu za nedostajuće</td><td></td><td></td>${opts.map((o) => `<td class="n small">${eur(o.totalFilled)}</td>`).join('')}</tr>
   </tfoot></table></div>` : ''}</div>`;
}
function acceptOffer(id, s) {
  const o = D().offers.find((x) => x.id === id); if (!o) return;
  const opt = s.opts.find((x) => x.offer.id === id);
  openDialog(`<h2>Prihvatiti ponudu?</h2><p><b>${esc(offerName(o))}</b> za ${esc(s.sec.name.toLowerCase())}: ${eur(opt.total)} s PDV-om.</p>
   <label style="display:flex;gap:8px;align-items:center;color:var(--fg)"><input type="checkbox" name="cost" checked style="width:auto;min-height:0"> Dodaj u troškove kao ugovoreno (neplaćeno)</label>
   <div class="act"><button class="btn ghost" value="cancel">Odustani</button><button class="btn">Prihvati</button></div>`, (fd) => {
    upsert('offers', { ...o, status: 'prihvaćeno' });
    if (fd.get('cost')) {
      const ph = ctx0Phase(s.ids);
      upsert('costs', { id: uid('k'), date: ds(today()), phase: ph, desc: `${s.sec.name.charAt(0) + s.sec.name.slice(1).toLowerCase()} – ${offerName(o)}`, cat: 'rad', supplier: o.supplier, amount: Math.round(opt.total * 100) / 100, paid: 'ne – ugovoreno', note: o.variant === 'R' ? 'Iznos uključuje i vaš materijal prema ponudama trgovina.' : '' });
    }
    toast('Ponuda prihvaćena.');
  });
}
const ctx0Phase = (ids) => { const c = {}; ids.forEach((id) => { const f = D().items.find((i) => i.id === id)?.faza; if (f) c[f] = (c[f] || 0) + 1; }); return Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0] || ''; };

// ======================= MATERIJAL =======================
const MAT_ST = ['treba naručiti', 'naručeno', 'isporučeno'];
let matTab = 'narudzbe', mF = { ph: '', st: '', q: '' };
export function orderDate(m) {
  if (m.orderDate) return pd(m.orderDate);
  const p = D().phases.find((x) => x.id === m.faza); if (!p?.start) return null;
  return new Date(pd(p.start).getTime() - (+m.lead || 0) * DAY);
}
export function urg(m) {
  if (m.status !== 'treba naručiti') return m.status === 'isporučeno' ? ['isporučeno', 't-done'] : ['naručeno', 't-run'];
  const d = orderDate(m); if (!d) return ['bez datuma', ''];
  const k = Math.round((d - today()) / DAY);
  if (k < 0) return ['kasni ' + -k + ' d', 't-late']; if (k <= 21) return ['za ' + k + ' d', 't-soon']; return ['za ' + k + ' d', ''];
}
export function renderMaterijal(el) {
  const ctx = makeCtx(D());
  const rows = D().materials.filter((m) => (!mF.ph || m.faza === mF.ph) && (!mF.st || m.status === mF.st) && (!mF.q || (m.name + ' ' + (m.note || '')).toLowerCase().includes(mF.q.toLowerCase())))
    .sort((a, b) => (orderDate(a) || 0) - (orderDate(b) || 0));
  const phOpts = `<option value="">Sve faze</option>` + [...D().phases].sort((a, b) => a.n - b.n).map((p) => `<option value="${p.id}" ${p.id === mF.ph ? 'selected' : ''}>${esc(p.n + '. ' + p.name)}</option>`).join('');
  let body;
  if (matTab === 'narudzbe') {
    body = `<p class="muted small">Datum narudžbe = početak faze − rok isporuke. Pomakom faze pomiču se i datumi. Oznaka izvora: STATIKA, TROŠKOVNIK, PROCJENA.</p>
    <div class="scroll"><table class="stack"><thead><tr><th>Materijal</th><th class="n">Količina</th><th>Naručiti</th><th>Status</th><th>Najbolja ponuda</th><th></th></tr></thead><tbody>
    ${rows.map((m) => { const u = urg(m); const b = bestShop(ctx, m); const nx = MAT_ST[(MAT_ST.indexOf(m.status) + 1) % 3];
      return `<tr class="click" data-m="${m.id}"><td><b>${esc(m.name)}</b> <span class="src">${esc(m.src || '')}</span><div class="src">${esc(phaseName(m.faza))}${m.note ? ' · ' + esc(m.note) : ''}</div></td><td class="n">${qty(m.kol)} ${esc(m.jm)}</td>
      <td>${orderDate(m) ? fd(ds(orderDate(m))) : '–'}<div class="src">rok ${esc(m.lead || 0)} d</div></td><td><span class="tag ${u[1]}">${esc(u[0])}</span></td>
      <td class="small">${b ? `${esc(b.offer.supplier)}<div class="src">${eur(b.total)} s PDV-om</div>` : m.est ? `<span class="muted">procjena ${eur(m.est)}</span>` : '<span class="muted">nema ponude</span>'}</td>
      <td><button class="btn sm ghost" data-next="${m.id}">${icon('right')} ${esc(nx)}</button></td></tr>`; }).join('')}
    </tbody></table></div>`;
  } else {
    const st = shopTable(ctx, rows);
    const covered = st.rows.filter((r) => r.min != null);
    const full = st.baskets.filter((b) => b.n === covered.length && covered.length).sort((a, b) => a.total - b.total);
    body = !st.shops.length ? '<div class="empty">Još nema ponuda trgovina. Izvezite upit (gumb gore), pošaljite ga trgovinama i unesite odgovore u Ponudama.</div>' : `
    <div class="grid"><div class="rec"><span class="muted small">Najjeftinija kombinacija (svaki materijal tamo gdje je najjeftiniji)</span><b class="big">${eur(st.split)}</b><span class="small">${covered.length} materijala · trgovine: ${st.usedShops.map((o) => esc(o.supplier)).join(', ')}${st.splitDelivery ? ` · dostava ${eur(st.splitDelivery)}` : ''}</span></div>
    <div class="rec"><span class="muted small">Sve u jednoj trgovini</span>${full.length ? `<b class="big">${esc(full[0].offer.supplier)} · ${eur(full[0].total)}</b><span class="small">${full.length > 1 ? `sljedeća: ${esc(full[1].offer.supplier)} ${eur(full[1].total)} · ` : ''}razlika prema kombinaciji ${eur(full[0].total - st.split)}</span>` : '<span class="small">Nijedna trgovina nije ponudila sve materijale s popisa.</span>'}</div></div>
    <div class="scroll"><table class="cmp"><thead><tr><th>Materijal</th><th class="n">Količina</th>${st.shops.map((o) => `<th class="n opt">${esc(o.supplier)}<div class="src">${VAT[o.vat] || ''}</div><button class="btn sm ghost" data-edit="${o.id}" style="margin-top:4px">Otvori</button></th>`).join('')}</tr></thead><tbody>
    ${st.rows.map((r) => `<tr><td>${esc(r.m.name)}</td><td class="n">${qty(r.m.kol)} ${esc(r.m.jm)}</td>${r.cells.map((c, j) => { if (!c) return '<td class="n miss">—</td>'; const src = ctx.lineMap.get(st.shops[j].id)?.get(r.m.id)?.src; return `<td class="n ${c.total === r.min && st.shops.length > 1 ? 'best' : ''}">${src?.file ? `<button type="button" class="linkbtn" data-src='${esc(JSON.stringify({ ...src, offer: st.shops[j].id }))}' title="Prikaži u ponudi">${eur(c.total)} ${icon('file', 'mute')}</button>` : eur(c.total)}<span class="dev muted">${eur2(c.unit)}/${esc(r.m.jm)}</span></td>`; }).join('')}</tr>`).join('')}
    </tbody><tfoot><tr><td>Dostava</td><td></td>${st.baskets.map((b) => `<td class="n">${b.delivery ? eur(b.delivery) : ''}</td>`).join('')}</tr>
    <tr><td>Ukupno</td><td></td>${st.baskets.map((b) => `<td class="n">${eur(b.total)}<span class="dev muted">${b.n} materijala</span></td>`).join('')}</tr></tfoot></table></div>`;
  }
  el.innerHTML = `
  <div class="head"><div><h1>Materijal</h1><p>Vlastita nabava: rokovi narudžbe i usporedba ponuda trgovina.</p></div>
   <div class="acts"><button class="btn ghost" id="mReq">${icon('download')} Upit za trgovine (Excel)</button><button class="btn" id="mNew">${icon('plus')} Materijal</button></div></div>
  <div class="chips" style="margin-bottom:12px"><button class="chip ${matTab === 'narudzbe' ? 'on' : ''}" data-tab="narudzbe">Narudžbe</button><button class="chip ${matTab === 'trgovine' ? 'on' : ''}" data-tab="trgovine">Usporedba trgovina</button></div>
  <div class="filters"><select id="mPh">${phOpts}</select><select id="mSt"><option value="">Svi statusi</option>${MAT_ST.map((s) => `<option ${s === mF.st ? 'selected' : ''}>${s}</option>`).join('')}</select><input type="search" id="mQ" placeholder="Traži…" value="${esc(mF.q)}"></div>
  <div class="card">${rows.length ? body : '<div class="empty">Nema materijala za ovaj filter.</div>'}</div>`;
  $$('[data-tab]', el).forEach((b) => b.onclick = () => { matTab = b.dataset.tab; renderMaterijal(el); });
  $('#mPh', el).onchange = (e) => { mF.ph = e.target.value; renderMaterijal(el); };
  $('#mSt', el).onchange = (e) => { mF.st = e.target.value; renderMaterijal(el); };
  $('#mQ', el).onchange = (e) => { mF.q = e.target.value; renderMaterijal(el); };
  $$('[data-m]', el).forEach((r) => r.onclick = (e) => { if (!e.target.closest('[data-next]')) editMaterial(r.dataset.m); });
  $$('[data-next]', el).forEach((b) => b.onclick = () => { const m = D().materials.find((x) => x.id === b.dataset.next); upsert('materials', { ...m, status: MAT_ST[(MAT_ST.indexOf(m.status) + 1) % 3] }); });
  $$('[data-edit]', el).forEach((b) => b.onclick = () => openEditor(b.dataset.edit));
  $('#mNew', el).onclick = () => editMaterial(null);
  $('#mReq', el).onclick = () => requestDialog(rows);
  bindSrc(el);
}
export function editMaterial(id) {
  const m = id ? D().materials.find((x) => x.id === id) : { id: uid('m'), name: '', jm: 'kom', kol: 1, stavka: '', faza: '', lead: 7, orderDate: '', status: 'treba naručiti', supplier: '', est: null, src: 'RUČNO', note: '' };
  const itemOpts = '<option value="">— nije vezano uz stavku —</option>' + D().secs.map((s) => `<optgroup label="${esc(secLabel(s))}">${D().items.filter((i) => i.sec === s.id).map((i) => `<option value="${i.id}" ${i.id === m.stavka ? 'selected' : ''}>${esc((i.rb + ' ' + itemTitle(i)).slice(0, 90))}</option>`).join('')}</optgroup>`).join('');
  const it = D().items.find((i) => i.id === m.stavka);
  const links = [...(m.links || []), ...(it ? itemLinks(it).map((l) => (l.row ? { ...l, label: `Troškovnik, stavka ${it.rb}` } : l)) : [])];
  const f = openDialog(`<h2>${id ? 'Materijal' : 'Novi materijal'}</h2><div class="acts">${linkButtons(links)}${id ? searchButton(m.name.split(/[ ,–(]/).filter(Boolean).slice(0, 3).join(' ')) : ''}</div><div class="form">
   <label class="full">Naziv<input name="name" required value="${esc(m.name)}"></label>
   <label>Količina<input name="kol" inputmode="decimal" value="${esc(m.kol)}"></label><label>Jedinica<input name="jm" value="${esc(m.jm)}"></label>
   <label class="full">Stavka troškovnika (za varijantu „samo rad”)<select name="stavka">${itemOpts}</select></label>
   <label>Faza<select name="faza"><option value="">—</option>${[...D().phases].sort((a, b) => a.n - b.n).map((p) => `<option value="${p.id}" ${p.id === m.faza ? 'selected' : ''}>${esc(p.n + '. ' + p.name)}</option>`).join('')}</select></label>
   <label>Rok isporuke (dana)<input name="lead" inputmode="numeric" value="${esc(m.lead)}"></label>
   <label>Datum narudžbe (prazno = automatski)<input type="date" name="orderDate" value="${esc(m.orderDate || '')}"></label>
   <label>Status<select name="status">${MAT_ST.map((s) => `<option ${s === m.status ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
   <label>Moja procjena ukupno s PDV-om (€)<input name="est" inputmode="decimal" value="${esc(m.est ?? '')}" placeholder="kad još nema ponude"></label>
   <label>Dobavljač<input name="supplier" value="${esc(m.supplier || '')}"></label>
   <label class="full">Bilješke<textarea name="note">${esc(m.note || '')}</textarea></label>${linkEditorHtml(m.links || [])}</div>
   <div class="act">${id ? '<button class="btn danger left" name="x" value="del">Obriši</button>' : ''}<button class="btn ghost" value="cancel">Odustani</button><button class="btn">Spremi</button></div>`, (fd, f, sub) => {
    if (sub?.value === 'del') { remove('materials', m.id); return; }
    const it = D().items.find((i) => i.id === fd.get('stavka'));
    upsert('materials', { ...m, name: fd.get('name'), kol: parseNum(fd.get('kol')) ?? 0, jm: fd.get('jm'), stavka: fd.get('stavka'), faza: fd.get('faza') || it?.faza || '', lead: parseNum(fd.get('lead')) || 0, orderDate: fd.get('orderDate'), status: fd.get('status'), est: parseNum(fd.get('est')), supplier: fd.get('supplier'), note: fd.get('note'), links: applyLinkEditor(fd, m.links || []) });
  });
  bindLinkButtons(f);
}
function requestDialog(rows) {
  openDialog(`<h2>Upit za ponudu trgovinama</h2><p class="muted small">Excel s popisom materijala i praznim stupcem za cijenu. Kad ga trgovina vrati ispunjenog, aplikacija ga čita automatski (šifre su u prvom stupcu).</p>
   <div style="max-height:46vh;overflow:auto;border:1px solid var(--line);border-radius:10px;padding:8px">${rows.map((m) => `<label style="display:flex;gap:8px;align-items:center;color:var(--fg);padding:4px 0"><input type="checkbox" name="m" value="${m.id}" ${m.status === 'treba naručiti' ? 'checked' : ''} style="width:auto;min-height:0"> ${esc(m.name)} <span class="muted small">${qty(m.kol)} ${esc(m.jm)}</span></label>`).join('')}</div>
   <div class="act"><button class="btn ghost" value="cancel">Odustani</button><button class="btn">Preuzmi Excel</button></div>`, (fd) => {
    const ids = fd.getAll('m'); const sel = D().materials.filter((m) => ids.includes(m.id));
    if (!sel.length) { toast('Odaberite barem jedan materijal.'); return false; }
    download(`Upit-za-ponudu-materijal-${ds(today())}.xlsx`, shopRequestXlsx(sel, D().settings.title || 'Rekonstrukcija kuće'));
  });
}
