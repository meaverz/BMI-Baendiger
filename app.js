const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n, d = 0) => Number(n).toLocaleString('de-DE', { maximumFractionDigits: d });
const today = () => dayKey(new Date());
const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
const KEY = 'makro-v1';
const MEALS = ['Frühstück', 'Mittagessen', 'Abendessen', 'Snacks'];
const MACROS = ['Energie', 'Eiweiß', 'Kohlenhydrate', 'Fett'];

// Zustand
const fresh = () => ({ me: newId(), secret: newId(), profile: {}, targets: [], log: [], foods: [], friends: [], group: null });
let S = fresh(), savedOk = true;
try { S = { ...S, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { savedOk = false; }
let tab = 'heute', day = today(), live = [], syncInfo = '', syncTimer, stream;
const view = $('#view'), dlg = $('#dlg');
const hasServer = () => !!(CONFIG.supabaseUrl && CONFIG.supabaseKey);

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); savedOk = true; }
  catch { savedOk = false; toast('Speichern nicht möglich. Der Gerätespeicher ist voll oder gesperrt.'); }
  if (S.group && hasServer()) { clearTimeout(syncTimer); syncTimer = setTimeout(sync, 2500); }
}
// Ein geändertes Ziel gilt ab dem Tag der Änderung, alte Tage behalten ihre Prozentwerte.
const targetFor = k => S.targets.findLast(t => t.from <= k) || S.targets[0] || null;
const entries = k => S.log.filter(e => e.day === k);
let online = { q: '', list: [], state: '' }; // letzte Online-Suche
const allFoods = () => { const seen = new Set(); return [...S.foods, ...FOODS, ...BRANDS, ...online.list].filter(f => !seen.has(f.id) && seen.add(f.id)); };
function dayPct(k) {
  const t = targetFor(k), list = entries(k);
  if (!t || !list.length) return null;
  const v = sum(list);
  return [...v.map((x, i) => pct(x, t.t[i])), pct(v[0], t.bmr)];
}
const recentDays = n => Object.fromEntries(Array.from({ length: n }, (_, i) => shiftDay(today(), -i)).map(k => [k, dayPct(k)]).filter(x => x[1]));

let toastTimer;
function toast(msg, label, fn) {
  const t = $('#toast');
  (dlg.open ? dlg : document.body).append(t); // über einem offenen Dialog sichtbar bleiben
  t.textContent = msg;
  if (label) { const b = document.createElement('button'); b.textContent = label; b.onclick = () => { t.textContent = ''; fn(); }; t.append(b); }
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.textContent = '', label ? 7000 : 4500);
}
dlg.addEventListener('close', () => { stopCam(); document.body.append($('#toast')); });
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
function sheet(title, html) {
  stopCam(); document.body.append($('#toast'));
  dlg.innerHTML = `<div class="head"><h2>${esc(title)}</h2><button data-a="close" aria-label="Schließen">Schließen</button></div><div class="stack">${html}</div>`;
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
}

// Ansichten
function dayName(k) {
  const d = { [today()]: 'Heute', [shiftDay(today(), -1)]: 'Gestern', [shiftDay(today(), 1)]: 'Morgen' }[k];
  const s = fromKey(k).toLocaleDateString('de-DE', { weekday: d ? undefined : 'long', day: 'numeric', month: 'long' });
  return d ? `${d}, ${s}` : s;
}
function dayNav() {
  const mon = shiftDay(day, -((fromKey(day).getDay() + 6) % 7));
  return `<div class="day"><button data-a="shift" data-v="-1" aria-label="Tag zurück">‹</button><h2>${dayName(day)}</h2><button data-a="shift" data-v="1" aria-label="Tag vor">›</button></div>
  <div class="week">${Array.from({ length: 7 }, (_, i) => shiftDay(mon, i)).map(k => {
    const p = dayPct(k)?.[0] || 0;
    return `<button data-a="day" data-v="${k}" aria-pressed="${k === day}" aria-label="${dayName(k)}${p ? `, ${p} % vom Ziel` : ''}"><i><b style="height:${Math.min(100, p)}%"></b></i>${fromKey(k).toLocaleDateString('de-DE', { weekday: 'short' })}</button>`;
  }).join('')}</div>`;
}
const bar = p => `<div class="bar"><i style="width:${Math.min(100, p / 1.5)}%"></i><u></u></div>`;

