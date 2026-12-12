// Unsere Rezepte – Familien-Rezept-App (PWA, ohne Build-Schritt)
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const app = $('#app');

const KATEGORIEN = ['Frühstück', 'Hauptgerichte', 'Salate & Suppen', 'Brot & Gebäck', 'Soßen & Dips', 'Snacks & Beilagen', 'Süßes'];
const EMOJI = { 'Frühstück': '🥞', 'Hauptgerichte': '🍽️', 'Salate & Suppen': '🥗', 'Brot & Gebäck': '🍞', 'Soßen & Dips': '🥣', 'Snacks & Beilagen': '🥕', 'Süßes': '🍫' };
const TAGS = ['High Protein', 'Vegetarisch', 'Airfryer', 'Schnell', 'Meal Prep'];
const BILD_STIL = 'Bright, airy overhead food photograph of {DISH}. Styled on a pale oak wooden table with a dusty-blue linen napkin and warm brown ceramic tableware, soft natural daylight from the side, clean minimal composition, a few fresh ingredients scattered around, shallow depth of field, photorealistic, appetizing, high detail, 4:3 format, no text, no hands, no logos.';

let R = [], Z = {};

// ---------- Speicher ----------
const store = {
  get(k, d) { try { const v = localStorage.getItem('rz.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { localStorage.setItem('rz.' + k, JSON.stringify(v)); }
};
const favs = () => new Set(store.get('favs', []));
function toggleFav(id) { const f = favs(); f.has(id) ? f.delete(id) : f.add(id); store.set('favs', [...f]); return f.has(id); }

// Bilder, die auf dem Gerät hinzugefügt wurden (IndexedDB)
const idb = (() => {
  let dbp;
  const open = () => dbp ??= new Promise((res, rej) => { const r = indexedDB.open('rezepte', 1); r.onupgradeneeded = () => r.result.createObjectStore('bilder'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction('bilder', mode); const q = fn(t.objectStore('bilder')); t.oncomplete = () => res(q?.result); t.onerror = () => rej(t.error); }); };
  return { get: k => tx('readonly', s => s.get(k)).catch(() => null), set: (k, v) => tx('readwrite', s => s.put(v, k)), del: k => tx('readwrite', s => s.delete(k)), keys: () => tx('readonly', s => s.getAllKeys()).catch(() => []) };
})();
let lokaleBilder = new Map();

// ---------- Zahlen & Einheiten ----------
const FR = [[0, ''], [0.25, '¼'], [1 / 3, '⅓'], [0.5, '½'], [2 / 3, '⅔'], [0.75, '¾'], [1, '']];
function bruch(x) {
  let w = Math.floor(x), r = x - w, best = FR[0];
  for (const f of FR) if (Math.abs(r - f[0]) < Math.abs(r - best[0])) best = f;
  if (best[0] === 1) { w += 1; best = FR[0]; }
  if (Math.abs(r - best[0]) > 0.09) return dez(x, 1);
  return (w ? w + (best[1] ? ' ' : '') : '') + (best[1] || (w ? '' : '0'));
}
const dez = (x, d = 1) => (Math.round(x * 10 ** d) / 10 ** d).toLocaleString('de-DE');
function rundeMasse(x) { // g / ml
  if (x < 2) return Math.max(0.5, Math.round(x * 2) / 2);
  if (x < 20) return Math.round(x);
  if (x < 100) return Math.round(x / 5) * 5;
  if (x < 500) return Math.round(x / 10) * 10;
  return Math.round(x / 25) * 25;
}
const gProEinheit = (l, ing = l.i) => {
  const z = Z[ing] || {}; const d = z.d || 1;
  switch (l.u) {
    case 'g': return 1; case 'ml': return d; case 'Stk': return z.pc || 0;
    case 'EL': return z.el || 15 * d; case 'TL': return z.tl || 5 * d; case 'Prise': return 0.4; default: return 0;
  }
};

// Eine Zutatenzeile für Faktor f und Modus berechnen
function zeile(l, f, { tm = false, veg = false } = {}) {
  const sw = veg && l.veg;
  const ing = sw && l.veg.i ? l.veg.i : l.i;
  const name = sw ? l.veg.n : l.n;
  const out = { name, note: l.x || '', swapped: !!sw, opt: !!l.opt, ing, hint: '' };
  if (l.a == null) { out.amt = ''; return out; }
  let a = l.a * f, u = l.u;
  const exakt = Math.abs(f - 1) < 1e-6;
  if (u === 'EL' || u === 'TL') {
    if (!exakt) {
      if (u === 'TL' && a >= 3) { a /= 3; u = 'EL'; }
      else if (u === 'EL' && a < 0.75) { a *= 3; u = 'TL'; }
      a = Math.max(0.25, Math.round(a * 4) / 4);
    }
    out.amt = bruch(a) + ' ' + u;
  } else if (u === 'Stk') {
    let r = a;
    if (l.r === 'ganz') {
      r = Math.max(1, Math.round(a));
      if (!exakt && Math.abs(r - a) > 0.15) out.hint = `${dez(a)} → ${r}: ` + (r > a ? 'der Teig wird etwas feuchter, ggf. 1 EL Mehl mehr.' : 'ggf. 1–2 EL Milch oder Wasser ergänzen.');
    } else if (l.r === 'viertel') r = Math.max(0.25, Math.round(a * 4) / 4);
    else r = Math.max(0.5, Math.round(a * 2) / 2);
    const plural = r > 1 && l.np && !sw;
    if (plural) out.name = l.np;
    out.amt = bruch(r);
    if (tm && Z[ing]?.pc) out.note = [out.note, `ca. ${rundeMasse(r * Z[ing].pc)} g`].filter(Boolean).join(' · ');
  } else if (u === 'Prise') {
    out.amt = Math.max(1, Math.round(a)) + ' Prise' + (Math.round(a) > 1 ? 'n' : '');
  } else if (u === 'ml' && tm) {
    const g = a * (Z[ing]?.d || 1);
    out.amt = (exakt ? Math.round(g) : rundeMasse(g)) + ' g';
  } else {
    out.amt = (exakt ? dez(a, 1) : rundeMasse(a).toLocaleString('de-DE')) + ' ' + u;
  }
  return out;
}

function naehrwerte(r, veg) {
  const s = { kcal: 0, p: 0, c: 0, f: 0 };
  for (const l of r.zutaten) {
    if (!l.i || l.a == null || l.opt) continue;
    const ing = veg && l.veg?.i ? l.veg.i : l.i; const z = Z[ing]; if (!z) continue;
    const g = l.a * gProEinheit(l, ing);
    for (const k of ['kcal', 'p', 'c', 'f']) s[k] += g * z[k] / 100;
  }
  for (const k in s) s[k] /= r.portionen;
  return s;
}
const istHighProtein = n => n.p >= 20 && (n.p * 4) / Math.max(n.kcal, 1) >= 0.25;
const istVegetarisch = r => r.tags.includes('Vegetarisch');

// ---------- Form & Backzeit ----------
const STD_RUND = [10, 12, 16, 18, 20, 22, 24, 26, 28, 30, 32];
function backHinweis(r, f) {
  const b = r.backen; if (!b) return null;
  const zeit = b.min ? (b.min[0] === b.min[1] ? `${b.min[0]} Min.` : `${b.min[0]}–${b.min[1]} Min.`) : '';
  const fo = b.form;
  let basis = [b.art, b.temp ? `${b.temp} °C` : '', b.art === 'Kühlen' ? (b.min[0] >= 60 ? `${b.min[0] / 60} Std.` : zeit) : zeit].filter(Boolean).join(' · ');
  let formTxt = '';
  if (fo?.typ === 'eckig') formTxt = `Form ${fo.w} × ${fo.h} cm`;
  if (fo?.typ === 'rund') formTxt = `Form/Pfanne Ø ${fo.d} cm`;
  if (fo?.typ === 'kasten') formTxt = `Kastenform ${fo.l} cm`;
  if (fo?.typ === 'proPortion') formTxt = 'eine Form pro Portion';
  if (formTxt) basis += ' · ' + formTxt;
  if (Math.abs(f - 1) < 0.05) return { basis, anpassung: '' };
  const tf = Math.min(1.8, Math.max(0.6, 1 + (f - 1) * 0.4));
  const tz = b.min ? (b.min[0] === b.min[1] ? `${Math.round(b.min[0] * tf)} Min.` : `${Math.round(b.min[0] * tf)}–${Math.round(b.min[1] * tf)} Min.`) : '';
  const s = Math.sqrt(f); let t = '';
  if (fo?.typ === 'proPortion') t = `Für jede Portion eine eigene Form nehmen. Die Backzeit bleibt bei ${zeit}`;
  else if (fo?.typ === 'eckig') {
    const w = Math.round(fo.w * s), h = Math.round(fo.h * s);
    t = `Nimm eine Form von ca. <b>${w} × ${h} cm</b> (statt ${fo.w} × ${fo.h} cm), dann bleibt die Schicht gleich hoch und die Zeit bei ${zeit}` + (b.art !== 'Kühlen' ? ` Bleibst du bei der alten Form, wird die Schicht ${f > 1 ? 'dicker' : 'dünner'}: dann ca. <b>${tz}</b>, Garprobe machen.` : '');
  } else if (fo?.typ === 'rund') {
    const d = STD_RUND.reduce((a, c) => Math.abs(c - fo.d * s) < Math.abs(a - fo.d * s) ? c : a);
    t = `Nimm eine Form/Pfanne mit ca. <b>Ø ${d} cm</b> (statt ${fo.d} cm), dann bleibt die Zeit bei ${zeit} In der alten Form ca. <b>${tz}</b>, Garprobe machen.`;
  } else if (fo?.typ === 'kasten') {
    if (f > 1.6) t = `Am besten auf <b>${Math.round(f)} Kastenformen</b> à ${fo.l} cm verteilen, dann bleibt die Zeit bei ${zeit}`;
    else { const l = [20, 25, 30].reduce((a, c) => Math.abs(c - fo.l * f) < Math.abs(a - fo.l * f) ? c : a); t = `Nimm eine Kastenform von ca. <b>${l} cm</b>. Backzeit ca. <b>${tz}</b>, Stäbchenprobe machen.`; }
  } else if (b.art === 'Airfryer') t = `Bei mehr Menge im Airfryer in mehreren Durchgängen backen, die Zeit pro Durchgang bleibt bei ${zeit}`;
  else t = `Mit genug Abstand verteilen, bei viel Menge auf zwei Blechen mit Umluft (ca. 20 °C weniger). Die Zeit bleibt etwa bei ${zeit}`;
  return { basis, anpassung: t };
}

// ---------- Bilder ----------
const katIdx = k => Math.max(0, KATEGORIEN.indexOf(k)) % 4;
function bildHTML(r) {
  const src = lokaleBilder.get(r.id) || r.bildDatei;
  if (src) return `<div class="ph"><img src="${esc(src)}" alt="" loading="lazy"></div>`;
  return `<div class="ph k${katIdx(r.kat)}"><span class="emo" aria-hidden="true">${EMOJI[r.kat] || '🍴'}</span></div>`;
}
const bildPrompt = r => BILD_STIL.replace('{DISH}', r.bild);

// ---------- UI-Helfer ----------
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2200); }
async function kopieren(text, msg = 'Kopiert') { try { await navigator.clipboard.writeText(text); toast(msg); } catch { prompt('Zum Kopieren:', text); } }
async function teilen(title, text, url) {
  if (navigator.share) { try { await navigator.share({ title, text, url }); } catch { } }
  else kopieren([text, url].filter(Boolean).join('\n'), 'In die Zwischenablage kopiert');
}
function sheet(html, onMount) {
  const bg = document.createElement('div'); bg.className = 'sheet-bg';
  bg.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${html}</div>`;
  const close = () => bg.remove();
  bg.addEventListener('click', e => { if (e.target === bg || e.target.closest('[data-close]')) close(); });
  document.body.appendChild(bg); onMount?.(bg, close); return close;
}
function setHeader(title, { back = false, actions = '' } = {}) {
  $('#pageTitle').textContent = title; $('#backBtn').hidden = !back; $('#topActions').innerHTML = actions;
}
const ICON = {
  herz: '<svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>',
  herzVoll: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>',
  teilen: '<svg viewBox="0 0 24 24"><path d="M12 3v12M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>',
  druck: '<svg viewBox="0 0 24 24"><path d="M7 9V3h10v6M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2M7 14h10v7H7z"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z"/></svg>',
  korb: '<svg viewBox="0 0 24 24"><path d="M6 7h14l-1.5 9h-11z M6 7L5 4H3"/></svg>',
  kal: '<svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/></svg>',
  kopie: '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>',
  foto: '<svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  such: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4-4"/></svg>'
};

// ---------- Liste ----------
let filter = { q: '', kat: 'Alle', tags: new Set() };
function viewListe() {
  setHeader('Rezepte');
  const f = favs();
  const katChips = ['Alle', 'Favoriten', ...KATEGORIEN.filter(k => R.some(r => r.kat === k))]
    .map(k => `<button class="chip ${filter.kat === k ? 'on' : ''}" data-kat="${esc(k)}">${k === 'Favoriten' ? '♥ ' : ''}${esc(k)}</button>`).join('');
  const tagChips = TAGS.map(t => `<button class="chip tag ${filter.tags.has(t) ? 'on' : ''}" data-tag="${esc(t)}">${esc(t)}</button>`).join('');
  app.innerHTML = `
    <label class="search">${ICON.such}<input type="search" id="q" placeholder="Rezept oder Zutat suchen" value="${esc(filter.q)}" autocomplete="off"></label>
    <div class="chips">${katChips}</div>
    <div class="chips" style="margin-top:-6px">${tagChips}</div>
    <div class="grid" id="grid"></div>`;
  const render = () => {
    const q = filter.q.trim().toLowerCase();
    const list = R.filter(r => {
      if (filter.kat === 'Favoriten' && !f.has(r.id)) return false;
      if (!['Alle', 'Favoriten'].includes(filter.kat) && r.kat !== filter.kat) return false;
      for (const t of filter.tags) if (!r.tags.includes(t) && !(t === 'Vegetarisch' && r.veg)) return false;
      if (q) { const hay = (r.titel + ' ' + r.kat + ' ' + r.tags.join(' ') + ' ' + r.zutaten.map(z => z.n || z.g || '').join(' ')).toLowerCase(); if (!q.split(/\s+/).every(w => hay.includes(w))) return false; }
      return true;
    });
    $('#grid').innerHTML = list.length ? list.map(r => {
      const n = naehrwerte(r, false);
      return `<a class="card" href="#/r/${r.id}">${bildHTML(r)}
        ${f.has(r.id) ? `<span class="fav-dot">${ICON.herzVoll}</span>` : ''}
        <div class="body"><h3>${esc(r.titel)}</h3>
        <div class="meta"><span>⏱ ${r.zeit.gesamt} Min.</span><span>${Math.round(n.kcal)} kcal</span><span>${Math.round(n.p)} g Protein</span></div>
        <div class="row" style="gap:4px;margin-top:6px">${r.tags.includes('High Protein') ? '<span class="badge">High Protein</span>' : ''}${istVegetarisch(r) ? '<span class="badge green">Veggie</span>' : r.veg ? '<span class="badge green">Veggie-Variante</span>' : ''}</div>
        </div></a>`;
    }).join('') : `<p class="empty" style="grid-column:1/-1">Keine Rezepte gefunden.</p>`;
  };
  render();
  $('#q').addEventListener('input', e => { filter.q = e.target.value; render(); });
  app.querySelectorAll('[data-kat]').forEach(b => b.onclick = () => { filter.kat = b.dataset.kat; viewListe(); });
  app.querySelectorAll('[data-tag]').forEach(b => b.onclick = () => { const t = b.dataset.tag; filter.tags.has(t) ? filter.tags.delete(t) : filter.tags.add(t); viewListe(); });
}

// ---------- Detail ----------
const zustand = {}; // pro Rezept: { port, tm, veg }
function viewDetail(id) {
  const r = R.find(x => x.id === id);
  if (!r) { app.innerHTML = '<p class="empty">Rezept nicht gefunden.</p>'; return; }
  const st = zustand[id] ??= { port: r.portionen, tm: store.get('tmModus', false), veg: false };
  const isFav = favs().has(id);
  setHeader('', { back: true, actions: `<button class="icon-btn" id="favBtn" aria-label="Favorit">${isFav ? ICON.herzVoll : ICON.herz}</button><button class="icon-btn" id="shareBtn" aria-label="Teilen">${ICON.teilen}</button><button class="icon-btn no-print" id="printBtn" aria-label="Drucken">${ICON.druck}</button>` });
  const notiz = store.get('notizen', {})[id] || { text: '', sterne: 0 };
  const f = st.port / r.portionen;
  const n = naehrwerte(r, st.veg);
  const back = backHinweis(r, f);
  const zeilen = r.zutaten.map(l => l.g ? { grp: l.g } : zeile(l, f, st));
  const hinweise = zeilen.filter(z => z.hint).map(z => `<div class="hint"><b>${esc(z.name)}:</b> ${esc(z.hint)}</div>`).join('');
  const mengenfähig = r.zutaten.map((l, i) => ({ l, i })).filter(({ l }) => l.a != null && ['g', 'ml', 'Stk'].includes(l.u));
  const portTxt = Number.isInteger(st.port) ? st.port : dez(st.port);
  const schritte = st.tm ? r.tm : r.schritte;
  const statusBadge = ['original', 'bestätigt'].includes(r.schritteStatus) ? '' : `<span class="badge warn" title="Nicht im Original enthalten">${r.schritteStatus === 'ergänzt' ? 'Zubereitung ergänzt' : 'teilweise ergänzt'}</span>`;
  const orig = r.naehrOriginal ? `<p class="small" style="margin:10px 0 0">Laut Original: ${[r.naehrOriginal.kcal && r.naehrOriginal.kcal + ' kcal', r.naehrOriginal.p && r.naehrOriginal.p + ' g Protein', r.naehrOriginal.c != null && r.naehrOriginal.c + ' g KH', r.naehrOriginal.f != null && r.naehrOriginal.f + ' g Fett'].filter(Boolean).join(' · ')}</p>` : '';

  app.innerHTML = `
  <div class="detail">
    <div class="side">
      <div class="hero">${bildHTML(r)}</div>
      <div class="titlebox" style="margin-top:14px">
        <div class="row" style="gap:6px"><span class="badge brown">${esc(r.kat)}</span>${r.tags.map(t => `<span class="badge">${esc(t)}</span>`).join('')}</div>
        <h2>${esc(r.titel)}</h2>
        <div class="src">⏱ ${r.zeit.vor} Min. Vorbereitung · ${r.zeit.gesamt} Min. gesamt${r.portionText ? ' · ' + esc(r.portionText) : ''}<br>Quelle: ${esc(r.quelle)}</div>
      </div>

      <div class="panel" style="margin-top:14px">
        <div class="row between">
          <div><div style="font-weight:600">Portionen</div><div class="small">Original: ${r.portionen}</div></div>
          <div class="stepper"><button id="minus" aria-label="Weniger">−</button><span class="val">${portTxt}</span><button id="plus" aria-label="Mehr">+</button></div>
        </div>
        <div class="field"><span class="small" style="flex-basis:100%">Oder: Ich habe …</span>
          <input type="number" id="haveAmt" inputmode="decimal" min="0" step="any" placeholder="Menge">
          <select id="haveIng" style="flex:1">${mengenfähig.map(({ l, i }) => `<option value="${i}">${esc(st.tm && l.u === 'ml' ? 'g' : l.u === 'Stk' ? 'Stück' : l.u)} ${esc(st.veg && l.veg ? l.veg.n : l.n)}</option>`).join('')}</select>
          <button class="btn soft" id="haveGo">Anpassen</button>
        </div>
        <div style="margin-top:12px">
          <label class="toggle"><span><b>Thermomix TM6</b><br><span class="small">Mengen in g, Schritte mit Einstellungen</span></span><span class="switch"><input type="checkbox" id="tmT" ${st.tm ? 'checked' : ''}><span></span></span></label>
          ${r.veg ? `<label class="toggle"><span><b>Vegetarische Variante</b><br><span class="small">${esc(r.veg)}</span></span><span class="switch"><input type="checkbox" id="vegT" ${st.veg ? 'checked' : ''}><span></span></span></label>` : ''}
        </div>
      </div>

      <div class="panel">
        <h3>Zutaten <span class="small" style="font-family:var(--sans);font-weight:400">für ${portTxt} ${st.port === 1 ? 'Portion' : 'Portionen'}</span></h3>
        <ul class="ings">${zeilen.map(z => z.grp ? `<li class="grp">${esc(z.grp)}</li>` : `<li class="${z.swapped ? 'swapped' : ''} ${z.opt ? 'opt' : ''}"><span class="amt">${esc(z.amt)}</span><span class="nm">${esc(z.name)}${z.opt ? ' (optional)' : ''}${z.note ? `<small>${esc(z.note)}</small>` : ''}</span></li>`).join('')}</ul>
        ${hinweise}
        ${back ? `<div class="hint blue"><b>${esc(back.basis)}</b>${back.anpassung ? `<br>${back.anpassung}` : ''}</div>` : ''}
        <div class="actions no-print">
          <button class="btn soft" id="toList">${ICON.korb} Einkaufsliste</button>
          <button class="btn soft" id="toPlan">${ICON.kal} Wochenplan</button>
        </div>
      </div>
    </div>

    <div class="main">
      <div class="panel ${st.tm ? 'tm' : ''}">
        <div class="row between" style="margin-bottom:10px"><h3 style="margin:0">${st.tm ? 'Zubereitung im Thermomix' : 'Zubereitung'}</h3>${st.tm ? '' : statusBadge}</div>
        <ol class="steps">${schritte.map(s => `<li>${schrittHTML(s, r)}</li>`).join('')}</ol>
        ${r.hinweis ? `<div class="hint">${esc(r.hinweis)}</div>` : ''}
        <button class="btn primary block no-print" id="cookBtn" style="margin-top:8px">${ICON.play} Kochmodus starten</button>
      </div>

      <div class="panel">
        <h3>Nährwerte pro Portion</h3>
        <div class="nutri"><div><b>${Math.round(n.kcal)}</b><span>kcal</span></div><div class="pro"><b>${Math.round(n.p)} g</b><span>Protein</span></div><div><b>${Math.round(n.c)} g</b><span>Kohlenhydrate</span></div><div><b>${Math.round(n.f)} g</b><span>Fett</span></div></div>
        ${orig}
        <p class="small" style="margin:8px 0 0">Neu berechnet aus den Zutaten (Durchschnittswerte), daher Abweichungen zum Original möglich.${istHighProtein(n) ? ' <span class="badge">High Protein</span>' : ''}</p>
      </div>

      <div class="panel no-print">
        <h3>Unsere Notizen</h3>
        <div class="row between" style="margin-bottom:8px"><span class="small">Wie hat es der Familie geschmeckt?</span><div class="stars" id="stars">${[1, 2, 3, 4, 5].map(i => `<button data-s="${i}" class="${i <= notiz.sterne ? 'on' : ''}" aria-label="${i} Sterne">★</button>`).join('')}</div></div>
        <textarea class="input" id="notiz" placeholder="z. B. Kinder mochten es, nächstes Mal weniger Salz …">${esc(notiz.text)}</textarea>
      </div>

      <div class="panel no-print">
        <h3>Foto</h3>
        ${(lokaleBilder.get(r.id) || r.bildDatei) ? '<p class="small" style="margin-top:0">Dieses Rezept hat schon ein Foto. Du kannst es durch ein eigenes ersetzen.</p>' : '<p class="small" style="margin-top:0">Noch kein Foto. Mit diesem Prompt erstellst du in Canva Magic Media ein Bild im einheitlichen Stil:</p>'}
        <div class="prompt" id="prompt">${esc(bildPrompt(r))}</div>
        <div class="actions">
          <button class="btn brown" id="copyPrompt">${ICON.kopie} Prompt kopieren</button>
          <label class="btn soft" style="cursor:pointer">${ICON.foto} Foto wählen<input type="file" accept="image/*" id="fotoIn" hidden></label>
          ${lokaleBilder.get(r.id) ? '<button class="btn ghost wide" id="fotoDel">Eigenes Foto entfernen</button>' : ''}
        </div>
        <p class="small" style="margin-bottom:0">Ein hier gewähltes Foto bleibt nur auf diesem Gerät. Schick es mir im Chat, dann sehen es alle in der Familie.</p>
      </div>
    </div>
  </div>`;

  const rerender = () => { const y = scrollY; viewDetail(id); scrollTo(0, y); };
  $('#minus').onclick = () => { st.port = Math.max(1, Number.isInteger(st.port) ? st.port - 1 : Math.floor(st.port)); rerender(); };
  $('#plus').onclick = () => { st.port = Number.isInteger(st.port) ? st.port + 1 : Math.ceil(st.port); rerender(); };
  $('#haveGo').onclick = () => {
    const v = parseFloat(String($('#haveAmt').value).replace(',', '.')); if (!(v > 0)) { toast('Bitte eine Menge eingeben'); return; }
    const l = r.zutaten[+$('#haveIng').value];
    const basis = st.tm && l.u === 'ml' ? l.a * (Z[l.i]?.d || 1) : l.a;
    st.port = Math.round(r.portionen * v / basis * 10) / 10; rerender(); toast(`Rezept auf ${dez(st.port)} Portionen angepasst`);
  };
  $('#tmT').onchange = e => { st.tm = e.target.checked; store.set('tmModus', st.tm); rerender(); };
  $('#vegT') && ($('#vegT').onchange = e => { st.veg = e.target.checked; rerender(); });
  $('#favBtn').onclick = () => { const on = toggleFav(id); $('#favBtn').innerHTML = on ? ICON.herzVoll : ICON.herz; toast(on ? 'Zu Favoriten hinzugefügt' : 'Aus Favoriten entfernt'); };
  $('#shareBtn').onclick = () => teilen(r.titel, `${r.titel}\n\nZutaten (${portTxt} Portionen):\n` + zeilen.map(z => z.grp ? `\n${z.grp}:` : `• ${z.amt} ${z.name}`.replace('•  ', '• ')).join('\n'), location.href);
  $('#printBtn').onclick = () => print();
  $('#toList').onclick = () => { aufListe(r, f, st.veg); toast('Zutaten auf der Einkaufsliste'); };
  $('#toPlan').onclick = () => planWahl(r, st.port);
  $('#cookBtn').onclick = () => kochmodus(r, st);
  app.querySelectorAll('.timer-link').forEach(b => b.onclick = () => startTimer(+b.dataset.s, `${r.titel}: ${b.dataset.l}`));
  app.querySelectorAll('#stars button').forEach(b => b.onclick = () => { const all = store.get('notizen', {}); const cur = all[id] || { text: '', sterne: 0 }; cur.sterne = +b.dataset.s === cur.sterne ? 0 : +b.dataset.s; all[id] = cur; store.set('notizen', all); app.querySelectorAll('#stars button').forEach(x => x.classList.toggle('on', +x.dataset.s <= cur.sterne)); });
  $('#notiz').oninput = e => { const all = store.get('notizen', {}); all[id] = { ...(all[id] || { sterne: 0 }), text: e.target.value }; store.set('notizen', all); };
  $('#copyPrompt').onclick = () => kopieren(bildPrompt(r), 'Prompt kopiert – jetzt in Canva einfügen');
  $('#fotoIn').onchange = async e => { const file = e.target.files[0]; if (!file) return; const url = await verkleinern(file); await idb.set(id, url); lokaleBilder.set(id, url); rerender(); toast('Foto gespeichert'); };
  $('#fotoDel') && ($('#fotoDel').onclick = async () => { await idb.del(id); lokaleBilder.delete(id); rerender(); });
}

function verkleinern(file, max = 1400) {
  return new Promise((res, rej) => {
    const img = new Image(); img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height)); const c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src); res(c.toDataURL('image/jpeg', 0.85));
    }; img.onerror = rej; img.src = URL.createObjectURL(file);
  });
}

// Schritt-Text: TM-Einstellungen hervorheben, Zeiten als Timer-Knopf
const TM_RE = /(\d+(?:[–-]\d+)?\s*(?:Sek|Min)\.(?:\/(?:Linkslauf|Varoma|Teig-Modus|\d+\s*°C|Stufe\s*[\d,]+(?:[–-]\d+)?))+)/g;
const ZEIT_RE = /(\d+)(?:\s*[–-]\s*(\d+))?\s*(Min\.|Minuten|Std\.|Stunden?)(?!\/)/g;
function schrittHTML(text) {
  let h = esc(text).replace(TM_RE, '<span class="tmset">$1</span>');
  h = h.replace(ZEIT_RE, (m, a, b, u) => {
    const min = (+a) * (u.startsWith('Std') ? 60 : 1);
    return `${m} <button class="timer-link" data-s="${min * 60}" data-l="${esc(m)}">⏱ ${a}${u.startsWith('Std') ? ' Std.' : ' Min.'}</button>`;
  });
  return h;
}

// ---------- Einkaufsliste ----------
function aufListe(r, f, veg) {
  const list = store.get('einkauf', []);
  for (const l of r.zutaten) {
    if (l.g || !l.i || l.i === 'wasser' || l.opt) continue;
    const z = zeile(l, f, { veg });
    const ing = z.ing; const zi = Z[ing] || {};
    let a = l.a == null ? null : l.a * f, u = l.u;
    const nm = veg && l.veg && !l.veg.i ? l.veg.n : (zi.n || z.name);
    const key = ing + '|' + u + '|' + nm;
    let item = list.find(x => x.key === key && !x.done);
    if (!item) { item = { key, ing, name: nm, u, a: 0, aisle: zi.a || 'Sonstiges', von: [], done: false, r: l.r }; list.push(item); }
    if (a != null) item.a += a; else item.ohneMenge = true;
    if (!item.von.includes(r.titel)) item.von.push(r.titel);
  }
  store.set('einkauf', list);
}
function mengeText(it) {
  if (!it.a) return '';
  const fake = { a: it.a, u: it.u, i: it.ing, r: it.r || 'halb', n: '' };
  return zeile(fake, 1.0000001).amt;
}
const AISLES = ['Obst & Gemüse', 'Kühlregal', 'Fleisch & Fisch', 'Tiefkühl', 'Trockenware & Backen', 'Gewürze, Öle & Soßen', 'Sonstiges'];
function viewEinkauf() {
  const list = store.get('einkauf', []);
  setHeader('Einkaufsliste', { actions: list.length ? `<button class="icon-btn" id="shareList" aria-label="Teilen">${ICON.teilen}</button>` : '' });
  const offen = list.filter(x => !x.done).length;
  const grp = AISLES.map(a => [a, list.map((x, i) => ({ ...x, i })).filter(x => x.aisle === a)]).filter(([, xs]) => xs.length);
  app.innerHTML = `
    <form class="field" id="addForm" style="margin:4px 0 14px"><input class="input" id="addTxt" placeholder="Eigenen Artikel hinzufügen" style="flex:1"><button class="btn primary">Hinzufügen</button></form>
    ${list.length ? `<p class="small">${offen} von ${list.length} offen</p>` : ''}
    ${grp.map(([a, xs]) => `<h3 class="section-h">${esc(a)}</h3><ul class="list">${xs.map(x => `<li class="${x.done ? 'done' : ''}"><button class="check ${x.done ? 'on' : ''}" data-i="${x.i}" aria-label="Abhaken"></button><span class="txt">${esc(x.name)}${x.von?.length ? `<small>${esc(x.von.join(', '))}</small>` : ''}</span><span class="q">${esc(mengeText(x))}${x.ohneMenge && !x.a ? '' : ''}</span><button class="del" data-del="${x.i}" aria-label="Entfernen">×</button></li>`).join('')}</ul>`).join('')}
    ${list.length ? `<div class="actions"><button class="btn soft" id="clearDone">Erledigte entfernen</button><button class="btn ghost" id="clearAll">Liste leeren</button></div>` : `<p class="empty">Die Einkaufsliste ist leer.<br>Füge Zutaten aus einem Rezept oder dem Wochenplan hinzu.</p>`}`;
  const save = l => { store.set('einkauf', l); viewEinkauf(); };
  app.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { const l = store.get('einkauf', []); l[+b.dataset.i].done = !l[+b.dataset.i].done; save(l); });
  app.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { const l = store.get('einkauf', []); l.splice(+b.dataset.del, 1); save(l); });
  $('#addForm').onsubmit = e => { e.preventDefault(); const t = $('#addTxt').value.trim(); if (!t) return; const l = store.get('einkauf', []); l.push({ key: 'x|' + Date.now(), name: t, u: '', a: 0, aisle: 'Sonstiges', von: [], done: false }); save(l); };
  $('#clearDone') && ($('#clearDone').onclick = () => save(store.get('einkauf', []).filter(x => !x.done)));
  $('#clearAll') && ($('#clearAll').onclick = () => { if (confirm('Ganze Einkaufsliste leeren?')) save([]); });
  $('#shareList') && ($('#shareList').onclick = () => teilen('Einkaufsliste', grp.map(([a, xs]) => `${a}:\n` + xs.filter(x => !x.done).map(x => `• ${[mengeText(x), x.name].filter(Boolean).join(' ')}`).join('\n')).join('\n\n')));
}

// ---------- Wochenplan ----------
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function montag(off = 0) { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + off * 7); return d; }
let wochenOffset = 0;
const TAGE = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
function planWahl(r, port) {
  const tage = [0, 1].flatMap(w => TAGE.map((t, i) => { const d = montag(w); d.setDate(d.getDate() + i); return d; })).filter(d => iso(d) >= iso(new Date())).slice(0, 8);
  sheet(`<h3>${esc(r.titel)} einplanen</h3><p class="small" style="margin-top:-6px">${Number.isInteger(port) ? port : dez(port)} Portionen</p><div class="opts">${tage.map(d => `<button class="opt" data-d="${iso(d)}"><span>${d.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}</span><span>＋</span></button>`).join('')}</div><button class="btn ghost block" data-close style="margin-top:10px">Abbrechen</button>`,
    (bg, close) => bg.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { const p = store.get('plan', {}); (p[b.dataset.d] ??= []).push({ id: r.id, p: port }); store.set('plan', p); close(); toast('Im Wochenplan eingetragen'); }));
}
function viewPlan() {
  setHeader('Wochenplan');
  const p = store.get('plan', {}); const mo = montag(wochenOffset); const so = new Date(mo); so.setDate(so.getDate() + 6);
  const heute = iso(new Date());
  const tage = TAGE.map((t, i) => { const d = new Date(mo); d.setDate(d.getDate() + i); return { t, d, k: iso(d) }; });
  app.innerHTML = `
    <div class="weeknav"><button class="icon-btn" id="prevW" aria-label="Vorherige Woche"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button>
      <b>${mo.toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })} – ${so.toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' })}</b>
      <button class="icon-btn" id="nextW" aria-label="Nächste Woche"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button></div>
    <div class="days">${tage.map(({ t, d, k }) => `<div class="day ${k === heute ? 'today' : ''}"><h4><span>${t}</span><span class="small">${d.toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric' })}</span></h4>
      ${(p[k] || []).map((e, j) => { const r = R.find(x => x.id === e.id); return r ? `<div class="entry"><a href="#/r/${r.id}" data-port="${e.p}" data-id="${r.id}">${esc(r.titel)}</a><span class="small">${Number.isInteger(e.p) ? e.p : dez(e.p)} P.</span><button class="del" data-k="${k}" data-j="${j}" aria-label="Entfernen">×</button></div>` : ''; }).join('')}
      <button class="add" data-add="${k}">＋ Rezept</button></div>`).join('')}</div>
    <div class="actions"><button class="btn primary wide" id="weekToList">${ICON.korb} Ganze Woche auf die Einkaufsliste</button><button class="btn soft wide" id="sharePlan">${ICON.teilen} Wochenplan teilen</button></div>`;
  $('#prevW').onclick = () => { wochenOffset--; viewPlan(); };
  $('#nextW').onclick = () => { wochenOffset++; viewPlan(); };
  app.querySelectorAll('[data-j]').forEach(b => b.onclick = () => { const p = store.get('plan', {}); p[b.dataset.k].splice(+b.dataset.j, 1); store.set('plan', p); viewPlan(); });
  app.querySelectorAll('.entry a').forEach(a => a.onclick = () => { const r = R.find(x => x.id === a.dataset.id); zustand[r.id] = { ...(zustand[r.id] || { tm: store.get('tmModus', false), veg: false }), port: +a.dataset.port }; });
  app.querySelectorAll('[data-add]').forEach(b => b.onclick = () => sheet(`<h3>Rezept für ${esc(TAGE[tage.findIndex(x => x.k === b.dataset.add)])}</h3><div class="opts">${R.map(r => `<button class="opt" data-id="${r.id}"><span>${esc(r.titel)}</span><span class="small">${r.portionen} P.</span></button>`).join('')}</div><button class="btn ghost block" data-close style="margin-top:10px">Abbrechen</button>`,
    (bg, close) => bg.querySelectorAll('[data-id]').forEach(o => o.onclick = () => { const p = store.get('plan', {}); const r = R.find(x => x.id === o.dataset.id); (p[b.dataset.add] ??= []).push({ id: r.id, p: r.portionen }); store.set('plan', p); close(); viewPlan(); })));
  $('#weekToList').onclick = () => { let n = 0; for (const { k } of tage) for (const e of p[k] || []) { const r = R.find(x => x.id === e.id); if (r) { aufListe(r, e.p / r.portionen, false); n++; } } toast(n ? `${n} Rezepte auf der Einkaufsliste` : 'Diese Woche ist noch nichts geplant'); };
  $('#sharePlan').onclick = () => teilen('Wochenplan', tage.map(({ t, k }) => `${t}: ${(p[k] || []).map(e => R.find(x => x.id === e.id)?.titel).filter(Boolean).join(', ') || '–'}`).join('\n'));
}

// ---------- Timer ----------
const timers = []; let tickH = null, audioCtx = null;
function startTimer(sek, label) {
  try { audioCtx ??= new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume(); } catch { }
  if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => { });
  timers.push({ id: Date.now() + Math.random(), label, end: Date.now() + sek * 1000, ring: false });
  toast(`Timer gestartet: ${Math.round(sek / 60)} Min.`); tick(); tickH ??= setInterval(tick, 500);
}
function beep() {
  if (!audioCtx) return;
  [0, 0.3, 0.6].forEach(t => { const o = audioCtx.createOscillator(), g = audioCtx.createGain(); o.frequency.value = 880; o.connect(g); g.connect(audioCtx.destination); g.gain.setValueAtTime(0.25, audioCtx.currentTime + t); g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + t + 0.25); o.start(audioCtx.currentTime + t); o.stop(audioCtx.currentTime + t + 0.26); });
}
function tick() {
  const bar = $('#timerBar'); const now = Date.now();
  for (const t of timers) if (!t.ring && now >= t.end) {
    t.ring = true; navigator.vibrate?.([300, 150, 300]);
    try { if (Notification.permission === 'granted') new Notification('Timer abgelaufen', { body: t.label, icon: 'icons/icon-192.png' }); } catch { }
  }
  if (timers.some(t => t.ring) && Math.floor(now / 1000) % 2 === 0 && tick._last !== Math.floor(now / 1000)) { tick._last = Math.floor(now / 1000); beep(); }
  bar.hidden = !timers.length;
  bar.innerHTML = timers.map(t => { const s = Math.max(0, Math.ceil((t.end - now) / 1000)); return `<div class="timer ${t.ring ? 'ring' : ''}"><span class="t">${t.ring ? 'Fertig!' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`}</span><span class="l">${esc(t.label)}</span><button data-tid="${t.id}">${t.ring ? 'OK' : 'Stopp'}</button></div>`; }).join('');
  bar.querySelectorAll('[data-tid]').forEach(b => b.onclick = () => { timers.splice(timers.findIndex(t => t.id == b.dataset.tid), 1); tick(); });
  if (!timers.length) { clearInterval(tickH); tickH = null; }
}

