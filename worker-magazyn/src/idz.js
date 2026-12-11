/**
 * dane.mojaserowarnia.pl/idz/<numer oferty>?z=<aplikacja> dolicza kliknięcie i odsyła 302 do sklepu
 * (od 0.11.0, 11.12.2026; wzór: Moja Pasza, worker-magazyn/src/idz.js).
 *
 * Przekierowuje TYLKO na adres oferty z naszej bazy kultur (ofertaPoId), więc nie da się nim
 * przekierować nigdzie indziej. Dopisuje utm_source=mojaserowarnia, a z ?z= także
 * utm_medium=aplikacja i utm_campaign=<z>, żeby sklep widział u siebie, skąd przyszedł klient.
 *
 * Liczy same sumy (oferta, sklep, aplikacja, dzień; pomiar.js zliczOferty). Nie liczy HEAD,
 * wstępnego ładowania, robotów, pobieraczy czatów (Claude-User, Perplexity-User) ani skanerów
 * Meta, które otwierają linki z Facebooka jak ludzie (ASN 32934 i 63293). Przekierowanie działa zawsze.
 */

import { ofertaPoId } from './kultury.js';
import { czyRuchWlasny, zliczOferty, znacznikWlasny, zrodloZAdresu } from './pomiar.js';

export const SCIEZKA_IDZ = '/idz/';

const ASN_SKANEROW = new Set([32934, 63293]);
const ROBOTY = /bot|-user\b|crawl|spider|slurp|preview|scan|facebookexternalhit|meta-external|whatsapp|telegram|discord|slack|skype|curl|wget|python|httpclient|okhttp|java\/|go-http|headless|lighthouse/i;

function czyLiczyc(request) {
  if (request.method !== 'GET') return false;
  const cel = ['sec-purpose', 'purpose', 'x-purpose', 'x-moz'].map((n) => request.headers.get(n) || '').join(' ');
  if (/prefetch|prerender|preview/i.test(cel)) return false;
  const ua = request.headers.get('user-agent') || '';
  if (!ua || ROBOTY.test(ua)) return false;
  return !ASN_SKANEROW.has(Number(request.cf?.asn));
}

// noindex: cały serwer łącznika to zapisany wyjątek od zasady „bez noindex”. To przekierowanie, nie strona.
const NAGLOWKI = { 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' };

export function idz(request, env, ctx, url, { wLimicie }) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Tylko GET.\n', { status: 405, headers: { allow: 'GET, HEAD', ...NAGLOWKI } });
  }
  const id = url.pathname.slice(SCIEZKA_IDZ.length).replace(/\/$/, '');
  const oferta = ofertaPoId(id);
  if (!oferta) {
    return new Response('Nie ma takiej oferty. Aktualne oferty są w bazie kultur: https://mojaserowarnia.pl/baza-kultur\n', {
      status: 404,
      headers: { 'content-type': 'text/plain; charset=utf-8', ...NAGLOWKI },
    });
  }

  const z = zrodloZAdresu(request);
  const cel = new URL(oferta.url);
  cel.searchParams.set('utm_source', 'mojaserowarnia');
  if (z) {
    cel.searchParams.set('utm_medium', 'aplikacja');
    cel.searchParams.set('utm_campaign', z);
  }

  if (czyLiczyc(request)) {
    ctx.waitUntil((async () => {
      // Ten sam limit z adresu co przy /mcp: seria kliknięć z jednego adresu nie nabija licznika.
      if (!(await wLimicie(env, request))) return;
      await zliczOferty(env, {
        oferty: [{ id, sklep: oferta.sklepId }],
        aplikacja: z,
        rodzaj: 'klikniecie',
        wlasne: znacznikWlasny(z) || await czyRuchWlasny(request, env),
      });
    })());
  }

  return new Response(null, { status: 302, headers: { location: cel.href, ...NAGLOWKI } });
}