const views = {
  heute() {
    const list = entries(day), v = sum(list), T = targetFor(day), t = T?.t;
    const left = t ? Math.round(t[0] - v[0]) : 0;
    return `${dayNav()}<div class="cols"><section class="label stick">
      <header><h1>Nährwerte</h1><small>${t ? `Ziel ${fmt(t[0])} kcal, Grundumsatz ${fmt(T.bmr)} kcal` : 'Noch kein Tagesziel'}</small></header>
      <div class="kcal"><div><span>Energie in kcal</span><br><strong>${fmt(v[0])}</strong></div>${t ? `<strong style="font-size:34px">${pct(v[0], t[0])} %</strong>` : ''}</div>
      ${t ? `<div class="row">${bar(pct(v[0], t[0]))}</div>` : ''}
      ${[1, 2, 3].map(i => `<div class="row"><div><span><b>${MACROS[i]}</b> ${fmt(v[i])}${t ? ` von ${fmt(t[i])}` : ''} g</span>${t ? `<em>${pct(v[i], t[i])} %</em>` : ''}</div>${t ? bar(pct(v[i], t[i])) : ''}</div>`).join('')}
      <p class="foot">${t ? `<b class="${left < 0 ? 'over' : ''}">${left < 0 ? `${fmt(-left)} kcal über dem Ziel` : `Noch ${fmt(left)} kcal übrig`}</b><br><small>Die rote Linie ist dein Ziel (100 %).</small>` : 'Prozentwerte erscheinen, sobald dein Grundumsatz feststeht.'}</p>
      ${t ? '' : '<button class="main wide" data-a="tab" data-v="profil" style="margin-top:10px">Grundumsatz berechnen</button>'}
    </section><div>${MEALS.map((m, i) => {
      const l = list.filter(e => e.meal === i), prev = entries(shiftDay(day, -1)).filter(e => e.meal === i);
      return `<section class="card meal"><header><div><h2>${m}</h2><small>${l.length ? `${fmt(sum(l)[0])} kcal, ${fmt(sum(l)[1])} g Eiweiß` : 'Noch nichts eingetragen'}</small></div>
      ${!l.length && prev.length ? `<button class="line" data-a="copy" data-v="${i}">Wie am Vortag</button>` : ''}<button class="plus" data-a="add" data-v="${i}" aria-label="${m}: Lebensmittel eintragen">+</button></header>
      <ul>${l.map(e => `<li><button class="item" data-a="edit" data-v="${e.id}"><span>${esc(e.name)}<small>${e.quick ? `Schnelleintrag${e.est ? ', Makros geschätzt' : ''}` : `${fmt(e.g, 1)} ${e.unit}`}</small></span><b>${fmt(scale(e.per, e.g)[0])} kcal</b></button></li>`).join('')}</ul></section>`;
    }).join('')}</div></div>`;
  },

  freunde() {
    const mine = dayPct(day);
    const merged = new Map(S.friends.map(f => [f.i, f]));
    live.forEach(f => merged.set(f.i, { ...f, d: { ...merged.get(f.i)?.d, ...f.d }, live: true }));
    const people = [{ i: S.me, n: S.profile.name || 'Du', me: true, p: mine }, ...[...merged.values()].map(f => ({ ...f, p: f.d[day] }))]
      .sort((a, b) => (b.p ? score(b.p) : -1) - (a.p ? score(a.p) : -1));
    const withData = people.filter(x => x.p), without = people.filter(x => !x.p), linked = people.filter(x => !x.me && !x.live);
    const who = x => esc(x.n) + (x.me && x.n !== 'Du' ? ' (du)' : '');
    // Eine Karte pro Wert, darin ein Balken pro Person, überall in derselben Reihenfolge
    const group = (title, val, unit, draw, note) => `<section class="card metric"><h2>${title}</h2>${withData.map(x => `<div class="row${x.me ? ' me' : ''}"><div><span>${who(x)}${note ? `<small>${note(x)}</small>` : ''}</span><em>${val(x)}${unit}</em></div>${draw(val(x))}</div>`).join('')}</section>`;
    return `${dayNav()}<h1>Freunde</h1><p style="margin-top:8px;max-width:62ch">Verglichen wird, wie nah jeder am eigenen Ziel liegt. Ein Treffer von 100 heißt: Energie und alle Makros genau getroffen. Zu viel zählt wie zu wenig.</p>
    ${withData.length ? `<div class="people">${group('Treffer', x => score(x.p), '', v => `<div class="bar"><i style="width:${v}%"></i></div>`)}${MACROS.map((m, i) => group(m, x => x.p[i], ' %', bar, i ? null : x => `${x.p[4]} % vom Grundumsatz`)).join('')}</div><p><small>Rote Linie = eigenes Tagesziel (100 %). ${mine ? 'Dein Balken ist hervorgehoben.' : ''}</small></p>` : ''}
    ${without.length ? `<p style="margin:14px 0">Für diesen Tag noch keine Werte: ${without.map(who).join(', ')}</p>` : ''}
    ${linked.length ? `<section class="card" style="margin:14px 0"><h2>Freunde per Link</h2><ul>${linked.map(x => `<li><div class="item"><span>${esc(x.n)}</span><button data-a="unfriend" data-v="${esc(x.i)}" aria-label="${esc(x.n)} entfernen">Entfernen</button></div></li>`).join('')}</ul></section>` : ''}
    <div class="cols" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,310px),1fr))">
    <section class="card stack"><h2>Tagesbild</h2><p>Dein letzter abgeschlossener Tag als Bild, zum Beispiel für WhatsApp.</p><button class="main wide" data-a="card">Tagesbild erstellen</button></section>
    <section class="card stack"><h2>Werte teilen</h2><p>Der Link enthält deinen Namen und nur die Prozentwerte der letzten 7 Tage. Deine Freunde öffnen ihn und sehen dich in ihrer Liste. Für neue Tage schickst du einen neuen Link.</p>
      <button class="main wide" data-a="share">Meinen Link teilen</button>
      <label>Link von Freunden einfügen<input id="paste" autocomplete="off" placeholder="https://…"></label><button class="line wide" data-a="paste">Übernehmen</button></section>
    <section class="card stack"><h2>Gruppe mit automatischem Abgleich</h2>${!hasServer() ? '<p>Noch nicht eingerichtet. Mit einem kostenlosen Supabase-Projekt aktualisieren sich alle Werte von selbst. Die Anleitung steht in der README.md.</p>'
      : S.group ? `<p>Dein Gruppencode:</p><p class="big" style="overflow-wrap:anywhere;font-size:26px">${S.group}</p><p><small role="status">${esc(syncInfo || 'Verbunden')}</small></p><div class="chips"><button data-a="invite" class="main">Einladen</button><button data-a="sync">Aktualisieren</button><button data-a="leave">Gruppe verlassen</button></div><p><small>Wer den Code kennt, sieht Namen und Prozentwerte der Gruppe.</small></p>`
      : `<p>Alle in der Gruppe sehen gegenseitig Namen und Prozentwerte der letzten 14 Tage.</p><button class="main wide" data-a="newgroup">Neue Gruppe erstellen</button><label>Gruppencode<input id="code" autocomplete="off" autocapitalize="characters" maxlength="12"></label><button class="line wide" data-a="join">Beitreten</button>`}</section></div>`;
  },

  profil() {
    const p = S.profile, f = (id, l, ph, extra = '') => `<label ${extra}>${l}<input id="p-${id}" inputmode="decimal" autocomplete="off" placeholder="${ph}" value="${p[id] == null ? '' : String(p[id]).replace('.', ',')}"></label>`;
    const sel = (id, l, opts, v) => `<label class="full">${l}<select id="p-${id}">${opts.map(([a, b]) => `<option value="${a}" ${String(a) === String(v) ? 'selected' : ''}>${b}</option>`).join('')}</select></label>`;
    return `<h1 style="margin-bottom:16px">Profil und Grundumsatz</h1><div class="cols"><form id="pf" class="card grid">
      <label class="full">Name für Freunde<input id="p-name" maxlength="30" autocomplete="nickname" value="${esc(p.name || '')}"></label>
      ${sel('sex', 'Geschlecht (für die Formel)', [['', 'Bitte wählen'], ['w', 'Weiblich'], ['m', 'Männlich']], p.sex || '')}
      ${f('born', 'Geburtsjahr', '1998')}${f('height', 'Größe in cm', '175')}${f('weight', 'Gewicht in kg', '72,5')}${f('bmr', 'Grundumsatz in kcal', 'automatisch')}
      <small class="full">Kennst du deinen Grundumsatz schon, etwa aus einer Messung, trag ihn ein. Sonst bleibt das Feld leer und wird berechnet.</small>
      ${sel('activity', 'Aktivität', ACTIVITY, p.activity || 1.375)}${sel('goal', 'Ziel', GOALS, p.goal || 0)}
      ${f('proteinKg', 'Eiweiß in g pro kg', '1,6')}${f('fatPct', 'Fett in % der Energie', '30')}${f('kcal', 'Eigenes Tagesziel in kcal', 'automatisch', 'class="full"')}
      <button class="main full">Speichern</button></form>
      <div class="stack stick"><section id="calc" class="label"></section>
      <section class="card stack"><h2>Deine Daten</h2><p>Alles liegt nur auf diesem Gerät. Sichere es ab und zu, zum Beispiel vor einem Handywechsel.</p><div class="chips"><button data-a="export">Sicherung speichern</button><button data-a="import">Sicherung laden</button></div><input type="file" id="file" accept=".json,application/json" hidden></section>
      <small style="display:block">Grundumsatz nach Mifflin-St Jeor. Das ist eine Schätzung und ersetzt keine ärztliche Beratung, besonders nicht bei Erkrankungen, in Schwangerschaft und Stillzeit oder bei einer Essstörung. Beispielwerte sind gerundete Durchschnittswerte, Marken- und Barcode-Daten stammen von <a href="https://de.openfoodfacts.org" style="color:inherit">Open Food Facts</a> (ODbL).</small></div></div>`;
  },
};
function render() {
  view.innerHTML = (savedOk ? '' : '<p class="note" style="margin-bottom:14px">Dieser Browser speichert gerade nichts. Einträge gehen beim Schließen verloren.</p>') + views[tab]();
  document.querySelectorAll('nav [data-v]').forEach(b => b.toggleAttribute('aria-current', b.dataset.v === tab));
  if (tab === 'profil') calc();
}

