// Testy wyszukiwania z zgłoszenia testera (19.12.2026). Uruchomienie: node worker-magazyn/test/wyszukiwanie.test.mjs
import assert from 'node:assert/strict';
import { szukajPrzepisow } from '../src/przepisy.js';
import { kartaKultury } from '../src/kultury.js';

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

console.log('OK: wyszukiwanie przepisów i kultur');