// ---------- Kochmodus ----------
let wakeLock = null;
async function wachHalten(on) {
  try {
    if (on && 'wakeLock' in navigator) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener?.('release', () => { wakeLock = null; updWake(); }); }
    else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { wakeLock = null; }
  updWake();
}
function updWake() { const w = $('#wake'); if (w) { w.classList.toggle('on', !!wakeLock); w.lastChild.textContent = wakeLock ? ' Bildschirm bleibt an' : ' Bildschirm-an nicht verfügbar'; } }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && document.body.classList.contains('cooking') && !wakeLock) wachHalten(true); });
function kochmodus(r, st) {
  const schritte = st.tm ? r.tm : r.schritte; let i = 0;
  const f = st.port / r.portionen;
  const zl = r.zutaten.filter(l => !l.g).map(l => zeile(l, f, st));
  const el = document.createElement('div'); el.className = 'cook';
  document.body.appendChild(el); document.body.classList.add('cooking'); wachHalten(true);
  const close = () => { el.remove(); document.body.classList.remove('cooking'); wachHalten(false); };
  const render = () => {
    const txt = schritte[i];
    const passende = zl.filter(z => z.name && txt.toLowerCase().includes(z.name.split(/[ ,(]/)[0].toLowerCase().slice(0, 6)));
    el.innerHTML = `<div class="cook-top"><button class="icon-btn" id="cx" aria-label="Schließen"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button><h2>${esc(r.titel)}</h2><span class="wake" id="wake"><i></i> </span></div>
      <div class="cook-progress"><div style="width:${((i + 1) / schritte.length) * 100}%"></div></div>
      <div class="cook-body"><div class="cook-num">Schritt ${i + 1} von ${schritte.length}${st.tm ? ' · Thermomix' : ''}</div><div class="cook-text">${schrittHTML(txt)}</div>
      ${passende.length ? `<div class="cook-ings">${passende.map(z => `<div>• <b>${esc(z.amt)}</b> ${esc(z.name)}</div>`).join('')}</div>` : ''}</div>
      <div class="cook-nav"><button class="btn soft" id="prev" ${i === 0 ? 'disabled style="opacity:.4"' : ''}>Zurück</button><button class="btn primary" id="next">${i === schritte.length - 1 ? 'Fertig' : 'Weiter'}</button></div>`;
    updWake();
    $('#cx', el).onclick = close;
    $('#prev', el).onclick = () => { if (i > 0) { i--; render(); } };
    $('#next', el).onclick = () => { if (i < schritte.length - 1) { i++; render(); } else { close(); toast('Guten Appetit!'); } };
    el.querySelectorAll('.timer-link').forEach(b => b.onclick = () => startTimer(+b.dataset.s, `${r.titel}: Schritt ${i + 1}`));
  };
  render();
  let x0 = null; el.addEventListener('touchstart', e => x0 = e.touches[0].clientX, { passive: true });
  el.addEventListener('touchend', e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 70) { if (dx < 0 && i < schritte.length - 1) i++; else if (dx > 0 && i > 0) i--; render(); } x0 = null; });
}

