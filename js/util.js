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
