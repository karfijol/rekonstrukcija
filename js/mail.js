// Poziv i e-pošta kontaktu, s prilozima iz aplikacije.
// Preglednik ne može sam poslati e-poštu s prilozima, pa:
//  - na računalu se preuzima gotova poruka (.eml) koja se otvara kao nova poruka u Outlooku ili Thunderbirdu,
//  - na mobitelu se otvara izbornik „Podijeli” (Gmail, Outlook…) s prilozima,
//  - bez priloga otvara se program za e-poštu s upisanim primateljem.
import { $, $$, esc, toast, download, ds, today } from './util.js';
import { S } from './state.js';
import { allSources, resolveLink } from './docs.js';
import { shopRequestXlsx } from './import.js';
import { icon } from './icons.js';

const D = () => S.data;
export const telHref = (p) => 'tel:' + String(p || '').replace(/[^\d+]/g, '');
const mobile = () => matchMedia('(pointer: coarse)').matches;

function templates() {
  const t = D().settings.title || 'rekonstrukcija kuće';
  return {
    prazno: { subject: '', body: '' },
    izvodac: { subject: `Upit za ponudu – rekonstrukcija kuće, ${t}`, body: `Poštovani,\n\nmolim Vas ponudu za radove prema troškovniku u prilogu (rekonstrukcija obiteljske kuće, ${t}).\n\nMolim dvije varijante ponude:\n1. rad i Vaš materijal,\n2. samo rad, uz materijal koji nabavljam sam.\n\nJedinične cijene upišite u priloženi troškovnik i navedite jesu li cijene s PDV-om, okvirni rok izvođenja i rok valjanosti ponude.\n\nLijep pozdrav,\n` },
    trgovina: { subject: `Upit za ponudu materijala – ${t}`, body: `Poštovani,\n\nmolim ponudu za materijal s popisa u prilogu. Cijene možete upisati izravno u tablicu (stupac „Jedinična cijena”).\n\nMolim navedite jesu li cijene s PDV-om, trošak dostave na adresu ${t} i rok isporuke.\n\nLijep pozdrav,\n` },
    ponuda: { subject: `Vaša ponuda – ${t}`, body: `Poštovani,\n\nzahvaljujem na ponudi. \n\nLijep pozdrav,\n` },
  };
}