// Profil
const LIMITS = { born: [1900, new Date().getFullYear() - 10], height: [100, 250], weight: [25, 400], bmr: [500, 5000], proteinKg: [0.5, 4], fatPct: [10, 70], kcal: [800, 9000] };
const LABEL = { born: 'Geburtsjahr', height: 'Größe', weight: 'Gewicht', bmr: 'Grundumsatz', proteinKg: 'Eiweiß', fatPct: 'Fett', kcal: 'Tagesziel' };
function readProfile() {
  const p = { name: $('#p-name').value.trim(), sex: $('#p-sex').value, activity: num($('#p-activity').value), goal: num($('#p-goal').value) }, bad = [];
  for (const [k, [a, b]] of Object.entries(LIMITS)) {
    const raw = $('#p-' + k).value.trim(), n = num(raw);
    if (!raw) continue;
    if (n === null || n < a || n > b) bad.push(`${LABEL[k]}: bitte ${fmt(a, 1).replace(/\.(?=\d{3}$)/, '')} bis ${fmt(b).replace(/\.(?=\d{3}$)/, '')}`); else p[k] = n;
  }
  return { p, bad };
}
function calc() {
  const { p, bad } = readProfile(), r = targetsOf(p, new Date().getFullYear());
  $('#calc').innerHTML = `<header><h2>${r ? 'Dein Tagesziel' : 'Dein Grundumsatz'}</h2></header>` + (bad.length ? `<p class="over"><b>${bad.map(esc).join('<br>')}</b></p>` : !r ? '<p>Fülle Geschlecht, Geburtsjahr, Größe und Gewicht aus oder trage den Grundumsatz direkt ein.</p>'
    : `<div class="kcal"><div><span>Energie in kcal</span><br><strong>${fmt(r.t[0])}</strong></div></div>${[['Grundumsatz', r.bmr + ' kcal'], ['Verbrauch mit Aktivität', r.tdee + ' kcal'], ['Eiweiß', r.t[1] + ' g'], ['Kohlenhydrate', r.t[2] + ' g'], ['Fett', r.t[3] + ' g']].map(([a, b]) => `<div class="row"><div><b>${a}</b><em>${b}</em></div></div>`).join('')}
    ${r.minor && p.goal < 0 ? '<p class="foot"><small>Bis 18 rechnet die App ohne Kaloriendefizit, weil der Körper noch wächst.</small></p>' : ''}${r.t[0] < r.bmr ? '<p class="foot over"><b>Das Ziel liegt unter deinem Grundumsatz. Auf Dauer ist das nicht empfehlenswert.</b></p>' : ''}`);
}
document.addEventListener('input', e => {
  if (e.target.closest('#pf')) calc();
  if (e.target.id === 'q') results();
  if (e.target.id === 'g') amount();
  if (e.target.closest('#qf')) quickHint();
});
document.addEventListener('change', async e => {
  if (e.target.id === 'file') {
    try {
      const o = JSON.parse(await e.target.files[0].text()), n = { ...fresh(), ...o };
      const okFood = f => typeof f.name === 'string' && Array.isArray(f.per) && f.per.length === 4 && f.per.every(Number.isFinite);
      if (!Array.isArray(o.log) || !/^[\w-]{8,64}$/.test(n.me) || !n.log.every(x => okFood(x) && DATE.test(x.day) && Number.isFinite(x.g) && /^\w+$/.test(x.id) && MEALS[x.meal])
        || !n.foods.every(x => okFood(x) && /^\w+$/.test(x.id)) || !n.targets.every(t => DATE.test(t.from) && t.t.every(Number.isFinite))) throw 0;
      n.log.concat(n.foods).forEach(x => x.unit = x.unit === 'ml' ? 'ml' : 'g');
      n.friends = n.friends.map(cleanFriend).filter(Boolean);
      if (!/^[A-Z2-9]{12}$/.test(n.group || '')) n.group = null;
      const old = S; S = n; save(); render();
      toast('Sicherung geladen.', 'Rückgängig', () => { S = old; save(); render(); });
    } catch { toast('Diese Datei ist keine gültige Sicherung.'); }
    e.target.value = '';
  }
  if (e.target.id === 'carddet') updateCard(e.target.dataset.day);
  if (e.target.id === 'photo' && e.target.files[0]) scanPhoto(e.target.files[0]);
});

