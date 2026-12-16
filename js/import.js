// Čitanje troškovnika i ponuda: Excel (.xlsx/.xls), PDF, Word (.docx), tekst i slike.
// Sve se čita na uređaju; samo opcionalno čitanje preko Claude API-ja šalje datoteku Anthropicu.
import { parseNum, normUnit } from './util.js';

// ---------- izvlačenje teksta ----------
let pdfjs;
export async function getPdf() {
  if (!pdfjs) {
    pdfjs = await import('../vendor/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf.worker.min.mjs', import.meta.url).href;
  }
  return pdfjs;
}
export async function pdfLines(buf) {
  const lib = await getPdf();
  const doc = await lib.getDocument({ data: buf, useSystemFonts: true }).promise;
  const out = []; out.pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    const rows = [];
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      const y = it.transform[5], x = it.transform[4];
      let r = rows.find((r) => Math.abs(r.y - y) < 2.5);
      if (!r) { r = { y, items: [] }; rows.push(r); }
      r.items.push({ x, s: it.str });
    }
    rows.sort((a, b) => b.y - a.y);
    for (const r of rows) { out.push(r.items.sort((a, b) => a.x - b.x).map((i) => i.s.trim()).join('  ').trim()); out.pages.push(p); }
  }
  return out;
}

export const kind = (f) => {
  const n = (f.name || '').toLowerCase();
  if (/\.(xlsx|xlsm|xls|ods|csv)$/.test(n)) return 'xlsx';
  if (/\.pdf$/.test(n) || f.type === 'application/pdf') return 'pdf';
  if (/\.docx$/.test(n)) return 'docx';
  if (/\.doc$/.test(n)) return 'doc';
  if (/^image\//.test(f.type) || /\.(jpe?g|png|webp|heic)$/.test(n)) return 'image';
  if (/\.(txt|eml|msg)$/.test(n) || /^text\//.test(f.type)) return 'text';
  return 'other';
};

// Vraća { kind, text, rows (za Excel: [[...ćelije]]), sheet }
export async function extract(file) {
  const k = kind(file);
  if (k === 'xlsx') {
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    let best = null;
    for (const name of wb.SheetNames) {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null, blankrows: true });
      if (!best || rows.length > best.rows.length) best = { name, rows };
    }
    const text = best.rows.map((r) => r.filter((c) => c != null && c !== '').join('  ')).filter(Boolean).join('\n');
    return { kind: k, rows: best.rows, sheet: best.name, text };
  }
  if (k === 'pdf') { const l = await pdfLines(await file.arrayBuffer()); return { kind: k, text: l.join('\n'), linePages: l.pages }; }
  if (k === 'docx') {
    const r = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() });
    // tablice iz Worda: svaki redak tablice u jedan redak teksta
    const dom = new DOMParser().parseFromString(r.value, 'text/html');
    dom.querySelectorAll('tr').forEach((tr) => { tr.replaceWith(dom.createTextNode('\n' + [...tr.children].map((td) => td.textContent.trim()).join('  ') + '\n')); });
    dom.querySelectorAll('p,li,h1,h2,h3,h4').forEach((p) => p.append('\n'));
    return { kind: k, text: dom.body.textContent.replace(/\n{3,}/g, '\n\n').trim() };
  }
  if (k === 'text') return { kind: k, text: await file.text() };
  return { kind: k, text: '' };
}

// ---------- referentni troškovnik iz Excela ----------
export function parseTroskovnik(rows) {
  const grps = {}, secs = [], items = [];
  let grp = 'A', sec = null, stv = null;
  const S = (v) => (v == null ? '' : typeof v === 'string' ? v.trim() : String(v));
  for (let i = 1; i < rows.length; i++) {
    const r = i + 1; const row = rows[i] || [];
    const A = S(row[0]), B = S(row[1]), C = S(row[2]);
    if (/REKAPITULACIJA/i.test(B)) break;
    if (A.startsWith('=') || /UKUPNO/i.test(B) || B.startsWith('=')) continue;
    if ((A === 'A' || A === 'B' || A === 'C' || A === 'D') && B) { grp = A; grps[A] = B; continue; }
    const up = B && B === B.toUpperCase() && /[A-ZČĆŽŠĐ]/.test(B);
    if (!C && up && A && /^\d+\.?$/.test(A)) { sec = { id: 's' + r, grp, rb: A.replace(/\.$/, ''), name: B.replace(/\s+/g, ' ') }; secs.push(sec); stv = null; continue; }
    if (!C && up && !A) continue;
    const q = parseNum(row[3]);
    if (C && q != null) {
      if (!sec) { sec = { id: 's0', grp, rb: '', name: 'Radovi' }; secs.push(sec); }
      let rb, opis, sub;
      if (A && B && B.length > 40) { rb = A; opis = B; sub = ''; } else { rb = stv?.rb || ''; opis = stv?.opis || ''; sub = B; }
      if (/^obračun/i.test(sub)) sub = '';
      items.push({ id: 'r' + r, row: r, sec: sec.id, rb, opis: opis.trim(), sub: sub.replace(/^[\s-]+|[\s-]+$/g, ''), jm: C, kol: q, ref: parseNum(row[4]) });
      continue;
    }
    if (B && A) { stv = { rb: A, opis: B }; continue; }
    if (B && stv) stv.opis += '\n' + B;
  }
  return { grps, secs, items };
}