export function composeMail(contact) {
  const srcs = allSources();
  const tender = (D().docs || []).find((d) => d.role === 'tender');
  let dlg = $('#mail'); if (!dlg) { dlg = document.createElement('dialog'); dlg.id = 'mail'; document.body.appendChild(dlg); }
  dlg.className = 'wide';
  dlg.innerHTML = `<form class="dlg-f" id="mailF"><h2>E-pošta: ${esc(contact.name || contact.email)}</h2>
   <div class="form"><label>Primatelj<input name="to" type="email" value="${esc(contact.email || '')}" required></label>
    <label>Predložak<select name="tpl"><option value="prazno">prazno</option><option value="izvodac" ${/izvo|krov|stol|instal|limar|keram|zidar/i.test(contact.role) ? 'selected' : ''}>upit za ponudu izvođaču</option><option value="trgovina" ${/trgov/i.test(contact.role) ? 'selected' : ''}>upit za ponudu trgovini</option><option value="ponuda">odgovor na ponudu</option></select></label>
    <label class="full">Predmet<input name="subject"></label><label class="full">Poruka<textarea name="body" rows="9"></textarea></label></div>
   <fieldset style="border:1px solid var(--line);border-radius:12px;padding:10px 12px"><legend class="small muted">Prilozi</legend>
    <label class="chk" id="shopAtt" hidden><input type="checkbox" name="shopx" checked> Upit za trgovinu (Excel, materijal koji treba naručiti)</label>
    <div style="max-height:30vh;overflow:auto">${srcs.map((s, i) => `<label class="chk"><input type="checkbox" name="att" value="${i}" ${tender && s.link.doc === tender.id ? 'data-tender="1"' : ''}> ${esc(s.name)}</label>`).join('') || '<span class="muted small">U aplikaciji još nema dokumenata.</span>'}</div>
    <label class="small" style="margin-top:8px">Dodaj s uređaja<input type="file" name="dev" multiple></label></fieldset>
   <p class="src" id="mailHint">${mobile() ? 'Otvorit će se izbornik „Podijeli” – odaberite Gmail ili Outlook. Adresa primatelja kopira se u međuspremnik, zalijepite je u polje „Za”.' : 'Preuzet će se gotova poruka (.eml). Otvorite je i pojavit će se kao nova poruka u Outlooku ili Thunderbirdu, s primateljem i prilozima.'}</p>
   <div class="act"><button type="button" class="btn ghost" id="mailX">Odustani</button><button type="button" class="btn ghost" id="mailPlain">Bez priloga</button><button class="btn">${icon('send')} Pripremi poruku</button></div></form>`;
  dlg.showModal();
  const f = $('#mailF', dlg);
  const tpl = () => { const t = templates()[f.tpl.value]; f.subject.value = t.subject; f.body.value = t.body; $('#shopAtt', dlg).hidden = f.tpl.value !== 'trgovina'; $$('[data-tender]', dlg).forEach((c) => { c.checked = f.tpl.value === 'izvodac'; }); };
  f.tpl.onchange = tpl; tpl();
  $('#mailX', dlg).onclick = () => dlg.close();
  $('#mailPlain', dlg).onclick = () => { location.href = `mailto:${encodeURIComponent(f.to.value)}?subject=${encodeURIComponent(f.subject.value)}&body=${encodeURIComponent(f.body.value)}`; dlg.close(); };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const files = [];
    try {
      if (f.tpl.value === 'trgovina' && f.shopx.checked) {
        const mats = D().materials.filter((m) => m.status === 'treba naručiti');
        files.push(new File([shopRequestXlsx(mats, D().settings.title || 'Rekonstrukcija kuće')], `Upit-za-ponudu-materijal-${ds(today())}.xlsx`, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      }
      for (const c of $$('[name=att]:checked', f)) {
        const s = srcs[+c.value]; const r = await resolveLink(s.link); const b = r && await r.blob();
        if (!b) { toast(`Prilog nije dostupan: ${esc(s.name)}`); return; }
        files.push(new File([b], r.name, { type: b.type || r.type || 'application/octet-stream' }));
      }
      for (const x of f.dev.files) files.push(x);
    } catch (err) { toast('Prilozi nisu učitani: ' + esc(err.message)); return; }
    const msg = { to: f.to.value, subject: f.subject.value, body: f.body.value, files };
    if (!files.length) { location.href = `mailto:${encodeURIComponent(msg.to)}?subject=${encodeURIComponent(msg.subject)}&body=${encodeURIComponent(msg.body)}`; dlg.close(); return; }
    if (mobile() && navigator.canShare?.({ files })) {
      try { await navigator.clipboard.writeText(msg.to); } catch (err) {}
      try { await navigator.share({ files, title: msg.subject, text: msg.body }); dlg.close(); toast('Adresa primatelja je kopirana – zalijepite je u polje „Za”.', 6000); } catch (err) { if (err.name !== 'AbortError') toast('Dijeljenje nije uspjelo: ' + esc(err.message)); }
      return;
    }
    download(`Poruka-${(contact.name || 'kontakt').replace(/[^\wčćžšđ]+/gi, '-').slice(0, 30)}.eml`, await buildEml(msg));
    dlg.close(); toast('Poruka je preuzeta. Otvorite datoteku .eml – otvorit će se kao nova poruka za slanje.', 7000);
  };
}

const b64utf = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const hdr = (s) => /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64utf(s)}?=`;
async function b64file(file) {
  const bytes = new Uint8Array(await file.arrayBuffer()); let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/.{76}/g, '$&\r\n');
}
async function buildEml({ to, subject, body, files }) {
  const B = 'rk' + Math.random().toString(36).slice(2);
  const parts = [
    `To: ${to}`, `Subject: ${hdr(subject)}`, 'X-Unsent: 1', 'MIME-Version: 1.0', `Content-Type: multipart/mixed; boundary="${B}"`, '',
    `--${B}`, 'Content-Type: text/plain; charset="utf-8"', 'Content-Transfer-Encoding: base64', '', b64utf(body).replace(/.{76}/g, '$&\r\n'), '',
  ];
  for (const f of files) {
    parts.push(`--${B}`, `Content-Type: ${f.type || 'application/octet-stream'}; name="${hdr(f.name)}"`, 'Content-Transfer-Encoding: base64', `Content-Disposition: attachment; filename="${hdr(f.name)}"`, '', await b64file(f), '');
  }
  parts.push(`--${B}--`, '');
  return new Blob([parts.join('\r\n')], { type: 'message/rfc822' });
}