// ---------- Neu / Mehr ----------
function viewNeu() {
  setHeader('Neues Rezept');
  const fragen = R.filter(r => r.fragen?.length);
  app.innerHTML = `
  <div class="panel howto">
    <h3>So kommt ein neues Rezept in die App</h3>
    <ol>
      <li>Mach einen Screenshot vom Rezept (Instagram, Webseite, Kochbuch). Ist der Text abgeschnitten, gern mehrere.</li>
      <li>Teile die Screenshots in der Claude-App in diesem Projekt (Teilen-Menü → Claude, oder per Büroklammer hochladen).</li>
      <li>Claude übersetzt, rechnet in g/ml um, ergänzt Thermomix-Schritte, Nährwerte und den Bild-Prompt und fragt nach, wenn etwas fehlt.</li>
      <li>Wenige Minuten später ist das Rezept hier für die ganze Familie sichtbar. Ggf. die App einmal neu öffnen.</li>
    </ol>
  </div>
  ${fragen.length ? `<div class="panel"><h3>Offene Fragen zu ${fragen.length} Rezepten</h3><p class="small" style="margin-top:-4px">Bis zu deiner Antwort stehen meine Vorschläge im Rezept (markiert mit „ergänzt“).</p><ul class="list">${fragen.map(r => `<li><span class="txt"><a href="#/r/${r.id}">${esc(r.titel)}</a><small>${r.fragen.map(esc).join(' ')}</small></span></li>`).join('')}</ul></div>` : ''}
  <div class="panel">
    <h3>Meine Daten</h3>
    <p class="small" style="margin-top:-4px">Favoriten, Notizen, Wochenplan, Einkaufsliste und eigene Fotos liegen nur auf diesem Gerät. Mit einer Sicherung kannst du sie auf ein anderes Gerät übertragen.</p>
    <div class="actions"><button class="btn soft" id="exp">Sicherung teilen</button><label class="btn soft" style="cursor:pointer">Sicherung laden<input type="file" id="imp" accept="application/json,.json" hidden></label></div>
  </div>
  <div class="panel"><h3>Auf den Home-Bildschirm</h3><p class="small" style="margin:0">In Safari unten auf <b>Teilen</b> tippen → <b>Zum Home-Bildschirm</b>. Dann startet die App wie eine richtige App, funktioniert offline und der Bildschirm bleibt im Kochmodus an.</p></div>
  <p class="small" style="text-align:center">${R.length} Rezepte · nur für den privaten Gebrauch</p>`;
  $('#exp').onclick = async () => {
    const data = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('rz.')) data[k] = localStorage.getItem(k); }
    const bilder = {}; for (const k of await idb.keys()) bilder[k] = await idb.get(k);
    const blob = new Blob([JSON.stringify({ v: 1, data, bilder })], { type: 'application/json' });
    const file = new File([blob], `rezepte-sicherung-${iso(new Date())}.json`, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) navigator.share({ files: [file], title: 'Rezepte-Sicherung' }).catch(() => { });
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click(); }
  };
  $('#imp').onchange = async e => {
    try { const j = JSON.parse(await e.target.files[0].text()); for (const [k, v] of Object.entries(j.data || {})) localStorage.setItem(k, v); for (const [k, v] of Object.entries(j.bilder || {})) { await idb.set(k, v); lokaleBilder.set(k, v); } toast('Sicherung geladen'); }
    catch { toast('Diese Datei konnte nicht gelesen werden'); }
  };
}