// Eintragen
let pick = { meal: 0 }; // {food, meal, editId}
const mealNow = () => { const h = new Date().getHours(); return h < 11 ? 0 : h < 15 ? 1 : h >= 17 && h < 22 ? 2 : 3; };
function openAdd(meal) {
  pick = { meal };
  sheet('Eintragen', `<div class="chips"><button data-a="scan" class="main">Barcode scannen</button><button data-a="quick">Nur Kalorien</button><button data-a="own">Eigenes Lebensmittel</button></div>
    <label>Suchen<input id="q" type="search" autocomplete="off" placeholder="z. B. Banane oder Milka" enterkeyhint="search"></label><div id="results"></div>`);
  results();
}
const norm = s => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
function results() {
  const words = norm($('#q').value).split(/\s+/).filter(Boolean), all = allFoods();
  let list, title = '';
  if (words.length) {
    list = all.filter(f => words.every(w => norm(f.name).includes(w)) || f.code === words[0])
      .sort((a, b) => norm(b.name).startsWith(words[0]) - norm(a.name).startsWith(words[0]));
  } else {
    const ids = [...new Set(S.log.slice().reverse().map(e => e.food))].slice(0, 12);
    const recent = ids.map(i => all.find(f => f.id === i)).filter(Boolean);
    title = recent.length ? 'Zuletzt benutzt' : 'Beispiele';
    list = recent.length ? [...recent, ...all.filter(f => !recent.includes(f))] : all;
  }
  const q = $('#q').value.trim(), row = f => `<li><button class="item" data-a="food" data-v="${esc(f.id)}"><span>${esc(f.name)}<small>E ${fmt(f.per[1], 1)} g, K ${fmt(f.per[2], 1)} g, F ${fmt(f.per[3], 1)} g</small></span><b>${fmt(f.per[0])} kcal<small style="display:block;text-align:right">pro 100 ${f.unit}</small></b></button></li>`;
  const same = online.q === norm(q), hits = same ? online.list : [];
  list = list.filter(f => !hits.some(h => h.id === f.id)).slice(0, 80);
  $('#results').innerHTML = (title ? `<small>${title}</small>` : '') + (list.length ? `<ul>${list.map(row).join('')}</ul>` : words.length && !hits.length ? '<p style="padding:10px 0">In der App ist dazu nichts gespeichert.</p>' : '')
    + (hits.length ? `<small>Online gefunden</small><ul>${hits.map(row).join('')}</ul>` : '')
    + (q.length < 3 ? '' : same && online.state ? `<p role="status" style="padding:10px 0">${esc(online.state)}</p>` : '')
    + (q.length < 3 || same && (hits.length || online.state === 'Suche läuft …') ? '' : '<button class="main wide" data-a="online" style="margin-top:10px;position:sticky;bottom:0">Mehr Markenprodukte online suchen</button>');
}
async function searchOnline() {
  const raw = $('#q').value.trim(), q = norm(raw);
  if (raw.length < 3 || (online.q === q && (online.list.length || online.state === 'Suche läuft …'))) return;
  const mine = online = { q, list: [], state: 'Suche läuft …' };
  results();
  try {
    const p = new URLSearchParams({ action: 'process', json: 1, search_simple: 1, search_terms: raw, tagtype_0: 'countries', tag_contains_0: 'contains', tag_0: 'germany', page_size: 40, sort_by: 'unique_scans_n', fields: 'code,product_name,product_name_de,brands,nutriments,serving_size,serving_quantity,product_quantity,product_quantity_unit' });
    const r = await fetch('https://world.openfoodfacts.org/cgi/search.pl?' + p, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw 0;
    const seen = new Set();
    mine.list = ((await r.json()).products || []).filter(x => validBarcode(String(x.code))).map(x => fromOFF(String(x.code), x)).filter(f => f.per && f.name && !seen.has(f.name + f.per) && seen.add(f.name + f.per)).slice(0, 30);
    mine.state = mine.list.length ? '' : 'Online wurde dazu nichts mit vollständigen Nährwerten gefunden. Scanne den Barcode oder leg ein eigenes Lebensmittel an.';
  } catch { mine.state = 'Die Online-Suche ist gerade nicht erreichbar. Versuch es in einer Minute noch einmal.'; }
  if (online === mine && $('#q')) results();
}
function openAmount(food, g, editId) {
  pick = { food, meal: pick.meal, editId };
  const ports = [...Object.entries(food.portions || {}).filter(x => Number(x[1]) > 0), ['100 ' + food.unit, 100]].map(([n, x]) => [n, Number(x)]);
  g ??= ports[0][1];
  // Beim Bearbeiten die Portion wählen, die glatt aufgeht
  pick.port = ports.find(x => Number.isInteger(Math.round(g / x[1] * 1000) / 1000)) || ports[0];
  pick.ports = ports;
  sheet(food.name, `<div class="four" id="vals"></div>
    <div class="chips" role="group" aria-label="Portionsgröße">${ports.map(([n, x], i) => `<button data-a="portion" data-v="${i}">${esc(n)}${n.startsWith('100 ') ? '' : ` (${fmt(x, 1)} ${food.unit})`}</button>`).join('')}</div>
    <div class="step"><button class="main" data-a="step" data-v="-1" aria-label="Eine Portion weniger">−</button><div role="status"><b id="cnt"></b><small id="cntl"></small></div><button class="main" data-a="step" data-v="1" aria-label="Eine Portion mehr">+</button></div>
    <label>Menge in ${food.unit}<input id="g" inputmode="decimal" autocomplete="off" value="${String(g).replace('.', ',')}"></label>
    ${mealChips()}
    <button class="main wide" data-a="log">${editId ? 'Änderung speichern' : 'Eintragen'}</button>
    ${editId ? '<button class="line wide" data-a="del">Eintrag löschen</button>' : S.foods.some(f => f.id === food.id) ? '<div class="chips"><button data-a="editfood">Nährwerte ändern</button><button data-a="delfood">Lebensmittel löschen</button></div>' : ''}`);
  amount();
}
// Schnelleintrag: nur Kalorien, Makros freiwillig. Gespeichert als Menge 100, damit per = Gesamtwerte.
const mealChips = () => `<div class="chips" role="group" aria-label="Mahlzeit">${MEALS.map((m, i) => `<button type="button" data-a="meal" data-v="${i}" aria-pressed="${i === pick.meal}">${m}</button>`).join('')}</div>`;
function openQuick(e) {
  pick = { meal: e ? e.meal : pick.meal, editId: e?.id };
  const v = x => x == null ? '' : esc(String(x).replace('.', ','));
  sheet(e ? 'Schnelleintrag ändern' : 'Nur Kalorien', `<form id="qf" class="stack">
    <label>Kalorien (kcal)<input id="qk" inputmode="decimal" required autocomplete="off" placeholder="z. B. 900" value="${v(e?.per[0])}"></label>
    <div class="chips">${[300, 500, 800, 1000, 1300].map(k => `<button type="button" data-a="qkcal" data-v="${k}">${k}</button>`).join('')}</div>
    <label>Bezeichnung (optional)<input id="qn" maxlength="90" autocomplete="off" placeholder="z. B. Restaurant" value="${esc(e?.name || '')}"></label>
    ${mealChips()}
    <div class="grid" style="grid-template-columns:repeat(3,minmax(0,1fr))">${['Eiweiß in g', 'Kohlenh. in g', 'Fett in g'].map((l, i) => `<label>${l}<input id="qm${i}" inputmode="decimal" autocomplete="off" value="${v(e?.given?.[i])}"></label>`).join('')}</div>
    <label class="check"><input type="checkbox" id="qe" ${!e || e.est || e.given?.every(x => x != null) ? 'checked' : ''}>Leere Makros grob schätzen</label>
    <button class="main wide">${e ? 'Änderung speichern' : 'Eintragen'}</button>${e ? '<button type="button" class="line wide" data-a="del">Eintrag löschen</button>' : ''}</form>`);
  quickHint(); if (!e) $('#qk').focus();
}
const readQuick = () => { const k = num($('#qk').value), given = [0, 1, 2].map(i => num($('#qm' + i).value)), est = $('#qe').checked && given.includes(null); return { k, given, est, macros: est ? estimateMacros(k || 0, given) : given.map(x => x ?? 0) }; };
function quickHint() { const q = readQuick(); q.macros.forEach((x, i) => $('#qm' + i).placeholder = q.est && q.k ? `ca. ${x}` : '0'); }
function setPortions(n) { $('#g').value = String(Math.round(n * pick.port[1] * 100) / 100).replace('.', ','); amount(); }
function amount() {
  const g = num($('#g').value) || 0, n = g / pick.port[1];
  $('#cnt').textContent = `${fmt(n, 2)} ×`; $('#cntl').textContent = pick.port[0];
  dlg.querySelectorAll('[data-a=portion]').forEach(b => b.setAttribute('aria-pressed', pick.ports[b.dataset.v] === pick.port));
  $('[data-a=step][data-v="-1"]').disabled = n <= .5;
  $('#vals').innerHTML = scale(pick.food.per, g).map((x, i) => `<div><b>${fmt(x, i ? 1 : 0)}</b><small>${['kcal', 'Eiweiß', 'Kohlenh.', 'Fett'][i]}</small></div>`).join('');
}
function openOwn(f = {}, hint = '') {
  pick.own = f;
  const v = i => { const x = (f.per || f.known || [])[i]; return x == null ? '' : String(x).replace('.', ','); };
  sheet(f.per ? 'Lebensmittel ändern' : 'Eigenes Lebensmittel', `${hint ? `<p>${esc(hint)}</p>` : ''}<form id="of" class="grid">
    <label class="full">Name<input id="o-name" maxlength="90" required autocomplete="off" value="${esc(f.name || '')}"></label>
    <label class="full">Werte gelten pro<select id="o-unit"><option value="g">100 g</option><option value="ml" ${f.unit === 'ml' ? 'selected' : ''}>100 ml</option></select></label>
    ${['Energie in kcal', 'Eiweiß in g', 'Kohlenhydrate in g', 'Fett in g'].map((l, i) => `<label>${l}<input id="o-${i}" inputmode="decimal" required autocomplete="off" value="${v(i)}"></label>`).join('')}
    <label class="full">Portionsgröße (optional)<input id="o-p" inputmode="decimal" autocomplete="off" value="${Object.values(f.portions || {})[0] ?? ''}"></label>
    <button class="main full">Speichern und weiter</button></form>`);
}
document.addEventListener('keydown', e => { if (e.target.id === 'q' && e.key === 'Enter') { e.preventDefault(); e.target.blur(); searchOnline(); } });
document.addEventListener('submit', e => {
  e.preventDefault();
  if (e.target.id === 'pf') {
    const { p, bad } = readProfile(), r = targetsOf(p, new Date().getFullYear());
    if (bad.length) return toast(bad[0]);
    S.profile = p;
    S.targets = S.targets.filter(t => t.from < today());
    if (r) S.targets.push({ from: today(), bmr: r.bmr, t: r.t });
    save();
    if (r) { tab = 'heute'; render(); scrollTo(0, 0); toast('Profil gespeichert.'); } else toast('Gespeichert. Für ein Tagesziel fehlen noch Angaben.');
  }
  if (e.target.id === 'of') {
    const per = [0, 1, 2, 3].map(i => num($('#o-' + i).value)), o = pick.own, q = num($('#o-p').value);
    if (per.some(x => x === null || x < 0) || per[0] > 950 || per.slice(1).some(x => x > 100)) return toast('Bitte Werte pro 100 prüfen: höchstens 950 kcal und je 100 g.');
    const f = { id: o.id || 'e' + newId(), ...(o.code && { code: o.code }), name: $('#o-name').value.trim() || 'Ohne Namen', per, unit: $('#o-unit').value, portions: q > 0 ? { '1 Portion': q } : {} };
    putFood(f); openAmount(f);
  }
  if (e.target.id === 'qf') {
    const { k, given, est, macros } = readQuick();
    if (!(k > 0 && k <= 10000) || given.some(x => x !== null && (x < 0 || x > 1000))) return toast('Bitte 1 bis 10.000 kcal und je Makro höchstens 1.000 g eingeben.');
    const data = { meal: pick.meal, name: $('#qn').value.trim() || 'Ohne genaue Angaben', per: [k, ...macros], given, est }, editId = pick.editId;
    if (editId) Object.assign(S.log.find(x => x.id === editId), data);
    else S.log.push({ id: newId(), day, food: 'quick', quick: true, unit: 'g', g: 100, ...data });
    save(); dlg.close(); tab = 'heute'; render(); toast(editId ? 'Geändert.' : `${fmt(k)} kcal eingetragen.`);
  }
  if (e.target.id === 'cf') lookup($('#bc').value.replace(/\D/g, ''));
});
function putFood(f) { S.foods = [f, ...S.foods.filter(x => x.id !== f.id)]; save(); }

// Barcode
async function openScan() {
  if (!dlg.open) pick = { meal: mealNow() };
  sheet('Barcode scannen', `<div class="cam" id="cam"><video id="video" playsinline muted autoplay></video></div><p id="cs" role="status">Kamera wird gestartet …</p>
    <button class="main wide" data-a="scan" id="retry" hidden>Kamera erneut starten</button>
    <button class="main wide" data-a="photo">Barcode fotografieren</button><button data-a="torch" id="torch" class="line wide" hidden>Licht</button><input type="file" id="photo" accept="image/*" capture="environment" hidden>
    <form id="cf" class="grid"><label class="full">Oder Nummer eintippen<input id="bc" inputmode="numeric" autocomplete="off" maxlength="17" placeholder="4001234567890"></label><button class="line full">Produkt suchen</button></form>`);
  const video = $('#video');
  const fail = t => { if (video.isConnected) { $('#cam').hidden = true; $('#torch').hidden = true; $('#retry').hidden = false; $('#cs').textContent = t; } };
  // Manche In-App-Browser antworten nie, statt die Kamera abzulehnen.
  const slow = setTimeout(() => fail('Die Kamera startet nicht. ' + camHelp()), 8000);
  let s;
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('', 'NotSupportedError');
    s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } });
    if (!video.isConnected || !dlg.open) { clearTimeout(slow); return s.getTracks().forEach(t => t.stop()); }
    stream = s; video.srcObject = s; await video.play();
    while (!video.videoWidth && video.isConnected && !$('#cam').hidden) await new Promise(r => setTimeout(r, 100));
    clearTimeout(slow);
    if (stream !== s) return;
    $('#cam').hidden = false; $('#retry').hidden = true;
    $('#torch').hidden = !s.getVideoTracks()[0].getCapabilities?.().torch;
    $('#cs').textContent = 'Halte den Barcode in den gelben Rahmen.';
    const read = await reader();
    const canvas = document.createElement('canvas');
    while (stream === s && video.isConnected) {
      const w = video.videoWidth, h = video.videoHeight;
      if (w) {
        canvas.width = w; canvas.height = Math.round(h * .6);
        canvas.getContext('2d', { willReadFrequently: true }).drawImage(video, 0, h * .2, w, h * .6, 0, 0, w, canvas.height);
        const code = await read(canvas);
        if (code && stream === s) { navigator.vibrate?.(60); return lookup(code); }
      }
      await new Promise(r => setTimeout(r, 120));
    }
  } catch (e) {
    clearTimeout(slow);
    if (!video.isConnected) return;
    stopCam();
    const n = e?.name || 'Fehler';
    fail((n === 'NotAllowedError' ? 'Dein Handy blockiert die Kamera für diese Seite. ' + camHelp() : n === 'NotFoundError' ? 'Es wurde keine Kamera gefunden.' : n === 'NotReadableError' ? 'Eine andere App benutzt gerade die Kamera. Schließ sie und starte die Kamera erneut.' : 'Die Kamera startet nicht. ' + camHelp()) + ` (${n})`);
  }
}
function camHelp() {
  const ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua) || (/Mac/.test(ua) && navigator.maxTouchPoints > 1);
  let framed = true; try { framed = self !== top; } catch { /* fremder Rahmen */ }
  if (framed) return 'Diese Seite läuft in einer anderen App. Öffne sie direkt in Safari oder Chrome: meaverz.github.io/BMI-Baendiger';
  return (ios ? 'Öffne die Seite direkt in Safari, nicht in WhatsApp oder einer anderen App. Erlaube die Kamera unter Einstellungen → Apps → Safari → Kamera.'
    : 'Öffne die Seite direkt in Chrome, nicht in WhatsApp oder einer anderen App. Tippe neben der Adresse auf das Symbol und erlaube unter Berechtigungen die Kamera.') + ' Fotografieren klappt meist trotzdem.';
}
function stopCam() { stream?.getTracks().forEach(t => t.stop()); stream = null; }
let readerP;
// Eingebauter Scanner (Android/Chrome) oder ZXing (iPhone und andere Browser)
const reader = () => readerP ||= (async () => {
  const formats = ['ean_13', 'ean_8', 'upc_a'];
  try {
    const have = await BarcodeDetector.getSupportedFormats();
    if (have.includes('ean_13')) {
      const det = new BarcodeDetector({ formats: formats.filter(f => have.includes(f)) });
      return async c => { try { return (await det.detect(c)).map(x => x.rawValue).find(validBarcode); } catch { return null; } };
    }
  } catch { /* nicht vorhanden */ }
  await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'vendor/zxing.min.js'; s.onload = ok; s.onerror = no; document.head.append(s); });
  const r = new ZXing.MultiFormatReader(), F = ZXing.BarcodeFormat;
  r.setHints(new Map([[ZXing.DecodeHintType.POSSIBLE_FORMATS, [F.EAN_13, F.EAN_8, F.UPC_A]], [ZXing.DecodeHintType.TRY_HARDER, true]]));
  return async c => { try { const t = r.decodeWithState(new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(new ZXing.HTMLCanvasElementLuminanceSource(c)))).getText(); return validBarcode(t) ? t : null; } catch { return null; } };
})().catch(e => { readerP = null; throw e; });
async function scanPhoto(file) {
  stopCam(); toast('Foto wird gelesen …');
  try {
    const img = await createImageBitmap(file), read = await reader();
    // ganzes Bild, dann Ausschnitte aus der Mitte, falls der Barcode klein ist
    for (const part of [1, .6, .35]) for (const size of [1000, 1800]) {
      const w = img.width * part, h = img.height * part, k = Math.min(1, size / Math.max(w, h)), c = document.createElement('canvas');
      c.width = w * k; c.height = h * k; c.getContext('2d').drawImage(img, (img.width - w) / 2, (img.height - h) / 2, w, h, 0, 0, c.width, c.height);
      const code = await read(c); if (code) return lookup(code);
    }
  } catch { /* Meldung unten */ }
  toast('Kein Barcode erkannt. Fotografier ihn gerade und aus der Nähe oder tipp die Nummer ein.');
}
async function lookup(code) {
  if (!validBarcode(code)) return toast('Diese Nummer stimmt nicht. Bitte alle 8, 12 oder 13 Ziffern prüfen.');
  const known = S.foods.find(f => f.code === code);
  if (known) return openAmount(known);
  sheet('Produkt wird gesucht', `<p role="status">Barcode ${code}</p>`);
  const mark = dlg.firstChild, still = () => dlg.open && dlg.firstChild === mark;
  const own = (hint, f = {}) => still() && openOwn({ id: 'c' + code, code, ...f }, hint);
  try {
    const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=product_name,product_name_de,brands,nutriments,serving_size,serving_quantity,product_quantity,product_quantity_unit`, { signal: AbortSignal.timeout(12000) });
    if (!r.ok && r.status !== 404) throw 0;
    const j = await r.json();
    if (!j.product || j.status === 0) return own('Dieses Produkt ist noch nicht in der Datenbank. Übertrag die Werte einmal von der Packung, danach erkennt die App den Barcode.');
    const f = fromOFF(code, j.product);
    if (!f.per || !f.name) return own('Beim Produkt fehlen Angaben in der Datenbank. Bitte von der Packung ergänzen.', { name: f.name, known: f.per || f.known, unit: f.unit, portions: f.portions });
    if (still()) { putFood(f); openAmount(f); }
  } catch {
    const b = BRANDS.find(f => f.code === code);
    if (b && still()) return openAmount(b);
    own('Die Produktdatenbank ist gerade nicht erreichbar. Du kannst die Werte von der Packung eintragen oder es später noch einmal scannen.');
  }
}

// Freunde
const pageUrl = () => location.href.split('#')[0].split('?')[0];
async function shareText(url, text) {
  if (navigator.share) { try { return await navigator.share({ title: 'BMI Bändiger', text, url }); } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(url); toast('Link kopiert.'); }
  catch { sheet('Link kopieren', `<label>Markieren und kopieren<input id="lnk" readonly value="${esc(url)}"></label>`); $('#lnk').select(); }
}
function importHash(text) {
  const m = String(text).match(/#(teilen|gruppe)=([\w-]+)/);
  if (!m) return false;
  tab = 'freunde';
  if (m[1] === 'gruppe') {
    render();
    if (!hasServer()) toast('Der Gruppenabgleich ist in dieser App nicht eingerichtet.');
    else if (S.group) toast('Du bist schon in einer Gruppe. Verlasse sie zuerst.');
    else { $('#code').value = m[2].toUpperCase().slice(0, 12); toast('Tippe auf Beitreten, um deine Prozentwerte mit der Gruppe zu teilen.'); }
    return true;
  }
  const f = decode(m[2]);
  if (!f) { render(); toast('Dieser Link ist unvollständig oder beschädigt.'); return true; }
  if (f.i === S.me) { render(); toast('Das ist dein eigener Link.'); return true; }
  const old = S.friends.find(x => x.i === f.i);
  S.friends = [...S.friends.filter(x => x.i !== f.i), { ...f, d: Object.fromEntries(Object.entries({ ...old?.d, ...f.d }).sort().slice(-60)) }];
  save(); render(); toast(`Werte von ${f.n} übernommen.`);
  return true;
}
// Tagesbild: letzter Tag vor heute mit Einträgen
const lastFullDay = () => S.log.reduce((a, e) => e.day < today() && e.day > a ? e.day : a, '');
async function drawCard(k, details) {
  await Promise.all(['900 90px Archivo', '600 40px Archivo'].map(f => document.fonts.load(f))).catch(() => {});
  const c = document.createElement('canvas'), x = c.getContext('2d'), W = 1080, H = 1350, L = 110, R = W - 110;
  c.width = W; c.height = H;
  const v = sum(entries(k)), T = targetFor(k), p = dayPct(k);
  const ink = '#141208', soft = '#5f5a45';
  const text = (s, px, y, size, weight = 600, color = ink, align = 'left', max = R - L) => {
    x.font = `${weight} ${size}px Archivo, Helvetica, Arial, sans-serif`; x.fillStyle = color; x.textAlign = align; x.fillText(s, px, y, max);
  };
  const rect = (a, b, w, h, color) => { x.fillStyle = color; x.fillRect(a, b, w, h); };
  rect(0, 0, W, H, '#ffd02e');
  rect(60, 60, W - 120, H - 190, ink); rect(68, 68, W - 136, H - 206, '#fff');
  text(S.profile.name || 'Mein Tag', L, 170, 84, 900);
  text(fromKey(k).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), L, 228, 38, 500, soft);
  rect(L, 262, R - L, 26, ink);
  text('Treffer', L, 350, 42, 800); text(String(score(p)), L - 6, 510, 190, 900);
  text('100 = alle Ziele genau getroffen', R, 462, 32, 500, soft, 'right', 540);
  text(`${p[4]} % vom Grundumsatz gegessen`, R, 508, 32, 500, soft, 'right', 540);
  rect(L, 545, R - L, 14, ink);
  MACROS.forEach((m, i) => {
    const y = 625 + i * 140, u = i ? 'g' : 'kcal';
    text(m, L, y, 46, 800, ink, 'left', 330);
    if (details) text(`${fmt(v[i])} von ${fmt(T.t[i])} ${u}`, R - 170, y, 34, 500, soft, 'right', 330);
    text(`${p[i]} %`, R, y, 50, 850, ink, 'right', 160);
    rect(L, y + 24, R - L, 34, '#efeadb'); rect(L, y + 24, (R - L) * Math.min(1, p[i] / 150), 34, ink);
    rect(L + (R - L) * 2 / 3 - 3, y + 16, 7, 50, '#d92b12');
  });
  text('Rote Linie = Tagesziel (100 %)', L, 1172, 30, 500, soft);
  text('BMI Bändiger', L - 50, 1290, 46, 900);
  return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('Bild')), 'image/png'));
}
let cardFile = null, cardRun = 0;
async function updateCard(k) {
  const run = ++cardRun, img = $('#cardimg'), btn = $('#cardgo');
  btn.disabled = true;
  try {
    const b = await drawCard(k, $('#carddet').checked);
    if (run !== cardRun || !img.isConnected) return;
    cardFile = new File([b], `bmi-baendiger-${k}.png`, { type: 'image/png' });
    URL.revokeObjectURL(img.src); img.src = URL.createObjectURL(b); btn.disabled = false;
  } catch { toast('Das Bild konnte nicht erstellt werden.'); }
}
function openCard() {
  const k = lastFullDay();
  if (!k) return toast('Es gibt noch keinen abgeschlossenen Tag mit Einträgen. Ab morgen klappt es mit dem heutigen.');
  if (!dayPct(k)) return toast('Füll zuerst dein Profil aus, dann gibt es Prozentwerte.');
  sheet('Tagesbild', `<img id="cardimg" alt="Zusammenfassung für ${dayName(k)}" style="display:block;width:100%;max-height:56dvh;object-fit:contain;aspect-ratio:4/5">
    <label class="check"><input type="checkbox" id="carddet" data-day="${k}">Auch Kalorien und Gramm zeigen</label>
    <button class="main wide" id="cardgo" data-a="sendcard" disabled>Bild teilen</button><button class="line wide" data-a="savecard">Bild speichern</button>`);
  updateCard(k);
}
function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function rpc(fn, body) {
  const key = CONFIG.supabaseKey;
  const r = await fetch(`${CONFIG.supabaseUrl.replace(/\/$/, '')}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: key, ...(key.startsWith('eyJ') && { Authorization: 'Bearer ' + key }) }, body: JSON.stringify(body), signal: AbortSignal.timeout(12000) });
  const t = await r.text();
  if (!r.ok) throw new Error(t);
  return t ? JSON.parse(t) : null;
}
let syncing = null, again = false;
function sync() {
  if (!S.group || !hasServer()) return Promise.resolve();
  if (syncing) { again = true; return syncing; }
  const g = S.group;
  return syncing = rpc('makro_sync', { p_group: g, p_member: S.me, p_secret: S.secret, p_name: S.profile.name || 'Ohne Namen', p_days: recentDays(14) })
    .then(l => { if (S.group !== g) return; live = (Array.isArray(l) ? l : []).map(cleanFriend).filter(Boolean); syncInfo = `Abgeglichen um ${new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr`; },
      e => { syncInfo = /Gruppe ist voll/.test(e.message) ? 'Diese Gruppe ist voll (30 Personen).' : 'Abgleich gerade nicht möglich. Deine Einträge sind sicher gespeichert.'; })
    .then(() => { syncing = null; if (tab === 'freunde' && !['paste', 'code'].includes(document.activeElement.id)) render(); if (again) { again = false; return sync(); } });
}
function setGroup(code) {
  if (!S.profile.name) { tab = 'profil'; render(); $('#p-name').focus(); return toast('Trag zuerst deinen Namen ein, damit Freunde dich erkennen.'); }
  S.group = code; syncInfo = 'Wird abgeglichen …'; save(); render(); sync();
}

