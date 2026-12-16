// Zajedničke pomoćne funkcije.
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const uid = (p = '') => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
export const DAY = 864e5;

const nf0 = new Intl.NumberFormat('hr-HR', { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('hr-HR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const eur = (n) => (n == null || isNaN(n) ? '–' : nf0.format(Math.round(n)) + ' €');
export const eur2 = (n) => (n == null || isNaN(n) ? '–' : nf2.format(n) + ' €');
export const qty = (n) => (n == null || n === '' ? '' : new Intl.NumberFormat('hr-HR', { maximumFractionDigits: 2 }).format(n));
export const pct = (n) => (n == null || !isFinite(n) ? '' : (n > 0 ? '+' : '') + Math.round(n) + ' %');

// Datumi kao lokalni (bez UTC pomaka)
export const pd = (s) => { if (!s) return null; const [a, b, c] = String(s).split('-').map(Number); return a ? new Date(a, (b || 1) - 1, c || 1) : null; };
export const ds = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
export const fd = (s) => { const d = typeof s === 'string' ? pd(s) : s; return d ? `${d.getDate()}. ${d.getMonth() + 1}. ${d.getFullYear()}.` : '–'; };
export const today = () => pd(ds(new Date()));

// Broj iz hrvatskog ili engleskog zapisa: "1.234,56", "1234,56", "1,234.56", "12.5"
export function parseNum(s) {
  if (s == null) return null;
  if (typeof s === 'number') return isFinite(s) ? s : null;
  let t = String(s).replace(/[€\s ]|EUR|kn/gi, '').trim();
  if (!t) return null;
  if (!/^-?[\d.,]+$/.test(t)) return null;
  const lc = t.lastIndexOf(','), ld = t.lastIndexOf('.');
  if (lc > -1 && ld > -1) t = lc > ld ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  else if (lc > -1) t = (t.split(',').length > 2) ? t.replace(/,/g, '') : t.replace(',', '.');
  else if (ld > -1 && t.split('.').length > 2) t = t.replace(/\./g, '');
  else if (ld > -1 && /^\d{1,3}\.\d{3}$/.test(t)) t = t.replace('.', ''); // 1.234 = tisuću
  const n = parseFloat(t);
  return isFinite(n) ? n : null;
}

// Jedinice mjere u istom obliku: m2, m3, m', kom, kg, komplet
export function normUnit(u) {
  const s = String(u || '').toLowerCase().replace(/\s/g, '').replace(/\.$/, '').replace('²', '2').replace('³', '3').replace(/[’`´]/g, "'");
  if (/^m'?$|^m1$|^mʹ$|^dm$/.test(s)) return "m'";
  if (s === 'kpl' || s.startsWith('kompl')) return 'komplet';
  if (s.startsWith('kom')) return 'kom';
  return s;
}

let toastT;
export function toast(msg, ms = 3200) {
  let el = $('#toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.innerHTML = msg; el.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), ms);
}

// Modalni dijalog; vraća element forme. onSubmit(formData, form) vraća false da ostane otvoren.
export function openDialog(html, onSubmit, { wide = false } = {}) {
  let dlg = $('#dlg');
  if (!dlg) { dlg = document.createElement('dialog'); dlg.id = 'dlg'; document.body.appendChild(dlg); }
  dlg.className = wide ? 'wide' : '';
  dlg.innerHTML = `<form method="dialog" class="dlg-f">${html}</form>`;
  const f = dlg.querySelector('form');
  f.addEventListener('submit', async (e) => {
    if (e.submitter?.value === 'cancel') return;
    e.preventDefault();
    const r = onSubmit ? await onSubmit(new FormData(f), f, e.submitter) : true;
    if (r !== false) dlg.close();
  });
  f.querySelectorAll('[value=cancel]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); dlg.close(); }));
  dlg.showModal();
  return f;
}
export const closeDialog = () => $('#dlg')?.close();

export function download(name, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export const safeName = (s) => String(s || 'datoteka').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^\w.\- ]+/g, '').replace(/\s+/g, '-').slice(0, 80);

// ---------- pretraga: riječi bilo kojim redom, bez obzira na kvačice, × i razmake u dimenzijama ----------
export const nrmS = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase()
  .replace(/[×✕]/g, ' x ').replace(/(\d)\s*[x*]\s*(?=\d)/g, '$1x').replace(/(\d),(?=\d)/g, '$1.').replace(/\s+/g, ' ').trim();
export const searchTokens = (term) => nrmS(term).split(' ').filter((t) => t.length > 0);
// sve riječi moraju biti blizu jedna drugoj (unutar ~60 znakova), da „HEA 240” ne nađe „HEA 200 … 240,5”
export function matchTokens(text, toks, win = 60) {
  if (!toks.length) return false;
  const c = nrmS(text).replace(/ /g, '');
  if (!toks.every((t) => c.includes(t))) return false;
  if (toks.length === 1 || c.includes(toks.join(''))) return true;
  const occ = (t) => { const r = []; let i = -1; while ((i = c.indexOf(t, i + 1)) > -1) r.push(i); return r; };
  const [f, ...rest] = toks; const restOcc = rest.map(occ);
  return occ(f).some((p) => restOcc.every((list) => list.some((q) => Math.abs(q - p) <= win)));
}
// regularni izraz koji u izvornom tekstu nalazi riječ bez obzira na kvačice, × i razmake
const CH = { c: '[cčćCČĆ]', s: '[sšSŠ]', z: '[zžZŽ]', d: '[dđDĐ]' };
export function tokenRegex(tok) {
  let p = '';
  for (let i = 0; i < tok.length; i++) {
    const ch = tok[i], prev = tok[i - 1], next = tok[i + 1];
    if (ch === 'x' && /\d/.test(prev || '') && /\d/.test(next || '')) p += '\\s*[xX×*]\\s*';
    else if (ch === '.' && /\d/.test(prev || '') && /\d/.test(next || '')) p += '[.,]';
    else if (CH[ch]) p += CH[ch];
    else p += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (i < tok.length - 1 && !(ch === 'x' && /\d/.test(prev || ''))) p += '\\s?';
  }
  return new RegExp(p, 'gi');
}
// HTML s označenim riječima (tekst se escapea)
export function markTokens(text, toks) {
  const s = String(text ?? ''); if (!toks?.length) return esc(s);
  const ranges = [];
  for (const t of toks) { const re = tokenRegex(t); let m; while ((m = re.exec(s))) { if (!m[0].length) { re.lastIndex++; continue; } ranges.push([m.index, m.index + m[0].length]); } }
  ranges.sort((a, b) => a[0] - b[0]);
  let out = '', pos = 0;
  for (const [a, b] of ranges) { if (a < pos) continue; out += esc(s.slice(pos, a)) + '<mark>' + esc(s.slice(a, b)) + '</mark>'; pos = b; }
  return out + esc(s.slice(pos));
}
// isječak oko prve pronađene riječi
export function snippetTokens(text, toks, before = 50, after = 130) {
  const flat = String(text ?? '').replace(/\s+/g, ' ');
  let i = -1; for (const t of toks) { const m = tokenRegex(t).exec(flat); if (m && (i < 0 || m.index < i)) i = m.index; }
  if (i < 0) return markTokens(flat.slice(0, before + after), toks) + (flat.length > before + after ? '…' : '');
  const a = Math.max(0, i - before), z = Math.min(flat.length, i + after);
  return (a ? '…' : '') + markTokens(flat.slice(a, z), toks) + (z < flat.length ? '…' : '');
}