// ---------- Router ----------
function route() {
  const h = location.hash.replace(/^#/, '') || '/';
  const tab = h.startsWith('/plan') ? 'plan' : h.startsWith('/einkauf') ? 'einkauf' : h.startsWith('/neu') ? 'neu' : 'rezepte';
  document.querySelectorAll('.tabbar a').forEach(a => a.classList.toggle('active', a.dataset.tab === tab));
  const m = h.match(/^\/r\/([\w-]+)/);
  if (m) viewDetail(m[1]); else if (tab === 'plan') viewPlan(); else if (tab === 'einkauf') viewEinkauf(); else if (tab === 'neu') viewNeu(); else viewListe();
  if (!m) scrollTo(0, 0);
}
$('#backBtn').onclick = () => history.length > 1 ? history.back() : (location.hash = '#/');
addEventListener('hashchange', () => { route(); if (location.hash.startsWith('#/r/')) scrollTo(0, 0); });
addEventListener('scroll', () => $('#topbar').classList.toggle('scrolled', scrollY > 4), { passive: true });

async function init() {
  try {
    const [r, z] = await Promise.all([fetch('data/rezepte.json', { cache: 'no-cache' }).then(x => x.json()), fetch('data/zutaten.json').then(x => x.json())]);
    R = r.sort((a, b) => a.titel.localeCompare(b.titel, 'de')); Z = z;
  } catch { app.innerHTML = '<p class="empty">Die Rezepte konnten nicht geladen werden. Bitte Internetverbindung prüfen.</p>'; return; }
  for (const k of await idb.keys()) lokaleBilder.set(k, await idb.get(k));
  route();
}
init();
if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => { }));