// ---------- ponuda izvođača iz Excela (najčešće vraćen tenderski troškovnik) ----------
// Prvo se gleda isti redak kao u referentnom troškovniku; ako se ne poklapa, traži se redom po jedinici i količini.
export function matchOfferRows(rows, items) {
  // stupci: pronađi naslovni redak s "cijena"
  let cQ = 3, cP = 4, cT = 5, cU = 2;
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const r = (rows[i] || []).map((c) => String(c ?? '').toLowerCase());
    const p = r.findIndex((c) => /jedini.*cijen|cijena\/?jed|jed\.?\s*cij/.test(c));
    if (p > -1) {
      cP = p;
      const t = r.findIndex((c, j) => j !== p && /ukupno|iznos/.test(c)); if (t > -1) cT = t;
      const q = r.findIndex((c) => /količ|kol\./.test(c)); if (q > -1) cQ = q;
      const u = r.findIndex((c) => /jed.*mj|j\.?\s*mj/.test(c)); if (u > -1) cU = u;
      break;
    }
  }
  const lines = []; let ptr = 0;
  const priceAt = (row, kol) => {
    let p = parseNum(row[cP]); const t = parseNum(row[cT]);
    if ((p == null || p === 0) && t && kol) p = t / kol;
    return p;
  };
  for (const it of items) {
    let row = rows[it.row - 1];
    const ok = (r) => r && normUnit(r[cU]) === normUnit(it.jm) && Math.abs((parseNum(r[cQ]) ?? -1) - it.kol) <= Math.max(0.011, it.kol * 0.01);
    let idx = it.row - 1;
    if (!ok(row)) {
      idx = -1;
      for (let j = ptr; j < rows.length; j++) if (ok(rows[j])) { idx = j; break; }
      row = idx > -1 ? rows[idx] : null;
    }
    if (!row) continue;
    ptr = idx + 1;
    const p = priceAt(row, it.kol);
    if (p != null && p > 0) lines.push({ ref: it.id, price: +p.toFixed(4), src: { row: idx + 1 } });
  }
  return lines;
}

// ---------- ponuda iz teksta (PDF/Word) ----------
// Traži redom: jedinica mjere → količina iz troškovnika → jedinična cijena → (ukupno).
export function matchOfferText(text, items, linePages) {
  const NL = '\u2424';
  const tokLine = [];
  const toks = text.replace(/\u00a0/g, ' ').split('\n').flatMap((l, li) => { const t = [...l.split(/\s+/).filter(Boolean), NL]; t.forEach(() => tokLine.push(li)); return t; });
  const nums = toks.map((t) => (t === NL ? null : parseNum(t.replace(/€$/, ''))));
  const units = toks.map((t) => normUnit(t));
  const lines = []; let ptr = 0;
  for (const it of items) {
    const u = normUnit(it.jm); let hit = null;
    // prvo pojavljivanje jedinice + količine nakon prethodne stavke; prazna cijena ne pomiče se dalje od nje
    for (let i = ptr; i < toks.length && !hit; i++) {
      if (units[i] !== u) continue;
      for (const j of [i + 1, i + 2, i - 1]) {
        if (j < 0 || nums[j] == null || Math.abs(nums[j] - it.kol) > Math.max(0.011, it.kol * 0.01)) continue;
        const after = []; let pk = -1;
        for (let k = Math.max(i, j) + 1; k < toks.length && after.length < 3; k++) {
          if (toks[k] === NL) break;
          if (nums[k] != null) { after.push(nums[k]); if (pk < 0) pk = k; } else if (/[a-zčćžšđ]{2,}/i.test(toks[k]) && !/^(€|eur|kn)$/i.test(toks[k])) break;
        }
        let price = after[0] || 0;
        // ako je prvi broj zapravo ukupno (nema jedinične cijene), izračunaj je
        if (after.length === 1 && price && it.kol > 1 && Math.abs(price / it.kol - (it.ref || 0)) < Math.abs(price - (it.ref || 0)) * 0.5) price = price / it.kol;
        const a = Math.min(i, j), z = pk > 0 ? pk : Math.max(i, j);
        hit = { i: Math.max(i, j), price, src: { find: toks.slice(a, z + 1).join(' '), ...(linePages ? { page: linePages[tokLine[i]] } : {}) } };
        break;
      }
    }
    if (!hit) continue;
    ptr = hit.i + 1;
    if (hit.price > 0) lines.push({ ref: it.id, price: +hit.price.toFixed(4), src: hit.src });
  }
  return lines;
}

