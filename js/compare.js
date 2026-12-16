// Usporedba ponuda s referentnim troškovnikom.
// Svi iznosi u usporedbi su ono što stvarno plaćate (s PDV-om), da se ponude bez PDV-a,
// s PDV-om i ponude obrtnika izvan sustava PDV-a mogu pošteno usporediti.

export const VARIANTS = { RM: 'Rad + materijal izvođača', R: 'Samo rad (moj materijal)' };
export const VAT = { bez: 'cijene bez PDV-a', s: 'cijene s PDV-om', nije: 'nije u sustavu PDV-a' };

export function makeCtx(data) {
  const pdv = 1 + (+data.settings?.pdv || 25) / 100;
  const items = new Map(data.items.map((i) => [i.id, i]));
  const mats = new Map(data.materials.map((m) => [m.id, m]));
  const matsByItem = new Map();
  for (const m of data.materials) if (m.stavka) { if (!matsByItem.has(m.stavka)) matsByItem.set(m.stavka, []); matsByItem.get(m.stavka).push(m); }
  const live = data.offers.filter((o) => o.status !== 'odbijeno');
  const contractor = live.filter((o) => o.type !== 'trgovina');
  const shops = live.filter((o) => o.type === 'trgovina');
  const factor = (o) => (o.vat === 'bez' ? pdv : 1) * (1 - (+o.discount || 0) / 100);
  const lineMap = new Map(data.offers.map((o) => [o.id, new Map((o.lines || []).filter((l) => +l.price > 0).map((l) => [l.ref, l]))]));
  return { data, pdv, items, mats, matsByItem, contractor, shops, factor, lineMap };
}

export const refUnit = (ctx, it) => (it.ref != null ? it.ref * ctx.pdv : null);
export const refTotal = (ctx, it) => (it.ref != null ? it.ref * it.kol * ctx.pdv : 0);
export const offerUnit = (ctx, o, itemId) => { const l = ctx.lineMap.get(o.id)?.get(itemId); return l ? +l.price * ctx.factor(o) : null; };

// Najbolja cijena materijala iz ponuda trgovina (ukupno za potrebnu količinu, s PDV-om).
export function bestShop(ctx, m) {
  let best = null;
  for (const o of ctx.shops) {
    const u = offerUnit(ctx, o, m.id); if (u == null) continue;
    const t = u * (+m.kol || 0);
    if (!best || t < best.total) best = { offer: o, unit: u, total: t };
  }
  return best;
}
// Treba li za stavku kupiti materijal kad izvođač daje samo rad.
// Ručno: stavka.selfMat = true/false; inače procjena iz opisa (rušenje, demontaža, skela, montaža = bez materijala).
export function needsMat(it) {
  if (it.selfMat === true || it.selfMat === false) return it.selfMat;
  const t = (it.opis + ' ' + it.sub).toLowerCase();
  if (/^montaža/.test((it.sub || '').toLowerCase())) return false;
  if (/demont|rušenj|probijanj|skidanj|odvoz smeća|cijevne skele|privremene zaštite/.test(t)) return false;
  return /dobav|nabav|ugradb|ugradnj|izrada|polaganj|zidanj|oblaganj|izvedb|žbukanj|ličenj/.test(t);
}
// Trošak mog materijala za stavku troškovnika: trgovine → moja procjena → nepoznato.
export function myMaterial(ctx, itemId) {
  const ms = ctx.matsByItem.get(itemId) || [];
  if (!ms.length) { const nm = needsMat(ctx.items.get(itemId) || { opis: '', sub: '' }); return { total: 0, unknown: nm ? 1 : 0, parts: [], none: true, noLink: nm, fromShops: 0 }; }
  let total = 0, unknown = 0, fromShops = 0;
  const parts = ms.map((m) => {
    const b = bestShop(ctx, m);
    if (b) { total += b.total; fromShops++; return { m, total: b.total, src: b.offer.supplier }; }
    if (m.est != null && m.est !== '') { total += +m.est; return { m, total: +m.est, src: 'procjena' }; }
    unknown++; return { m, total: null, src: null };
  });
  return { total, unknown, parts, none: !ms.length, fromShops };
}

// Jedna opcija = jedna ponuda izvođača za jednu skupinu radova.
export function optionFor(ctx, o, itemIds) {
  let total = 0, priced = 0, gap = 0, matUnknown = 0, mat = 0;
  for (const id of itemIds) {
    const it = ctx.items.get(id); const u = offerUnit(ctx, o, id);
    if (u == null) { gap += refTotal(ctx, it); continue; }
    priced++; let v = u * it.kol;
    if (o.variant === 'R') { const mm = myMaterial(ctx, id); v += mm.total; mat += mm.total; matUnknown += mm.unknown; }
    total += v;
  }
  return { offer: o, total, priced, n: itemIds.length, gap, mat, matUnknown, complete: priced === itemIds.length && !matUnknown, totalFilled: total + gap };
}

