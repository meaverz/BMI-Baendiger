// node test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const src = ['foods.js', 'brands.js', 'core.js'].map(f => readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n');
const m = new Function(src + ';return {FOODS,BRANDS,estimateMacros,bmrOf,targetsOf,score,validBarcode,fromOFF,encode,decode,shiftDay,sum}')();

assert.equal(m.bmrOf({ sex: 'm', weight: 80, height: 180, born: 1997 }, 2027), 1780);
assert.equal(m.bmrOf({ sex: 'w', weight: 60, height: 165, born: 1997 }, 2027), 1320);
assert.equal(m.bmrOf({ sex: 'm', bmr: 1700 }, 2027), 1700);
assert.equal(m.bmrOf({ sex: 'm' }, 2027), null);
const t = m.targetsOf({ sex: 'm', weight: 80, height: 180, born: 1997, activity: 1.55, goal: -15 }, 2027);
assert.deepEqual(t.t, [2345, 128, 283, 78]);
assert.equal(m.targetsOf({ sex: 'm', weight: 60, height: 175, born: 2011, goal: -15 }, 2027).t[0], m.targetsOf({ sex: 'm', weight: 60, height: 175, born: 2011 }, 2027).t[0]);
assert.equal(m.score([100, 100, 100, 100, 150]), 100);
assert.equal(m.score([120, 80, 120, 80, 1]), 80);
assert.equal(m.score([0, 0, 0, 0, 0]), 0);
assert.deepEqual(m.estimateMacros(1000, [null, null, null]), [43, 108, 44]);
assert.deepEqual(m.estimateMacros(1000, [50, null, null]), [50, 104, 43]);
assert.deepEqual(m.estimateMacros(300, [90, null, 1]), [90, 0, 1]);
assert.deepEqual(m.estimateMacros(500, [10, 20, 30]), [10, 20, 30]);
for (const c of ['4006381333931', '96385074', '036000291452']) assert(m.validBarcode(c), c);
for (const c of ['4006381333932', '123', 'abc']) assert(!m.validBarcode(c), c);
const p = m.fromOFF('4006381333931', { product_name: 'Riegel', brands: 'Marke, X', nutriments: { 'energy-kj_100g': 1500, proteins_100g: '20', carbohydrates_100g: 40, fat_100g: 12 }, serving_quantity: '45' });
assert.deepEqual([p.name, p.per, p.portions], ['Riegel (Marke)', [358.5, 20, 40, 12], { '1 Portion': 45 }]);
assert.equal(m.fromOFF('1', { nutriments: {} }).per, null);
const f = { i: 'abcdefgh12', n: 'Jürgen 💪', d: { '2027-01-01': [90, 80, 70, 60, 120] } };
assert.deepEqual(m.decode(m.encode(f)), f);
assert.equal(m.decode('kaputt'), null);
assert.equal(m.decode(m.encode({ i: '"><img src=x>', n: 'x', d: {} })), null);
assert.equal(m.shiftDay('2027-03-28', 1), '2027-03-29');
assert.equal(m.shiftDay('2027-01-01', -1), '2026-12-31');
// Plausibilität der Beispiele: kcal ≈ 4·E + 4·K + 9·F (Ballaststoffe und Alkohol erlauben Abweichung)
assert.equal(new Set(m.FOODS.map(x => x.name)).size, m.FOODS.length);
for (const x of m.FOODS) {
  const [k, e, c, fat] = x.per, calc = 4 * e + 4 * c + 9 * fat;
  if (!/Bier, Pils|Wein|Chia/.test(x.name)) assert(Math.abs(k - calc) <= Math.max(14, k * .13), `${x.name}: ${k} statt ${calc.toFixed(0)}`);
}
for (const x of m.BRANDS) assert(m.validBarcode(x.code) && x.name && x.per.length === 4 && x.per.every(v => v >= 0), x.code);
assert.equal(new Set(m.BRANDS.map(x => x.code)).size, m.BRANDS.length);
console.log(`ok, ${m.BRANDS.length} Markenprodukte, ${m.FOODS.length} Lebensmittel geprüft`);