// ---------- ponuda trgovine iz Excela: upit koji je izvezla aplikacija (šifra materijala u stupcu A) ----------
export function matchShopRows(rows, materials) {
  const byId = new Map(materials.map((m) => [m.id, m]));
  let cP = 4, cT = 5;
  for (let i = 0; i < Math.min(rows.length, 12); i++) {
    const r = (rows[i] || []).map((c) => String(c ?? '').toLowerCase());
    const p = r.findIndex((c) => /cijen/.test(c) && !/ukup/.test(c)); if (p > -1) { cP = p; const t = r.findIndex((c) => /ukupno|iznos/.test(c)); if (t > -1) cT = t; break; }
  }
  const lines = [];
  for (const [ri, r] of rows.entries()) {
    const id = String(r?.[0] ?? '').trim(); const m = byId.get(id); if (!m) continue;
    let p = parseNum(r[cP]); const t = parseNum(r[cT]); const q = parseNum(r[3]) || m.kol;
    if ((!p) && t && q) p = t / q;
    if (p > 0) lines.push({ ref: id, price: +p.toFixed(4), note: r[cP + 2] ? String(r[cP + 2]) : '', src: { row: ri + 1 } });
  }
  return lines;
}

export function shopRequestXlsx(materials, title) {
  const aoa = [[`Upit za ponudu – ${title}`], [], ['Šifra', 'Materijal', 'Jed. mjere', 'Količina', 'Jedinična cijena (€)', 'Ukupno (€)', 'Napomena (proizvođač, rok isporuke…)']];
  materials.forEach((m, i) => { const r = aoa.length + 1; aoa.push([m.id, m.name, m.jm, m.kol, null, { f: `D${r}*E${r}` }, m.note || '']); });
  const last = aoa.length;
  aoa.push([], ['', 'UKUPNO', '', '', '', { f: `SUM(F4:F${last})` }], ['', 'Molimo navesti jesu li cijene s PDV-om, trošak dostave i rok valjanosti ponude.']);
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [{ wch: 8 }, { wch: 55 }, { wch: 10 }, { wch: 10 }, { wch: 18 }, { wch: 14 }, { wch: 40 }];
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Upit');
  return new Blob([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

// ---------- Claude API (opcionalno, vlastiti ključ) ----------
const CCFG = 'rekonstrukcija-claude';
export const getClaudeCfg = () => { try { return JSON.parse(localStorage.getItem(CCFG)) || null; } catch (e) { return null; } };
export const setClaudeCfg = (c) => (c ? localStorage.setItem(CCFG, JSON.stringify(c)) : localStorage.removeItem(CCFG));

async function fileB64(file) {
  const bytes = new Uint8Array(await file.arrayBuffer()); let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
async function imageB64(file, maxSide = 2000) {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.88).split(',')[1];
}

const LINE = (idDesc) => ({ type: 'object', properties: {
  ref: { type: 'string', description: idDesc }, name: { type: 'string', description: 'naziv stavke kako piše u ponudi' },
  jm: { type: 'string' }, kol: { type: 'number' },
  price: { type: 'number', description: 'jedinična cijena; 0 ako nije navedena' },
  price_r: { type: 'number', description: 'jedinična cijena SAMO RADA ako ponuda ima i tu varijantu u istom dokumentu, inače 0' },
  note: { type: 'string' } }, required: ['ref', 'name', 'jm', 'kol', 'price', 'price_r', 'note'], additionalProperties: false });
const SCHEMA = (idDesc) => ({ type: 'object', properties: {
  is_offer: { type: 'boolean' }, supplier: { type: 'string' }, date: { type: 'string', description: 'YYYY-MM-DD ili prazno' },
  valid_until: { type: 'string' }, vat: { type: 'string', enum: ['bez', 's', 'nije', 'nepoznato'], description: 'bez = cijene bez PDV-a; s = s PDV-om; nije = ponuditelj nije u sustavu PDV-a' },
  variant: { type: 'string', enum: ['RM', 'R', 'oba', 'nepoznato'], description: 'RM = rad i materijal ponuditelja; R = samo rad; oba = obje varijante u istom dokumentu' },
  delivery: { type: 'number', description: 'trošak dostave ako je naveden, inače 0' }, discount_pct: { type: 'number' }, total: { type: 'number' },
  lines: { type: 'array', items: LINE(idDesc) }, notes: { type: 'string' } },
  required: ['is_offer', 'supplier', 'date', 'valid_until', 'vat', 'variant', 'delivery', 'discount_pct', 'total', 'lines', 'notes'], additionalProperties: false });

export async function readWithClaude(file, extracted, { type, items, materials }) {
  const cfg = getClaudeCfg();
  if (!cfg?.key) throw new Error('Nema Claude API ključa. Upišite ga u Postavkama.');
  const list = type === 'trgovina'
    ? materials.map((m) => `${m.id} | ${m.name} | ${m.jm} | ${m.kol}`).join('\n')
    : items.map((i) => `${i.id} | ${(i.opis.split('\n')[0] || '').slice(0, 110)}${i.sub ? ' – ' + i.sub : ''} | ${i.jm} | ${i.kol}`).join('\n');
  const prompt = type === 'trgovina'
    ? `Ovo je ponuda trgovine građevinskim materijalom (Hrvatska, EUR). Pročitaj svaku stavku i poveži je s mojim popisom materijala (šifra | naziv | jed. mjere | potrebna količina):\n${list}\n\nZa svaku stavku ponude vrati ref = šifra iz popisa koja joj odgovara, ili prazno ako ne odgovara ničemu. price je jedinična cijena u jedinici mjere iz ponude; ako je jedinica drugačija od moje (npr. komad crijepa umjesto m²), preračunaj cijenu na MOJU jedinicu mjere i objasni u note. price_r je uvijek 0.`
    : `Ovo je ponuda izvođača građevinskih radova (Hrvatska, EUR), najčešće ispunjeni moj troškovnik. Moje stavke troškovnika (šifra | opis | jed. mjere | količina):\n${list}\n\nZa svaku stavku ponude vrati ref = šifra moje stavke kojoj odgovara (po opisu, jedinici i količini), ili prazno ako ne odgovara. price = jedinična cijena za rad i materijal ponuditelja ili jedina navedena cijena; ako dokument ima i zasebnu cijenu samo rada (moj materijal), stavi je u price_r. Ako je navedena samo ukupna cijena stavke, podijeli je s količinom. Ne izmišljaj cijene koje ne pišu.`;
  const k = kind(file); let block;
  if (k === 'pdf') block = { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: await fileB64(file) } };
  else if (k === 'image') block = { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: await imageB64(file) } };
  else block = { type: 'text', text: `Sadržaj datoteke ${file.name}:\n\n${(extracted?.text || '').slice(0, 150000)}` };
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': cfg.key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
    body: JSON.stringify({
      model: cfg.model || 'claude-sonnet-5-5', max_tokens: 16000,
      messages: [{ role: 'user', content: [block, { type: 'text', text: prompt }] }],
      output_config: { format: { type: 'json_schema', schema: SCHEMA(type === 'trgovina' ? 'šifra materijala (npr. m12) ili prazno' : 'šifra stavke troškovnika (npr. r147) ili prazno') } },
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) throw new Error('Claude API ključ nije ispravan.');
    if (res.status === 429) throw new Error('Previše zahtjeva – pokušajte za minutu.');
    throw new Error(`Claude API (${res.status}): ${body?.error?.message || res.statusText}`);
  }
  return JSON.parse((body.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(''));
}

export async function testClaude(cfg) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': cfg.key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
    body: JSON.stringify({ model: cfg.model || 'claude-sonnet-5-5', max_tokens: 20, messages: [{ role: 'user', content: 'Odgovori samo: OK' }] }),
  });
  const b = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(b?.error?.message || `HTTP ${res.status}`);
  return true;
}