// Stavka koju radite sami: koliko bi platili izvođaču (najpovoljnija ponuda, inače troškovnik) i koliko vas košta.
export function selfItem(ctx, id) {
  const it = ctx.items.get(id); const mm = myMaterial(ctx, id);
  const mine = mm.total + (+it.selfCost || 0);
  let alt = null;
  for (const o of ctx.contractor) {
    const u = offerUnit(ctx, o, id); if (u == null) continue;
    const v = o.variant === 'R' ? u * it.kol + mm.total : u * it.kol;
    if (o.variant === 'R' && mm.unknown) continue;
    if (!alt || v < alt.total) alt = { total: v, src: o.supplier + (o.variant === 'R' ? ' (rad) + vaš materijal' : '') };
  }
  if (!alt) alt = { total: refTotal(ctx, it), src: 'troškovnik' };
  return { it, mine, matUnknown: mm.unknown, alt, save: alt.total - mine };
}
export function sectionOptions(ctx, sec) {
  const all = ctx.data.items.filter((i) => i.sec === sec.id);
  const ids = all.filter((i) => !i.self).map((i) => i.id);
  const selfIds = all.filter((i) => i.self).map((i) => i.id);
  const ref = all.reduce((a, i) => a + refTotal(ctx, i), 0);
  const refRest = ids.reduce((a, id) => a + refTotal(ctx, ctx.items.get(id)), 0);
  const selfs = selfIds.map((id) => selfItem(ctx, id));
  const selfMine = selfs.reduce((a, x) => a + x.mine, 0), selfSave = selfs.reduce((a, x) => a + x.save, 0);
  const opts = ids.length ? ctx.contractor.filter((o) => ids.some((id) => ctx.lineMap.get(o.id)?.has(id))).map((o) => optionFor(ctx, o, ids)) : [];
  opts.sort((a, b) => a.totalFilled - b.totalFilled);
  const complete = opts.filter((x) => x.complete).sort((a, b) => a.total - b.total);
  const best = complete[0] || null;
  // ukupno za skupinu: najbolja ponuda za ostale stavke (ili troškovnik) + vaš trošak za stavke koje radite sami
  const planned = (ids.length ? (best ? best.total : refRest) : 0) + selfMine;
  return { sec, ids, selfIds, selfs, selfMine, selfSave, ref, refRest, opts, best, planned, settled: !ids.length || !!best, cheapestAny: opts[0] || null };
}

// Za svaku stavku: najniža cijena među svim ponudama (informativno – rijetko se radovi dijele po stavkama).
export function itemBest(ctx, itemId) {
  const it = ctx.items.get(itemId); let best = null;
  for (const o of ctx.contractor) {
    const u = offerUnit(ctx, o, itemId); if (u == null) continue;
    let v = u * it.kol, mat = 0;
    if (o.variant === 'R') { const mm = myMaterial(ctx, itemId); mat = mm.total; v += mat; if (mm.unknown) continue; }
    if (!best || v < best.total) best = { offer: o, total: v, unit: u, mat };
  }
  return best;
}

// Kad isti izvođač pošalje obje varijante: koliko on računa materijal u odnosu na vašu kupnju.
export function materialInsight(ctx, sec) {
  const ids = ctx.data.items.filter((i) => i.sec === sec.id).map((i) => i.id);
  const by = new Map();
  for (const o of ctx.contractor) { const k = (o.supplier || '').trim().toLowerCase(); if (!by.has(k)) by.set(k, {}); by.get(k)[o.variant] = o; }
  const out = [];
  for (const v of by.values()) {
    if (!v.RM || !v.R) continue;
    let implied = 0, mine = 0, n = 0;
    for (const id of ids) {
      const a = offerUnit(ctx, v.RM, id), b = offerUnit(ctx, v.R, id); if (a == null || b == null) continue;
      const mm = myMaterial(ctx, id); if (mm.unknown || mm.none) continue;
      const it = ctx.items.get(id); implied += (a - b) * it.kol; mine += mm.total; n++;
    }
    if (n) out.push({ supplier: v.RM.supplier, implied, mine, n });
  }
  return out;
}

export function shopTable(ctx, materials) {
  const shops = ctx.shops;
  const rows = materials.map((m) => {
    const cells = shops.map((o) => { const u = offerUnit(ctx, o, m.id); return u == null ? null : { unit: u, total: u * (+m.kol || 0) }; });
    const vals = cells.filter(Boolean).map((c) => c.total);
    const min = vals.length ? Math.min(...vals) : null;
    return { m, cells, min };
  });
  const baskets = shops.map((o, j) => {
    let total = 0, n = 0; rows.forEach((r) => { if (r.cells[j]) { total += r.cells[j].total; n++; } });
    const delivery = (+o.delivery || 0) * (o.vat === 'bez' ? ctx.pdv : 1);
    return { offer: o, total: total + delivery, goods: total, delivery, n };
  });
  // najjeftinija kombinacija: svaki materijal u trgovini s najnižom cijenom (+ dostava svake korištene trgovine)
  const used = new Set(); let split = 0, splitN = 0;
  rows.forEach((r) => { if (r.min == null) return; const j = r.cells.findIndex((c) => c && c.total === r.min); used.add(j); split += r.min; splitN++; });
  const splitDelivery = [...used].reduce((a, j) => a + baskets[j].delivery, 0);
  return { shops, rows, baskets, split: split + splitDelivery, splitN, splitDelivery, usedShops: [...used].map((j) => shops[j]) };
}

export function overall(ctx) {
  const secs = ctx.data.secs.map((s) => sectionOptions(ctx, s));
  let ref = 0, best = 0, covered = 0, selfSave = 0, selfMine = 0, selfUnknown = 0;
  for (const s of secs) { ref += s.ref; best += s.planned; if (s.settled) covered++; selfSave += s.selfSave; selfMine += s.selfMine; selfUnknown += s.selfs.filter((x) => x.matUnknown).length; }
  return { secs, ref, best, covered, selfSave, selfMine, selfUnknown };
}
