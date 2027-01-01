// Erzeugt brands.js aus Open Food Facts: node tools/marken.mjs (dauert wegen des Anfragelimits etwa 15 Minuten)
// Nur einzelne Marken ergänzen: node tools/marken.mjs Alpro Oatly
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const core = new Function(readFileSync(new URL('../core.js', import.meta.url), 'utf8') + ';return {fromOFF,validBarcode}')();
const MARKEN = ['Milka', 'Haribo', 'Ferrero', 'Kinder', 'Ritter Sport', 'Lindt', 'Nutella', 'Snickers', 'Oreo', 'Leibniz', 'Manner', 'Katjes', 'Ehrmann', 'Müller', 'Danone', 'Zott', 'Landliebe', 'Weihenstephan', 'Arla', 'Exquisa', 'Philadelphia', 'Leerdammer', 'Babybel', 'Milbona', 'Alpro', 'Oatly', 'Vemondo', 'Rügenwalder', 'Like Meat', 'Gutfried', 'ja!', 'Gut & Günstig', 'K-Classic', 'Rewe Bio', 'dmBio', 'Barebells', 'ESN', 'More Nutrition', 'Dr. Oetker', 'Wagner', 'Iglo', 'Frosta', 'McCain', 'Knorr', 'Maggi', 'Barilla', 'Heinz', 'Bertolli', 'Homann', 'Golden Toast', 'Harry', 'Wasa', 'Kölln', 'Kelloggs', 'Seitenbacher', 'Coca-Cola', 'Fanta', 'Red Bull', 'Monster', 'Pringles', 'Funny-frisch', 'Lorenz', 'Magnum', 'Ben Jerry'];
const F = 'code,product_name,product_name_de,brands,nutriments,serving_size,serving_quantity,product_quantity,product_quantity_unit';
const norm = s => s.toLowerCase().replace(/[^a-zäöüß0-9]/g, '');
const out = new Map(), names = new Set(), sleep = ms => new Promise(r => setTimeout(r, ms));
const only = process.argv.slice(2);
if (only.length) for (const b of new Function(readFileSync(new URL('../brands.js', import.meta.url), 'utf8') + ';return BRANDS')()) { out.set(b.code, [b.code, b.name, ...b.per, b.portions, b.unit]); names.add(norm(b.name)); }
for (const m of only.length ? only : MARKEN) {
  const q = new URLSearchParams({ action: 'process', json: 1, search_simple: 1, search_terms: m, tagtype_0: 'countries', tag_contains_0: 'contains', tag_0: 'germany', page_size: 50, sort_by: 'unique_scans_n', fields: F });
  let list = null;
  for (let t = 0; t < 3 && !list; t++) {
    try { list = JSON.parse(execFileSync('curl', ['-sf', '-m', '40', '-A', 'nutrition-app-build/1.0', 'https://world.openfoodfacts.org/cgi/search.pl?' + q], { maxBuffer: 1e8 })).products; } catch { await sleep(15000); }
    await sleep(6500);
  }
  let n = 0;
  for (const p of list || []) {
    if (n >= 16) break;
    if (!core.validBarcode(String(p.code)) || !norm([].concat(p.brands || '').join()).includes(norm(m).slice(0, 8))) continue;
    const f = core.fromOFF(p.code, p);
    if (!f.per || !/\p{L}{3}/u.test(f.name) || f.name.startsWith('(') || out.has(f.code)) continue;
    const [k, e, c, fat] = f.per, calc = 4 * e + 4 * c + 9 * fat;
    if (Math.abs(k - calc) > Math.max(15, k * .15)) continue; // unplausible Angaben weglassen
    const key = norm(f.name); if (names.has(key)) continue;
    names.add(key); out.set(f.code, [f.code, f.name, ...f.per, f.portions, f.unit]); n++;
  }
  console.log(m, list ? n : 'FEHLER');
}
writeFileSync(new URL('../brands.js', import.meta.url), `// Gängige Markenprodukte. Quelle: Open Food Facts (ODbL), erzeugt mit tools/marken.mjs.\n// [Barcode, Name, kcal, Eiweiß, Kohlenhydrate, Fett, Portionen, Einheit]\nconst BRANDS = [\n${[...out.values()].map(x => '  ' + JSON.stringify(x)).join(',\n')}\n].map(([code, name, k, p, c, f, portions, unit]) => ({ id: 'c' + code, code, name, per: [k, p, c, f], portions, unit }));\n`);
console.log('gesamt', out.size);
