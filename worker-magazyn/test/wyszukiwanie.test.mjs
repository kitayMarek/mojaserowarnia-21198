// Testy wyszukiwania z zgłoszenia testera (19.12.2026). Uruchomienie: node worker-magazyn/test/wyszukiwanie.test.mjs
import assert from 'node:assert/strict';
import { szukajPrzepisow } from '../src/przepisy.js';
import { kartaKultury, szukajKultur } from '../src/kultury.js';

const nazwy = (z, o = {}) => szukajPrzepisow({ zapytanie: z, limit: 30, ...o }).wyniki.map((w) => w.nazwa);
const zawiera = (lista, ...n) => n.forEach((x) => assert.ok(lista.some((l) => l.startsWith(x)), `brak ${x} w: ${lista.join(', ')}`));

const twardy = nazwy('ser twardy');
zawiera(twardy, 'Gouda', 'Cheddar', 'Emmental', 'Gruyère', 'Parmezan');
assert.ok(!twardy.slice(0, 5).some((n) => /Gorgonzola|Topiony/.test(n)), 'Gorgonzola/Topiony nie mogą być w pierwszej piątce');

const zolty = nazwy('ser żółty');
zawiera(zolty, 'Gouda', 'Cheddar', 'Emmental', 'Gruyère', 'Parmezan');
assert.ok(!zolty.slice(0, 5).includes('Ser Topiony (Parowany)'));

zawiera(nazwy('ser pleśniowy'), 'Camembert', 'Gorgonzola', 'Roquefort');
zawiera(nazwy('ser świeży'), 'Mozzarella', 'Ricotta');
zawiera(nazwy('ser topiony'), 'Ser Topiony');

const maslo = (z) => { const k = kartaKultury({ nazwa: z }); return k.znaleziono === false ? null : k.nazwa ?? k.kultura?.nazwa; };
for (const z of ['MA 4001', 'choozit ma4001', 'Choozit MA 4001', 'ma4001', 'choozit-ma-4001', 'CHOOZIT MA4001']) {
  const k = kartaKultury({ nazwa: z });
  assert.notEqual(k.znaleziono, false, `kultura nie znaleziona dla: ${z}`);
  assert.match(JSON.stringify(k).slice(0, 400), /MA 4001/, z);
}
const brak = kartaKultury({ nazwa: 'choozit ma9999' });
assert.equal(brak.znaleziono, false);
// przy braku trafienia podobne nazwy mają zawierać rodzinę MA, nie przypadkowe Choozity
const podobne = kartaKultury({ nazwa: 'choozit ma 4002' }).podobne_nazwy;
assert.ok(podobne.some((n) => /MA 4001/.test(n)), `podobne: ${podobne}`);

// 22.12.2026: odmiana krótkich nazw, kultury spoza polskich sklepów i pytania o coś, co kulturą nie jest
zawiera(nazwy('goudę'), 'Gouda');
zawiera(nazwy('fetę'), 'Feta');
zawiera(nazwy('przepis na fety'), 'Feta Grecka', 'Feta Bułgarska');
const kultury = (z) => szukajKultur({ zapytanie: z, limit: 20 });
assert.equal(kultury('kultury do goudy').znaleziono, kultury('gouda').znaleziono);
assert.ok(kultury('fety').znaleziono > 0);
const flora = kultury('Flora Danica do goudy');
assert.match(flora.zamiast.uwaga, /nie sprzedaje żaden sklep/);
assert.match(flora.zamiast.strona, /kultury\/flora-danica/);
assert.ok(flora.wyniki.length && flora.wyniki.every((w) => w.zamiennik_do_sera.includes('gouda')));
for (const z of ['MM100', 'MM 100', 'mm-100']) assert.ok(kultury(z).znaleziono > 0, z);
assert.equal(kultury('MM 100').zamiast.strona, undefined);
for (const [z, strona] of [['podpuszczka', /gdzie-kupic-podpuszczke/], ['chlorek wapnia', /chlorek-wapnia/], ['lipaza', /slownik\.html\?[^#]+#lipaza/], ['kwas cytrynowy', /mozzarella/], ['kultura do ricotty', /ricotta/]]) {
  const w = kultury(z);
  assert.equal(w.znaleziono, 0, z);
  assert.match(w.wyjasnienie.strona, strona);
}
assert.ok(kultury('sery podpuszczkowe').znaleziono > 0, 'rodzaj sera to nie pytanie o podpuszczkę');
assert.equal(kultury('gouda').zamiast, undefined);
assert.ok(kultury('bzdura').podpowiedz);

console.log('OK: wyszukiwanie przepisów i kultur');