// Aktionen
const acts = {
  close: () => dlg.close(),
  tab(v) { tab = v; render(); scrollTo(0, 0); if (v === 'freunde') sync(); },
  shift(v) { day = shiftDay(day, +v); render(); },
  day(v) { day = v; render(); },
  add: v => openAdd(v === undefined ? mealNow() : +v),
  scan: openScan,
  own: () => openOwn(),
  quick: () => openQuick(),
  qkcal(v) { $('#qk').value = v; quickHint(); },
  online: searchOnline,
  food(v) {
    const f = allFoods().find(x => x.id === v);
    if (online.list.includes(f) && !BRANDS.some(b => b.id === v)) putFood(f); // für später merken
    openAmount(f);
  },
  portion(v) { pick.port = pick.ports[v]; setPortions(1); },
  // ganze Schritte, unter 1 noch eine halbe Portion
  step(v) { const n = Math.round((num($('#g').value) || 0) / pick.port[1] * 1000) / 1000; setPortions(v > 0 ? Math.floor(n) + 1 : n > 1 ? Math.ceil(n) - 1 : Math.min(n, .5)); },
  meal(v) { pick.meal = +v; dlg.querySelectorAll('[data-a=meal]').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === v)); },
  log() {
    const g = num($('#g').value), { food, meal, editId } = pick;
    if (!(g > 0 && g <= 10000)) return toast('Bitte eine Menge zwischen 1 und 10.000 eingeben.');
    if (editId) Object.assign(S.log.find(e => e.id === editId), { g, meal });
    else S.log.push({ id: newId(), day, meal, food: food.id, name: food.name, per: food.per, unit: food.unit, g });
    save(); dlg.close(); if (tab !== 'heute') tab = 'heute'; render(); toast(editId ? 'Geändert.' : `${food.name} eingetragen.`);
  },
  edit(v) {
    const e = S.log.find(x => x.id === v);
    if (e.quick) return openQuick(e);
    const f = allFoods().find(x => x.id === e.food);
    pick = { meal: e.meal }; openAmount({ id: e.food, name: e.name, per: e.per, unit: e.unit, portions: f?.portions }, e.g, e.id);
  },
  del() {
    const i = S.log.findIndex(e => e.id === pick.editId), [e] = S.log.splice(i, 1);
    save(); dlg.close(); render(); toast('Eintrag gelöscht.', 'Rückgängig', () => { S.log.splice(i, 0, e); save(); render(); });
  },
  editfood: () => openOwn(pick.food),
  delfood() { const f = pick.food; S.foods = S.foods.filter(x => x.id !== f.id); save(); dlg.close(); toast('Lebensmittel gelöscht.', 'Rückgängig', () => putFood(f)); },
  copy(v) { const add = entries(shiftDay(day, -1)).filter(e => e.meal === +v).map(e => ({ ...e, id: newId(), day })); S.log.push(...add); save(); render(); toast('Vom Vortag übernommen.', 'Rückgängig', () => { S.log = S.log.filter(e => !add.includes(e)); save(); render(); }); },
  photo: () => $('#photo').click(),
  torch(_, b) { const on = b.getAttribute('aria-pressed') !== 'true'; stream?.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: on }] }).then(() => b.setAttribute('aria-pressed', on)).catch(() => {}); },
  share() {
    const d = recentDays(7);
    if (!Object.keys(d).length) return toast(S.targets.length ? 'Trag zuerst etwas ein, dann kannst du es teilen.' : 'Füll zuerst dein Profil aus, dann gibt es Prozentwerte.');
    return shareText(`${pageUrl()}#teilen=${encode({ i: S.me, n: S.profile.name || 'Ohne Namen', d })}`, 'So nah bin ich an meinen Makro-Zielen:');
  },
  paste() { if (!importHash($('#paste').value)) toast('Das ist kein Link aus dieser App.'); },
  unfriend(v) { const old = S.friends; S.friends = old.filter(f => f.i !== v); save(); render(); toast('Entfernt.', 'Rückgängig', () => { S.friends = old; save(); render(); }); },
  newgroup() { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; setGroup([...crypto.getRandomValues(new Uint8Array(12))].map(b => A[b % 32]).join('')); },
  join() { const c = $('#code').value.trim().toUpperCase(); /^[A-Z2-9]{12}$/.test(c) ? setGroup(c) : toast('Der Code hat 12 Zeichen.'); },
  invite: () => shareText(`${pageUrl()}#gruppe=${S.group}`, 'Vergleich deine Makros mit uns:'),
  sync: () => sync(),
  async leave() {
    clearTimeout(syncTimer); again = false; await syncing;
    try { await rpc('makro_leave', { p_group: S.group, p_member: S.me, p_secret: S.secret }); S.group = null; live = []; save(); render(); toast('Gruppe verlassen. Deine Werte sind dort gelöscht.'); }
    catch { toast('Verlassen gerade nicht möglich. Versuch es später noch einmal.'); }
  },
  card: openCard,
  async sendcard() {
    const data = { files: [cardFile] };
    if (navigator.canShare?.(data)) { try { return await navigator.share(data); } catch (e) { if (e.name === 'AbortError') return; } }
    acts.savecard(); toast('Teilen geht in diesem Browser nicht direkt. Das Bild wurde stattdessen heruntergeladen.');
  },
  savecard() { if (cardFile) download(cardFile, cardFile.name); },
  export: () => download(new Blob([JSON.stringify(S)], { type: 'application/json' }), `makro-sicherung-${today()}.json`),
  import: () => $('#file').click(),
};
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b) { if (b.closest('form')) e.preventDefault(); acts[b.dataset.a](b.dataset.v, b); } });

// Start
function fromUrl() { if (importHash(location.hash)) { history.replaceState(null, '', pageUrl()); return true; } }
addEventListener('hashchange', fromUrl);
addEventListener('storage', e => { if (e.key === KEY && e.newValue) { S = { ...S, ...JSON.parse(e.newValue) }; if (tab !== 'profil') render(); } });
let seen = today();
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return stopCam();
  if (seen !== today()) { if (day === seen) day = today(); seen = today(); if (tab !== 'profil') render(); }
  sync();
});
setInterval(() => { if (tab === 'freunde' && !document.hidden && !dlg.open) sync(); }, 30000);
if (!fromUrl()) render();
try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { savedOk = false; render(); }
sync();
navigator.storage?.persist?.().catch(() => {});
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
