// Reine Rechenlogik ohne Oberfläche (wird auch von test.mjs geprüft).
const ACTIVITY = [[1.2, 'Kaum: überwiegend sitzend'], [1.375, 'Leicht: 1 bis 3 Mal Sport pro Woche'], [1.55, 'Mittel: 3 bis 5 Mal Sport pro Woche'], [1.725, 'Hoch: 6 bis 7 Mal Sport pro Woche'], [1.9, 'Sehr hoch: körperliche Arbeit und Sport']];
const GOALS = [[-15, 'Abnehmen (15 % weniger)'], [0, 'Gewicht halten'], [10, 'Zunehmen (10 % mehr)']];

const num = v => { const n = parseFloat(String(v ?? '').trim().replace(',', '.')); return Number.isFinite(n) ? n : null; };
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const pad = n => String(n).padStart(2, '0');
const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d, 12); };
const shiftDay = (k, n) => { const d = fromKey(k); d.setDate(d.getDate() + n); return dayKey(d); };

// Grundumsatz nach Mifflin-St Jeor, außer es ist ein eigener Wert eingetragen.
function bmrOf(p, year) {
  if (p.bmr) return p.bmr;
  if (!p.sex || !p.weight || !p.height || !p.born) return null;
  return Math.round(10 * p.weight + 6.25 * p.height - 5 * (year - p.born) + (p.sex === 'm' ? 5 : -161));
}
function targetsOf(p, year) {
  const bmr = bmrOf(p, year);
  if (!bmr) return null;
  const minor = p.born && year - p.born <= 18; // nur das Jahr ist bekannt: 18 zählt vorsichtig mit
  const tdee = bmr * (p.activity || 1.375);
  const goal = minor ? Math.max(0, p.goal || 0) : p.goal || 0;
  const k = Math.round(p.kcal || tdee * (1 + goal / 100));
  const protein = Math.round(p.weight ? p.weight * (p.proteinKg || 1.6) : k * 0.2 / 4);
  const fat = Math.round(k * (p.fatPct || 30) / 100 / 9);
  const carbs = Math.max(0, Math.round((k - protein * 4 - fat * 9) / 4));
  return { bmr, tdee: Math.round(tdee), minor: !!minor, t: [k, protein, carbs, fat] };
}
const scale = (per, g) => per.map(x => x * g / 100);
const sum = list => list.reduce((a, e) => scale(e.per, e.g).map((x, i) => x + a[i]), [0, 0, 0, 0]);
const pct = (v, t) => t > 0 ? Math.round(v / t * 100) : 0;

// Treffer: 100 = alle vier Ziele genau erreicht. Zu viel zählt genauso als Abstand wie zu wenig.
const score = d => Math.round(d.slice(0, 4).reduce((a, x) => a + Math.max(0, 100 - Math.abs(x - 100)), 0) / 4);

// Schnelleintrag: fehlende Makros aus den restlichen Kalorien schätzen.
// Annahme für auswärts essen: 17 % Eiweiß, 43 % Kohlenhydrate, 40 % Fett.
function estimateMacros(kcal, given) {
  const share = [.17, .43, .40], per = [4, 4, 9];
  const rest = Math.max(0, kcal - given.reduce((a, x, i) => a + (x ?? 0) * per[i], 0));
  const open = given.reduce((a, x, i) => a + (x == null ? share[i] : 0), 0);
  return given.map((x, i) => x ?? Math.round(rest * share[i] / open / per[i]));
}

function validBarcode(s) {
  if (!/^(\d{8}|\d{12}|\d{13})$/.test(s)) return false;
  const d = [...s].map(Number), check = d.pop();
  return (10 - d.reverse().reduce((a, x, i) => a + x * (i % 2 ? 1 : 3), 0) % 10) % 10 === check;
}

// Open Food Facts -> eigenes Format. per = null, wenn Nährwerte fehlen.
function fromOFF(code, p) {
  const n = p.nutriments || {}, g = k => num(n[k + '_100g']);
  let k = g('energy-kcal');
  if (k === null) { const kj = g('energy-kj') ?? g('energy'); if (kj !== null) k = kj / 4.184; }
  const r = x => Math.round(x * 10) / 10;
  const raw = [k, g('proteins'), g('carbohydrates'), g('fat')];
  const ok = raw.every(x => x !== null && x >= 0) && raw[0] <= 950 && raw.slice(1).every(x => x <= 100);
  const plain = t => String(t || '').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&amp;/g, '&').trim();
  const title = plain(p.product_name_de || p.product_name), brand = plain(String(p.brands || '').split(',')[0]);
  const portions = {}, q = num(p.serving_quantity), pack = num(p.product_quantity);
  if (q > 0 && q <= 2000) portions['1 Portion'] = q;
  if (pack > 0 && pack <= 2000 && pack !== q) portions['1 Packung'] = pack;
  const unit = /ml|cl|\bl\b/i.test(p.product_quantity_unit || p.serving_size || '') ? 'ml' : 'g';
  return { id: 'c' + code, code, name: (brand && !title.toLowerCase().includes(brand.toLowerCase()) ? `${title} (${brand})` : title).slice(0, 90), per: ok ? raw.map(r) : null, known: raw.map(x => x === null ? null : r(x)), portions, unit };
}

// Fremde Daten (Links, Server) nur nach strenger Prüfung übernehmen.
const DATE = /^\d{4}-\d\d-\d\d$/;
function cleanFriend(o) {
  if (!o || typeof o.i !== 'string' || !/^[\w-]{8,64}$/.test(o.i) || !o.d || typeof o.d !== 'object') return null;
  const d = Object.create(null);
  for (const [k, v] of Object.entries(o.d).slice(0, 60)) if (DATE.test(k) && Array.isArray(v) && v.length >= 5) d[k] = v.slice(0, 5).map(x => clamp(Math.round(Number(x)) || 0, 0, 999));
  return { i: o.i, n: String(o.n || 'Ohne Namen').slice(0, 30), d: { ...d } };
}
const encode = o => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function decode(s) {
  try { return cleanFriend(JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))))); } catch { return null; }
}
