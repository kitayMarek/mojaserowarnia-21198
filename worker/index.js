/**
 * mojaserowarnia.pl — router brzegowy (odpowiednik dawnego .htaccess)
 *
 * Serwis ma DWIE warstwy treści pod tymi samymi adresami:
 *   • aplikację React (trasy typu /przepisy/mozzarella) — dla ludzi,
 *   • statyczne mirrory (public/przepisy/mozzarella.html) — dla botów, bo one
 *     nie renderują JavaScriptu.
 * Na Apache rozdzielał je .htaccess. Tutaj robi to ten plik. Kolejność reguł
 * jest przepisana z docs/htaccess-home-pl.txt i ma znaczenie — nie zmieniać jej bez powodu.
 *
 * Czego tu NIE ma, bo załatwia to warstwa assetów Cloudflare:
 *   • istniejące pliki (assety, mirrory pod własnym adresem) — serwowane
 *     zanim ten worker w ogóle się uruchomi,
 *   • nagłówki → public/_headers,
 *   • stare przekierowania 301 → public/_redirects,
 *   • http → https → przełącznik „Always Use HTTPS" w panelu Cloudflare.
 */

import { zapiszWizyteBota, zapiszPrzyjscie } from './wizyty-botow.js';
import { zapiszWejscieCzlowieka } from './wejscia-ludzi.js';
import { kontraktBotow, SCIEZKA_KONTRAKTU, WLASNY_ODCZYT } from './kontrakt-botow.js';
import { feedJson, mirrorHtml, raportJson, JEZYKI } from './boty-ai.js';
import zrodloAplikacji from '../src/App.tsx';
import { trasaAplikacji } from './trasy-aplikacji.js';
import { znacznikLinku, formularzClaude, zapiszKlikniecieLinku, czyPasze, STRONA_ASYSTENTOW_PASZE } from './lacznik-claude.js';
import { stronaSzukaj } from './szukaj.js';
import { chceMarkdown, odpowiedzMarkdown } from './markdown.js';

// Boty podglądu linków. Googlebota tu NIE MA celowo — indeksuje wersję
// kanoniczną (trasę React), a nie mirror. Lista 1:1 z dawnego .htaccess.
export const BOTY_PODGLADU =
  /facebookexternalhit|Facebot|Twitterbot|LinkedInBot|WhatsApp|Slackbot|TelegramBot|Discordbot|Pinterest|redditbot|Applebot|SkypeUriPreview|vkShare|Embedly/i;

/**
 * Crawlery modeli językowych — dostają mirror z tego samego powodu co boty
 * podglądu: nie uruchamiają JavaScriptu.
 *
 * SKALA PROBLEMU (zmierzone 2026-09-01 na /prawo/rhd): bot bez renderowania
 * dostawał na trasie React 4 134 znaki tekstu — i to NIE była treść o RHD, tylko
 * ogólny opis serwisu z bloku zapasowego. Ten sam bot na mirrorze dostaje 16 244
 * znaki właściwego poradnika. Czyli gdy ktoś wkleja asystentowi link do trasy
 * i pyta o limity, model dostaje wizytówkę portalu zamiast odpowiedzi.
 *
 * To NIE jest podawanie botom innej treści niż ludziom: mirror zawiera tę samą
 * treść co trasa, jest publicznie dostępny i sam wskazuje trasę jako kanoniczną.
 * Dokładnie ten sam mechanizm działa tu od lat dla podglądów linków.
 *
 * Wyszukiwarek TU NIE MA — ani Googlebota, ani Bingbota, ani Google-Extended.
 * Wyszukiwarki renderują JavaScript i mają widzieć dokładnie to, co człowiek.
 */
export const BOTY_MODELI =
  /GPTBot|OAI-SearchBot|ChatGPT-User|ClaudeBot|Claude-User|Claude-SearchBot|anthropic-ai|PerplexityBot|Perplexity-User|CCBot|cohere-ai|MistralAI-User|DuckAssistBot|meta-externalagent|Amazonbot|Bytespider|YouBot|Diffbot/i;

// Strony pasz przeniesione na mojapasza.com (reguła 1p). Ta sama mapa co
// STARE_SCIEZKI w pasze/worker/index.js.
const ADRESY_PASZ = {
  '/kalkulator-pasz': '/kalkulator',
  '/kalkulator-pasza': '/kalkulator',
  '/kalkulator-pasz-bydlo': '/bydlo',
  '/pasze': '/poradnik',
  '/pasze/udzial-surowcow': '/poradnik/udzial-surowcow',
  '/pasze/kury-nie-niosa': '/poradnik/kury-nie-niosa',
  '/pasze/resztki-z-kuchni': '/poradnik/resztki-z-kuchni',
};

// Trasy, których mirror leży pod INNĄ nazwą niż sama trasa. Reguła ogólna
// (ścieżka + ".html") ich nie złapie, więc bez tej mapy /baza-kultur dostawało
// generyczną grafikę zamiast własnego og:image.
const MIRROR_POD_INNA_NAZWA = {
  // Strona glowna: bot dostaje wlasna, statyczna mape tresci, a nie skorupe
  // React. Pod "/" lezy index.html aplikacji, wiec bez tego wpisu crawler
  // modelu widzial tam 13,8 kB tego samego, co czlowiek przed renderem.
  '/': '/index-mirror.html',
  '/baza-kultur': '/kultury/baza.html',
  '/sery-wege': '/wege/index.html',
  '/prawo': '/prawo/przewodnik.html',
  '/przepisy': '/przepisy/przewodnik.html',
};

// Odwrotnosc powyzszej mapy. Uzywana przy scalaniu adresow (regula 1a): dla
// zwyklego mirrora czysty adres to sciezka bez ".html", ale dla tych pieciu
// nazwa pliku i trasa nie maja ze soba nic wspolnego.
//
// ⚠ Trzymac zgodne z mapa wyzej. Rozjazd nie da bledu — da przekierowanie
// w zle miejsce, czyli najgorszy rodzaj usterki: taki, ktory dziala.
const TRASA_MIRRORA = Object.fromEntries(
  Object.entries(MIRROR_POD_INNA_NAZWA).map(([trasa, plik]) => [plik, trasa])
);

// Artykuły bez trasy React: istnieją tylko jako plik statyczny, więc worker
// podaje ten plik pod czystym adresem także ludziom (reguła 2b). Lista
// z przejścia 15.09.2026 przez wszystkie adresy mapy strony w aplikacji.
const TYLKO_PLIK_STATYCZNY = new Set([
  '/etykieta-do-sprzedazy-rhd',
  '/jak-wystawic-fakture-vat-rr',
  '/kultury/do-twarogu',
  '/kultury/do-caciotta',
]);

// Rozszerzenia, dla których brak pliku ma znaczyć PRAWDZIWE 404, a nie
// index.html z kodem 200. Dla Google taki „soft 404" (np. /assets/stary-chunk.js
// zwracające HTML) to sygnał niskiej jakości serwisu.
const ROZSZERZENIE_PLIKU =
  /\.(html|css|js|mjs|json|txt|xml|map|png|jpe?g|gif|svg|webp|ico|woff2?|ttf|pdf|zip)$/i;

// Rozszerzenia, których ten serwis nie serwuje i nigdy nie będzie: nie ma tu
// żadnego języka po stronie serwera ani bazy do zrzucenia. Żądanie o taki plik
// jest z definicji skanem.
//
// ⚠ CELOWO BEZ `pl`: trasa /serowarnie/:slug przyjmuje dowolny slug, a ten
// bywa nazwą domeny („mleczarnia-example.pl"). Zysk z łapania skryptów Perla
// jest żaden, a koszt — prawdziwa strona pod prawdziwym adresem oddana jako 404.
//
// DRUGA RUNDA, 10.09.2026. Alert o skanach kazal sprawdzic, czy cokolwiek
// zwrocilo 200 — i zwrocilo. /terraform.tfstate, /terraform.tfvars i
// /web.config oddawaly aplikacje React z kodem 200, czyli 15 804 bajty
// zamiast odmowy. Zadne z tych rozszerzen nie bylo ani tutaj, ani w
// ROZSZERZENIE_PLIKU, wiec sciezka szla dalej jako zwykla trasa Reacta.
//
// terraform.tfstate to szczegolnie zly przypadek: ten plik trzyma stan
// infrastruktury razem z sekretami, wiec kod 200 mowi skanerowi „jest tu
// cos takiego", nawet gdy dostal tylko skorupe HTML.
//
// Sprawdzone przed dopisaniem: zaden plik w public/ i zadna trasa w App.tsx
// nie konczy sie zadnym z tych rozszerzen.
const ROZSZERZENIE_OBCE =
  /\.(php\d?|phtml|asp|aspx|jsp|cgi|sh|bash|py|rb|exe|dll|bak|old|orig|save|swp|sql|db|sqlite|ini|conf|cfg|config|env|yml|yaml|toml|log|war|jar|tgz|tar|gz|rar|7z|tf|tfstate|tfvars|tfbackend|properties|pem|key|crt|cer|p12|pfx|jks|kdbx|htpasswd|htaccess|dist)$/i;

// Katalogi, o które pytają wyłącznie skanery podatności. Lista sprawdzona wobec
// wszystkich tras z src/App.tsx — żadna się z nią nie przecina. Uwaga przy
// dopisywaniu: „/admin" JEST prawdziwą trasą, więc tu stoi tylko „administrator".
//
// DRUGA RUNDA, 7.09.2026. Skan z AS23470 (264 żądania, 200 o pliki wrażliwe,
// 21 sekund) miał tylko 47% odbitych — reszta dostawała od nas skorupę React
// z kodem 200. Powód: pierwsza lista łapała katalogi znane z PHP i WordPressa,
// a nie łapała wzorców nowoczesnych: /api/*, /v1/*, /debug, /console, /status,
// /metrics, /config. Trafił się nawet /v1/chat/completions — ktoś szuka
// wystawionego na świat endpointu API modelu językowego.
//
// Wszystkie dopisane słowa to angielskie nazwy infrastrukturalne. Ten serwis ma
// slugi po polsku i treściowe, więc kolizja jest wykluczona — a i tak sprawdza
// to scripts/test-sciezki-skanera.mjs wobec kompletu tras.
//
// ⚠ „api" jest tu bezpieczne WYŁĄCZNIE dlatego, że nasze własne /api/raport
// obsługuje reguła 1b2, czyli PRZED tą. Przeniesienie tamtej niżej wyłączyłoby
// raporty na stronie.
//
// TRZECIA RUNDA, 14.09.2026. Krzysztof Balicki (Web Systems) zobaczył w logach
// swoich serwerów skany z Google Cloud pod czterema nazwami botów naraz: /@fs/
// (odczyt plików przez serwer deweloperski Vite) i /proc/self/environ. Oba
// dostawały u nas skorupę React z kodem 200. .aws/ i .config/gcloud/ łapie już
// reguła 1c, bo to katalogi kropkowe. Te same wzorce są w SQL-owej typ_sciezki().
const SCIEZKA_SKANERA =
  /^\/(wp-admin|wp-content|wp-includes|wp-json|wordpress|xmlrpc|graphql|graphiql|actuator|laravel|vendor|phpmyadmin|pma|myadmin|adminer|administrator|cgi-bin|solr|jenkins|struts|owa|autodiscover|telescope|_ignition|_profiler|server-status|server-info|phpinfo|backup|backups|dump|dumps|api|v1|v2|v3|debug|console|status|metrics|health|healthz|config|app|static|_next|@fs|proc)(\/|$)/i;

// Pliki, ktore chcemy MIERZYC, wiec przechodza przez workera zamiast przez
// warstwe assetow (patrz run_worker_first w wrangler.jsonc).
//
// ⚠ MUSZA MIEC WLASNA OBSLUGE. Bez niej spadalyby do reguly 4, ktora na
// rozszerzenie z ROZSZERZENIE_PLIKU oddaje 404 — bo zaklada, ze istniejace
// pliki obsluzyla juz warstwa assetow. Dopisanie sciezki do run_worker_first
// bez dopisania jej tutaj WYLACZA plik.
const PLIKI_MIERZONE = new Set([
  '/sitemap.xml', '/llms.txt',
  // PROBA FORMATOW, 7.09.2026. Cztery pliki o tej samej tresci i roznych
  // rozszerzeniach: sprawdzamy, ktorych formatow narzedzia przegladania modeli
  // nie potrafia odczytac. Musza byc MIERZONE, bo caly wynik testu zalezy od
  // tego, czy model w ogole przyszedl — bez tego znowu czytalibysmy zero jako
  // odpowiedz, a to juz nas w tym tygodniu kosztowalo dwa falszywe wnioski.
  // DO USUNIECIA po zakonczeniu proby (razem z katalogiem public/proba/).
  '/proba/dane.xml', '/proba/dane.txt', '/proba/dane.json', '/proba/mapa.xml',

  // PROBA 8.09.2026: dwa najczesciej pobierane pliki statyczne.
  //
  // Panel Cloudflare pokazuje dla OpenAI 422 zadania na dobe, nasz licznik 49 —
  // osmiokrotna roznica, podczas gdy przy Google, Microsoft, Perplexity, Meta
  // i Amazon miescimy sie w granicach 0,5-1,5x. Gdyby przyczyna byly pliki
  // statyczne omijajace workera, roznica dotyczylaby WSZYSTKICH rowno.
  //
  // Te dwa pliki maja w panelu 785 i 650 zadan tygodniowo i dotad byly dla nas
  // niewidzialne. Jesli okaze sie, ze pobiera je glownie jeden operator —
  // zagadka rozwiazana. Jesli rozkladaja sie rowno — trzeba szukac dalej.
  //
  // DO USUNIECIA po rozstrzygnieciu: to sa zadania o ikone i obrazek, ktore
  // zasmiecaja raporty tresci.
  // og-image.jpg zastapil 8.09.2026 wersje .png (1,02 MB -> 87 kB, ok. 60%
  // calego transferu tygodniowego). Stara sciezka zostaje mierzona, bo pod
  // nia chodza podglady linkow udostepnionych wczesniej i zapamietane przez
  // crawlery - a to wlasnie ten ruch probujemy policzyc.
  '/favicon.ico', '/og-image.png', '/og-image.jpg',

  // KROK 0 "witryna + magazyn", 19.10.2026: plik danych o RHD dla asystentow AI
  // (scripts/gen-dane-prawo.py). Liczymy, czy agenci na prosbe ludzi go pobieraja;
  // prog do 30.11.2026 to 10 pobran. Raport `czaty` go NIE pokaze, bo filtruje
  // typ "tresc" - liczyc zapytaniem wprost na bot_visits po tej sciezce.
  '/dane/prawo-rhd.json',
  // 9.11.2026: zasady oznakowania nabiału w RHD dla ekranu stoiska w Targu (scripts/gen-dane-etykieta.mjs).
  '/dane/etykieta-rhd.json',
]);

// Trasy React kolidujące z fizycznym katalogiem mirrorów — muszą dostać
// aplikację, nawet gdyby w katalogu kiedyś pojawił się index.html.
const ZAWSZE_APLIKACJA = new Set(['/przepisy', '/prawo', '/serowarnie', '/przepisy-kulinarne']);

// Trasy z parametrem, przy których istnienie pozycji rozstrzyga plik public/<ścieżka>.html (reguła 5c).
const TRASY_Z_PLIKIEM = new Set(['/kultury/:slug', '/przepisy/:id', '/przepisy-kulinarne/:id']);

const zasob = (env, origin, sciezka) => env.ASSETS.fetch(new URL(sciezka, origin));

// Odpowiedź zbudowana z pliku, ale pod innym adresem i z innym kodem. Nagłówki
// przepisujemy z oryginału, żeby zachować to, co ustawia public/_headers
// (nosniff, HSTS, ramki). Cache — nigdy: pod tym adresem jutro może stać co
// innego, a plik źródłowy jest tylko nośnikiem treści.
// Noindex tylko na *.workers.dev: wyjątek od zasady bez noindex (README.md, „Noindex”).
function odpowiedzZ(zrodlo, status, adresTestowy) {
  const naglowki = new Headers(zrodlo.headers);
  if (adresTestowy) naglowki.set('x-robots-tag', 'noindex, nofollow');
  naglowki.set('cache-control', 'no-cache, no-store, must-revalidate');
  naglowki.set('content-type', 'text/html; charset=utf-8');
  return new Response(zrodlo.body, { status, headers: naglowki });
}

// Nagłówek techniczny: mówi funkcji fetch, że treść poszła ze statycznego
// mirrora, a nie ze skorupy React. Do klienta NIE trafia — jest zdejmowany
// przed oddaniem odpowiedzi. Powód istnienia: tylko router wie, którą warstwę
// obsłużył, a licznik wizyt musi to odnotować.
const MIRROR = 'x-mirror';

function oznaczMirror(zrodlo) {
  const naglowki = new Headers(zrodlo.headers);
  naglowki.set(MIRROR, '1');
  return new Response(zrodlo.body, { status: zrodlo.status, headers: naglowki });
}

/**
 * Czy to bot, ktory NIE PRZEDSTAWIL SIE zadna znana nazwa.
 *
 * DLACZEGO TO ISTNIEJE: 7 wrzesnia 2026 Gemini poproszony o tresc /boty-ai
 * odpowiedzial, ze dostal "spis tresci portalu przypominajacy sitemape".
 * Dostal skorupe Reacta z awaryjnym <noscript> — bo jego User-Agent nie pasuje
 * do zadnego wzorca w BOTY_MODELI. Model tej klasy chodzi wiec po serwisie
 * i widzi mape zamiast artykulu, po ktory przyszedl.
 *
 * Lista nazw zawsze bedzie spozniona wobec rzeczywistosci — nowy bot pojawia
 * sie wczesniej, niz ktokolwiek dopisze go do regexa. Dlatego obok listy stoi
 * regula ogolna: zadanie BEZ naglowkow, ktore wysyla przegladarka, nie jest
 * zadaniem od czlowieka.
 *
 * ⚠ TEN SAM WARUNEK co w worker/wizyty-botow.js (funkcja zapiszWizyteBota).
 * Tam decyduje o LOGOWANIU, tu o SERWOWANIU.
 * Te same trzy rozpoznania (BOTY_PODGLADU, BOTY_MODELI, botBezPodpisu) importuje
 * worker mojapasza.com (pasze/worker/index.js), żeby oba serwisy dawały mirror tym samym botom.
 *
 * Od 8 wrzesnia 2026 strona logowania ma JEDEN wyjatek wiecej: zadanie
 * z naglowkami przegladarki, ale z opublikowanej sieci operatora, jest
 * zapisywane (agent chodzacy przegladarka). Tutaj tego wyjatku CELOWO NIE MA
 * — taki klient wykonuje JavaScript, wiec aplikacja React wyrenderuje mu sie
 * poprawnie i mirror nie jest mu do niczego potrzebny. Rozjazd jest swiadomy
 * i tylko w te strone: logujemy wiecej, niz serwujemy inaczej.
 *
 * Ryzyko pomylki jest asymetryczne i dlatego akceptowalne: czlowiek uznany za
 * bota dostanie mirror, czyli poprawna strone HTML z ta sama trescia — gorszy
 * uklad, ale nie brak tresci. Bot uznany za czlowieka dostaje pusta skorupe,
 * czyli nie dostaje nic.
 */
export function botBezPodpisu(request) {
  return !(request.headers.get('sec-fetch-mode') || request.headers.get('accept-language'));
}

// Naglowek Link na stronach (RFC 8288, 10.12.2026): agent od pierwszej strony wie
// o spisie uslug, karcie lacznika i opisie podlaczenia.
const NAGLOWEK_LINK = [
  '</.well-known/api-catalog>; rel="api-catalog"',
  '</.well-known/mcp/server-card.json>; rel="service-desc"; type="application/json"',
  '</asystenci-ai>; rel="service-doc"; type="text/html"',
  '</sitemap.xml>; rel="sitemap"; type="application/xml"',
].join(', ');

const router = {
  /**
   * Cały router siedzi w metodzie `trasuj` niżej — ta funkcja tylko go woła,
   * zdejmuje nagłówek techniczny i zleca zapis wizyty w tle. Zapis idzie przez
   * ctx.waitUntil(), czyli PO odesłaniu odpowiedzi: bot nie czeka na bazę ani
   * chwili, a awaria Supabase nie może przewrócić serwowania stron.
   */
  async fetch(request, env, ctx) {
    const surowa = await router.trasuj(request, env, ctx);

    const mirror = surowa.headers.get(MIRROR) === '1';
    let odpowiedz = surowa;
    if (mirror) {
      const naglowki = new Headers(surowa.headers);
      naglowki.delete(MIRROR);
      odpowiedz = new Response(surowa.body, { status: surowa.status, headers: naglowki });
    }

    // Strony HTML dostaja naglowek Link, a lustro na zyczenie idzie jako Markdown
    // (worker/markdown.js). Licznik nizej widzi juz to, co faktycznie wyszlo.
    if (odpowiedz.status === 200 && (odpowiedz.headers.get('content-type') || '').startsWith('text/html')) {
      const naglowki = new Headers(odpowiedz.headers);
      naglowki.append('link', NAGLOWEK_LINK);
      naglowki.append('vary', 'Accept');
      odpowiedz = new Response(odpowiedz.body, { status: odpowiedz.status, headers: naglowki });
      if (mirror && request.method === 'GET' && chceMarkdown(request)) {
        const adres = new URL(request.url);
        odpowiedz = await odpowiedzMarkdown(odpowiedz, adres.origin + adres.pathname);
      }
    }

    // Odczyt kontraktu licznika z właściwym kluczem to nasz własny ruch
    // serwer-serwer. Bez tego każde pobranie danych przez aplikację analityczną
    // zapisałoby się w liczniku jako bot "(bez podpisu)". Próby bez klucza albo
    // ze złym kluczem nie mają tego nagłówka i zapisują się jak każde inne.
    if (surowa.headers.get(WLASNY_ODCZYT) === '1') {
      const naglowki = new Headers(odpowiedz.headers);
      naglowki.delete(WLASNY_ODCZYT);
      return new Response(odpowiedz.body, { status: odpowiedz.status, headers: naglowki });
    }

    // Rozmiar treści liczymy z klona, a nie z content-length: warstwa assetów
    // Cloudflare streamuje odpowiedź i tego nagłówka po prostu nie ustawia
    // (sprawdzone na produkcji — kolumna wychodziła w całości NULL). Objętość
    // jest tu istotna, bo u nas odróżnia pełny mirror od skorupy React:
    // bot na /prawo/rhd dostaje 40 kB, człowiek 13,8 kB.
    // Klon czytamy w tle, więc bot i tak nie czeka.
    const klon = odpowiedz.clone();
    ctx.waitUntil((async () => {
      let rozmiar = null;
      try {
        rozmiar = (await klon.arrayBuffer()).byteLength;
      } catch {
        // trudno — wizyta zapisze się bez rozmiaru
      }
      await zapiszWizyteBota(request, { status: odpowiedz.status, rozmiar, mirror }, env);
      await zapiszPrzyjscie(request, env, odpowiedz.status);
      const uaGoscia = request.headers.get('user-agent') || '';
      await zapiszWejscieCzlowieka(request, {
        status: odpowiedz.status,
        botPodgladu: BOTY_PODGLADU.test(uaGoscia) || BOTY_MODELI.test(uaGoscia),
      }, env);
    })());

    return odpowiedz;
  },

  async trasuj(request, env, ctx) {
    const url = new URL(request.url);

    // 1) www → bez www. Kanonikalizacja hosta; drugi egzemplarz serwisu pod
    //    www to duplikat treści w oczach Google.
    if (url.hostname.startsWith('www.')) {
      url.hostname = url.hostname.slice(4);
      url.protocol = 'https:'; // od razu docelowy protokol — jeden przeskok zamiast dwoch
      return Response.redirect(url.toString(), 301);
    }

    // 1b) Adres testowy *.workers.dev serwuje pelna kopie serwisu. Bez tego
    //     Google moglby ja zaindeksowac jako duplikat calej domeny, a kara za
    //     duplikat trafilaby w adres wlasciwy. Roboty pytaja o robots.txt przed
    //     czymkolwiek innym, wiec ta jedna odpowiedz zamyka temat takze dla
    //     mirrorow serwowanych z pominieciem tego workera.
    //     To wyjątek od zasady bez noindex (README.md, „Noindex”).
    const adresTestowy = url.hostname.endsWith('.workers.dev');
    if (url.pathname === '/robots.txt') {
      if (!adresTestowy) return zasob(env, url.origin, '/robots.txt');
      return new Response(`User-agent: *
Disallow: /
`, {
        headers: { 'content-type': 'text/plain; charset=utf-8', 'x-robots-tag': 'noindex' },
      });
    }

    // 1z) BOTY Z PELNYM ZAKAZEM: 403. Meta-ExternalAgent: decyzja Marka z 16.10.2026, opis w
    //     public/robots.txt. Stoi PO obsludze /robots.txt, zeby bot mogl
    //     przeczytac zakaz. Licznik zapisuje te zadania z kodem 403, wiec widac,
    //     czy Meta przestrzega robots.txt. facebookexternalhit (podglady linkow)
    //     ma inny podpis i tej regule nie podlega. Blokada zostaje z decyzji
    //     Marka z 12.11.2026: wyjątek od zasady bez noindex (README.md, „Noindex”).
    //     Od 8.12.2026 (Marek: „metę musimy całkiem zablokować. Nic nam ona nie
    //     daje tylko robi zbędny ruch” i „Kontaktyfirm na razie zablokuj”) ten sam
    //     zakaz maja Meta-WebIndexer (indeks Meta AI: 328 tys. pobran i 30 GB
    //     z Mojej Gminy w 14 dni) i KontaktyFirm (od 7.12 pobral po kolei 3,8 tys.
    //     wpisow katalogu huba; u nas ten sam cel to /serowarnie). Podglady linkow
    //     (facebookexternalhit, meta-externalfetcher) zostaja: przysylaja ludzi.
    const zakazany = /meta-externalagent|meta-webindexer|kontaktyfirm/i.exec(request.headers.get('user-agent') || '');
    if (zakazany) {
      const NAZWY = { 'meta-externalagent': 'Meta-ExternalAgent', 'meta-webindexer': 'Meta-WebIndexer', kontaktyfirm: 'KontaktyFirm' };
      return new Response(`${NAZWY[zakazany[0].toLowerCase()]} is not allowed on this site. See /robots.txt.\n`, {
        status: 403,
        headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
      });
    }

    const bezUkosnika = url.pathname.replace(/\/+$/, '') || '/';

    // 1p) PASZE NA MOJAPASZA.COM (od 28.10.2026, decyzja Marka 25.10.2026).
    //     Kalkulatory i poradniki pasz przeniosły się na osobny serwis. Każdy
    //     stary adres (też z .html i z ukośnikiem na końcu) jednym 301 na swój
    //     odpowiednik, z parametrami (utm_source, z). Na zawsze, nie na czas
    //     przenosin: /kalkulator-pasz był stroną nr 1 z Google (15–21% ruchu).
    //     /og/pasze.png zostaje tutaj, żeby stare posty na FB nie straciły obrazka.
    const nowyAdresPasz = ADRESY_PASZ[bezUkosnika.replace(/\.html$/, '')];
    if (nowyAdresPasz) {
      return Response.redirect(`https://mojapasza.com${nowyAdresPasz}${url.search}`, 301);
    }

    // 1a0) UKOSNIK NA KONCU: /x/ -> /x.
    //
    //      Trzecia postac tej samej choroby w ciagu dwoch dni. Najpierw /x
    //      kontra /x.html, potem /sery-wege kontra /wege/, teraz koncowy
    //      ukosnik. Za kazdym razem ta sama tresc pod dwoma adresami i te same
    //      liczby podzielone na pol:
    //
    //        /przepisy/   144 odslony w GA        /przepisy    80
    //
    //      Oba oddawaly identyczne 13 103 bajty. Wybieramy wersje BEZ ukosnika,
    //      bo tak brzmia trasy w src/App.tsx i tak linkuje caly serwis.
    //
    //      /kultury/ tu nie dojdzie — przechwytuje je wczesniej public/_redirects
    //      i prowadzi na /bakterie-kultury. /wege/ ma wyjatek nizej, zeby nie
    //      robic dwoch przeskokow.
    if (url.pathname === '/wege/' || url.pathname === '/wege') {
      url.pathname = '/sery-wege';
      return Response.redirect(url.toString(), 301);
    }
    if (url.pathname !== bezUkosnika) {
      url.pathname = bezUkosnika;
      return Response.redirect(url.toString(), 301);
    }

    // 1a1) Adres sklejony przy udostepnianiu. W naszym kodzie nie ma go nigdzie
    //      (sprawdzone) — powstal poza serwisem, gdy odnosnik stanal tuz przed
    //      slowem i platforma zlepila oba w jeden. Dziewiec zadan w liczniku
    //      botow i jedno wejscie czlowieka, ktory zobaczyl "nie znaleziono".
    //      Taniej przekierowac niz liczyc, ze kazdy poprawi swoj post.
    if (bezUkosnika === '/boty-aiKod') {
      url.pathname = '/boty-ai';
      return Response.redirect(url.toString(), 301);
    }

    // 1a1b) KROTKI LINK DO LACZNIKA CLAUDE: /claude -> /asystenci-ai?z=...
    //       Do wklejania w postach, np. mojaserowarnia.pl/claude?z=fb-serowarze
    //       (21.10.2026, prosba Marka). Znacznik idzie dalej do adresu lacznika
    //       (src/lib/lacznikClaude.ts), wiec serwer MCP pokaze, ile podlaczen dal
    //       dany post, a licznik wejsc pokaze samo wejscie z linku. Bez znacznika
    //       "link". 302, nie 301: to link kampanii, cel moze sie zmienic.
    if (bezUkosnika === '/claude') {
      const z = znacznikLinku(url);
      // Posty o paszach na stronę Mojej Paszy (od 28.10.2026 tam jest łącznik pasz).
      if (czyPasze(z)) return Response.redirect(STRONA_ASYSTENTOW_PASZE, 302);
      // #claude od 24.10.2026: nowa strona domyślnie pokazuje ChatGPT, kotwica wybiera Claude.
      return Response.redirect(`${url.origin}/asystenci-ai?z=${z}#claude`, 302);
    }

    // 1a1c) /claude/dodaj?z=... -> od razu formularz lacznika w Claude.ai, bez
    //       strony z instrukcja. Klikniecie czlowieka liczy sie w llm_queries
    //       (query "link"). Opis i powody: worker/lacznik-claude.js.
    if (bezUkosnika === '/claude/dodaj') {
      const z = znacznikLinku(url);
      const ua = request.headers.get('user-agent') || '';
      ctx?.waitUntil(zapiszKlikniecieLinku(request, z, env, BOTY_PODGLADU.test(ua) || BOTY_MODELI.test(ua)));
      return Response.redirect(formularzClaude(z), 302);
    }

    // 1a1d) /chatgpt?z=... -> sekcja ChatGPT na /asystenci-ai (23.10.2026). ChatGPT
    //       nie ma linku do formularza z wpisanym adresem, wiec jest jeden krotki
    //       link, a nie dwa jak w Claude. Klikniecie czlowieka liczy sie jak
    //       /claude/dodaj, tylko z modelem "lacznik-chatgpt".
    //       Tak samo /perplexity?z=... -> sekcja #perplexity (link do umiejetnosci).
    if (bezUkosnika === '/chatgpt' || bezUkosnika === '/perplexity') {
      const asystent = bezUkosnika.slice(1);
      const z = znacznikLinku(url);
      const ua = request.headers.get('user-agent') || '';
      ctx?.waitUntil(zapiszKlikniecieLinku(request, z, env, BOTY_PODGLADU.test(ua) || BOTY_MODELI.test(ua), `lacznik-${asystent}`));
      // ChatGPT i pasze: instrukcja na mojapasza.com. Perplexity zostaje tu,
      // bo umiejętność dane-rolne ma też pasze (od 2.11.2026).
      if (asystent === 'chatgpt' && czyPasze(z)) return Response.redirect(STRONA_ASYSTENTOW_PASZE, 302);
      return Response.redirect(`${url.origin}/asystenci-ai?z=${z}#${asystent}`, 302);
    }

    // 1a-) STARE ADRESY .html, które miały przekierowanie w public/_redirects.
    //      Od 8.09.2026 "/*.html" jest w run_worker_first (wrangler.jsonc), więc
    //      każde żądanie .html trafia najpierw tutaj i warstwa _redirects go już
    //      nie widzi. Reguły z .html po lewej stronie przestały tam działać tego
    //      dnia i przez tydzień dawały 404. Znalezione na żywo 15.09.2026.
    const staryAdresHtml = {
      '/etykieta-rhd.html': '/etykieta-do-sprzedazy-rhd',
      '/przepisy/do-twarogu.html': '/kultury/do-twarogu',
      '/kultury/index.html': '/bakterie-kultury',
    }[url.pathname];
    if (staryAdresHtml) {
      url.pathname = staryAdresHtml;
      return Response.redirect(url.toString(), 301);
    }

    // 1a) SCALENIE ADRESOW: /x.html -> /x.
    //
    //     Kazdy mirror odpowiadal pod dwoma adresami naraz — czystym i z
    //     rozszerzeniem — oddajac identyczne bajty. Bing zaindeksowal WERSJE
    //     .html i cytowal ja czesciej niz kanoniczna: /przepisy/ser-topiony.html
    //     mial 84 cytowania, a /wedzenie-sera.html 31 przy 2 na adresie czystym.
    //     Ta sama strona, dwa wiersze w raporcie, podzielone sygnaly.
    //
    //     ⚠ DLACZEGO TUTAJ, A NIE W public/_redirects. Bo tam juz to raz bylo
    //     i wygasilo tresc na pietnastu stronach (docs/pulapki.md nr 5):
    //     warstwa przekierowan dziala PRZED workerem, wiec reguly serwujace
    //     botom mirror dostawaly 301 zamiast pliku i po cichu rezygnowaly.
    //     Worker siega po pliki przez env.ASSETS, ktore tego routera nie
    //     przechodzi — wiec stad przekierowanie jest niewidoczne dla wlasnych
    //     odczytow i dotyczy wylacznie zadan z zewnatrz.
    //
    //     Przekierowujemy TYLKO gdy plik faktycznie istnieje. Inaczej
    //     /wymyslona.html trafiloby na trase Reacta z kodem 200, czyli soft 404
    //     — dokladnie to, czego pozbywamy sie w regule 4.
    //
    //     Sprawdzone przed wdrozeniem: dla 101 mirrorow czysty adres oddaje
    //     botowi te sama tresc co .html (dwa wyjatki to /boty-ai i /en/ai-bots,
    //     rozne o 4 bajty, bo licza zywe liczby w chwili zadania).
    //
    //     HEAD tak samo jak GET. Do 20.10.2026 regula sprawdzala tylko GET, wiec
    //     HEAD na istniejacy /x.html spadal do reguly 4 i dostawal 404. Klient,
    //     ktory najpierw pyta HEAD-em (sprawdzarki linkow, czesc crawlerow),
    //     uznawal stary adres .html za martwy zamiast pojsc za 301.
    if ((request.method === 'GET' || request.method === 'HEAD') && url.pathname.endsWith('.html')) {
      const trasa = TRASA_MIRRORA[url.pathname] ?? url.pathname.slice(0, -'.html'.length);
      const plik = await zasob(env, url.origin, url.pathname);
      if (plik.status === 200) {
        url.pathname = trasa;
        return Response.redirect(url.toString(), 301);
      }
    }

    // 1b2) Strona /boty-ai — mirror i feed składane na żywo z widoków pub_*.
    //
    //      ⚠ MUSI STAĆ PRZED REGUŁĄ 2. `public/boty-ai.html` nie jest gotowym
    //      dokumentem, tylko SZABLONEM z żetonami {{...}}. Reguła 2 oddaje botom
    //      „ścieżka + .html" prosto z warstwy assetów, więc bez tego wyjątku
    //      crawler modelu dostałby stronę z widocznym {{proc_calosci}} — i to
    //      właśnie ta wersja poszłaby do korpusów, bo ludzie chodzą po trasie
    //      React i nikt by tego nie zobaczył.
    //
    //      Żeby worker w ogóle zobaczył /boty-ai.html, obie ścieżki są wpisane
    //      w `run_worker_first` w wrangler.jsonc. Warstwa assetów odpowiada
    //      wcześniej niż worker i bez tego oddałaby surowy szablon.
    if (url.pathname === '/bot-stats.json') {
      return feedJson(request, env, ctx);
    }

    // Raporty interaktywne. Bez wpisu w run_worker_first — pliku o tej nazwie
    // nie ma w assetach, więc żądanie i tak spada do workera. Musi jednak stać
    // PRZED regułą 5, bo /api/raport nie ma rozszerzenia i catch-all SPA oddałby
    // na nie skorupę React z kodem 200 zamiast danych.
    if (url.pathname === '/api/raport') {
      return raportJson(request, env, ctx);
    }

    // Prywatny odczyt licznika dla aplikacji analitycznej (kontrakt
    // licznik-botow/1, klucz w nagłówku). Stoi tu z tego samego powodu co
    // /api/raport: "api" jest na liście ścieżek skanerów w regule 1d.
    if (url.pathname === SCIEZKA_KONTRAKTU) {
      return kontraktBotow(request, env);
    }

    // 1b2a) /mcp -> serwer MCP bazy kultur na osobnej subdomenie (worker-magazyn/).
    //       Marek 21.10.2026 wpisal mojaserowarnia.pl/mcp i dostal strone 404,
    //       bo serwer stoi pod dane.mojaserowarnia.pl/mcp. Przekierowanie jest
    //       dla LUDZI: przegladarka dostaje strone opisu. Klient MCP musi miec
    //       adres dane.mojaserowarnia.pl/mcp, bo oficjalny SDK (2.3.1) z zalozenia
    //       nie idzie za przekierowaniem na inna domene (sprawdzone 21.10.2026).
    //       308 zamiast 301 zostaje, bo nie zmienia metody klientom, ktore ida.
    if (bezUkosnika === '/mcp') {
      return Response.redirect('https://dane.mojaserowarnia.pl/mcp', 308);
    }

    if (bezUkosnika === '/boty-ai' || url.pathname === '/boty-ai.html') {
      const uaBota = request.headers.get('user-agent') || '';
      const chceMirror = url.pathname === '/boty-ai.html'
        || BOTY_PODGLADU.test(uaBota) || BOTY_MODELI.test(uaBota)
        || botBezPodpisu(request);

      if (chceMirror) {
        const szablon = await zasob(env, url.origin, '/boty-ai.html');
        if (szablon.status === 200) {
          const gotowe = await mirrorHtml(request, env, ctx, szablon);
          // Jako mirror liczy się tylko podmiana na trasie React — bezpośrednie
          // wejście na .html jest zwykłym żądaniem pliku, tak jak w regule 2.
          return url.pathname === '/boty-ai.html' ? gotowe : oznaczMirror(gotowe);
        }
      }
      // Człowiek na /boty-ai leci dalej i dostaje trasę React (reguła 5).
    }

    // 1b2b) Angielska wersja tej samej strony. Skladana z TYCH SAMYCH widokow
    //       pub_*, tylko przez slownik JEZYKI.en — liczby dostaja angielskie
    //       separatory, a etykiety z bazy angielskie nazwy.
    //
    //       Roznica wobec wersji polskiej: NIE MA tu trasy React, wiec mirror
    //       dostaje kazdy — czlowiek i bot. To jest swiadomy wybor, nie brak:
    //       cala wartosc tej strony to tekst i tabele, a interaktywne raporty
    //       zostaja po polskiej stronie, do ktorej stad prowadzi odsylacz.
    //       Dzieki temu nie ma dwoch kompletów tresci do utrzymania.
    if (bezUkosnika === '/en/ai-bots' || url.pathname === '/en/ai-bots.html') {
      const szablon = await zasob(env, url.origin, '/en/ai-bots.html');
      if (szablon.status === 200) {
        const gotowe = await mirrorHtml(request, env, ctx, szablon, JEZYKI.en);
        return url.pathname === '/en/ai-bots.html' ? gotowe : oznaczMirror(gotowe);
      }
      // Gdyby pliku zabraklo — lecimy dalej i konczy sie zwyklym 404.
    }

    // 1b2c) /szukaj (od 24.11.2026): strona wyników składana w worker/szukaj.js, ta sama dla
    //       człowieka i bota, działa bez JavaScriptu. Etap 1 wyszukiwarki we wszystkich modułach
    //       Dane Rolne: indeks okna Ctrl+K, pod nim wyniki z danerolne.com/api/szukaj.
    //       Stoi przed regułą 2 i 5b, bo nie ma ani pliku /szukaj.html, ani trasy React.
    if (bezUkosnika === '/szukaj' && (request.method === 'GET' || request.method === 'HEAD')) {
      const uaSzukaj = request.headers.get('user-agent') || '';
      return stronaSzukaj(request, env, url, {
        bot: BOTY_PODGLADU.test(uaSzukaj) || BOTY_MODELI.test(uaSzukaj) || botBezPodpisu(request),
        adresTestowy,
      });
    }

    // 1b3) Pliki mierzone — oddajemy zawartosc, a licznik zapisze wizyte
    //      w zwykly sposob (przez router.fetch, ktory wola zapiszWizyteBota).
    if (PLIKI_MIERZONE.has(url.pathname)) {
      const plik = await zasob(env, url.origin, url.pathname);
      if (plik.status === 200) return plik;
      // Gdyby pliku zabraklo — lecimy dalej i konczy sie normalnym 404.
    }

    // 1c) Pliki i katalogi kropkowe → 404. Żadna trasa React tak nie wygląda,
    //     a bez tego /.env, /.git/config czy /.htaccess dostawały aplikację
    //     z kodem 200 — czyli soft 404, dokładnie to, czego pozbywamy się
    //     w kroku 4. Wyjątkiem jest /.well-known/, które bywa potrzebne
    //     (security.txt, weryfikacje usług).
    if (/\/\.[^/]/.test(url.pathname) && !url.pathname.startsWith('/.well-known/')) {
      return odpowiedzZ(await zasob(env, url.origin, '/404.html'), 404, adresTestowy);
    }

    // 1c2) /.well-known/* — pliki dla MASZYN, nigdy dla ludzi.
    //
    //      Wyjatek wyzej wpuszcza caly ten katalog, bo bywa potrzebny
    //      (security.txt, weryfikacje uslug). Ale gdy pliku nie ma, zadanie
    //      spadalo do reguly 5 i dostawalo APLIKACJE REACT z kodem 200 —
    //      czyli 14,6 kB HTML-a dla klienta, ktory prosil o JSON z zasadami.
    //
    //      Zlapane na /.well-known/traffic-advice: 50 zadan tygodniowo od
    //      Chrome Privacy Preserving Prefetch Proxy, za kazdym razem strona
    //      zamiast odpowiedzi. Kod 200 znaczy tu "oto plik zasad", a to nie
    //      byl plik zasad — czyli miekkie 404, dokladnie ten sam blad, ktorego
    //      pozbywamy sie regula 4, tylko na sciezce bez rozszerzenia.
    //
    //      Brak pliku to poprawna odpowiedz: klient traktuje 404 jako "ta
    //      strona nic w tej sprawie nie deklaruje" i stosuje domyslne
    //      zachowanie. Nie trzeba niczego dodawac, trzeba przestac klamac.
    if (url.pathname.startsWith('/.well-known/')) {
      // Karta serwera MCP (SEP-1649, 10.12.2026). Szkic zmienia nazwe adresu,
      // wiec trzy adresy oddaja jeden plik. Wersje i narzedzia pilnuje
      // scripts/wdroz-magazyn.mjs.
      const karta = ['/.well-known/mcp/server-card.json', '/.well-known/mcp/server-cards.json', '/.well-known/mcp.json'].includes(url.pathname);
      const plik = await zasob(env, url.origin, karta ? '/.well-known/mcp/server-card.json' : url.pathname);
      if (plik.status === 200) {
        if (karta) {
          const naglowki = new Headers(plik.headers);
          naglowki.set('content-type', 'application/json; charset=utf-8');
          naglowki.set('access-control-allow-origin', '*');
          naglowki.set('cache-control', 'public, max-age=3600');
          return new Response(plik.body, { status: 200, headers: naglowki });
        }
        // Ten jeden plik ma wlasny typ tresci i warstwa assetow go nie zna,
        // bo nazwa nie ma rozszerzenia. Bez tego oddawalibysmy poprawna tresc
        // pod niepoprawna etykieta — a klient, ktory jej nie rozpozna, moze
        // uznac odpowiedz za niezrozumiala i zachowac sie tak, jakby pliku
        // nie bylo. Wtedy caly plik nie ma sensu.
        if (url.pathname === '/.well-known/traffic-advice') {
          const naglowki = new Headers(plik.headers);
          naglowki.set('content-type', 'application/trafficadvice+json');
          return new Response(plik.body, { status: 200, headers: naglowki });
        }
        // Od 21.10.2026 dwa pliki dla serwera MCP (dane.mojaserowarnia.pl):
        // katalog AI (SEP-2127) wskazuje klientom karte serwera, a plik klucza
        // potwierdza rejestrowi MCP, ze nazwa pl.mojaserowarnia/* jest nasza.
        // Katalog ma wlasny typ tresci i otwarty CORS wedlug specyfikacji;
        // plik klucza nie ma rozszerzenia, wiec typ trzeba podac recznie.
        // Spis uslug (RFC 9727): plik bez rozszerzenia, typ trzeba podac recznie.
        if (url.pathname === '/.well-known/api-catalog') {
          const naglowki = new Headers(plik.headers);
          naglowki.set('content-type', 'application/linkset+json; charset=utf-8');
          naglowki.set('access-control-allow-origin', '*');
          naglowki.set('cache-control', 'public, max-age=3600');
          return new Response(plik.body, { status: 200, headers: naglowki });
        }
        if (url.pathname === '/.well-known/ai-catalog.json' || url.pathname === '/.well-known/mcp-registry-auth') {
          const naglowki = new Headers(plik.headers);
          if (url.pathname.endsWith('.json')) {
            naglowki.set('content-type', 'application/ai-catalog+json; charset=utf-8');
            naglowki.set('access-control-allow-origin', '*');
            naglowki.set('access-control-allow-methods', 'GET');
            naglowki.set('cache-control', 'public, max-age=3600');
          } else {
            naglowki.set('content-type', 'text/plain; charset=utf-8');
          }
          return new Response(plik.body, { status: 200, headers: naglowki });
        }
        return plik;
      }
      return odpowiedzZ(await zasob(env, url.origin, '/404.html'), 404, adresTestowy);
    }

    // 1d) Ścieżki, które może chcieć wyłącznie skaner → 404. Krok 1c łapał tylko
    //     adresy kropkowe, a krok 4 tylko rozszerzenia, które faktycznie u nas
    //     występują. Wszystko poza tym spadało do kroku 5, czyli dostawało
    //     skorupę React z kodem 200.
    //
    //     ZMIERZONE 05.09.2026 na produkcji: /wp-login.php, /graphql, /wp-admin/
    //     i /actuator/health zwracały 200 i 14 252 B. Skutki były trzy:
    //       • soft 404 — dla Google sygnał niskiej jakości serwisu,
    //       • skaner dostaje 200 i wnioskuje, że WordPress tu stoi, więc wraca,
    //       • nasz własny wskaźnik błędów przestaje działać: skan z AS1004 miał
    //         w liczniku 27% odbitych zamiast ~100%, bo 52 z 72 żądań o pliki
    //         z sekretami odesłaliśmy z kodem 200.
    //
    //     Trzeci punkt jest tu najważniejszy, bo `odbite` to jeden z sygnałów
    //     punktacji w zrodla_botow(). Serwer psuł pomiar, który sam zasila.
    //
    //     ⚠ Ta sama wiedza żyje w dwóch miejscach: tu i w SQL-owej typ_sciezki().
    //     Nie da się tego scalić — worker nie sięga do bazy w ścieżce żądania.
    //     Przy zmianie listy zajrzeć w obie.
    if (SCIEZKA_SKANERA.test(url.pathname) || ROZSZERZENIE_OBCE.test(url.pathname)) {
      return odpowiedzZ(await zasob(env, url.origin, '/404.html'), 404, adresTestowy);
    }

    // 2) Bot podglądu linków albo crawler modelu → mirror. Jeden i drugi nie
    //    uruchamia JavaScriptu, więc na trasie React zobaczyłby pustą skorupę.
    //    Człowiek tego nie zobaczy: warunek dotyczy wyłącznie User-Agenta.
    const ua = request.headers.get('user-agent') || '';
    //    Tak samo kazdy, kto prosi o Markdown: tresc jest w lustrze, nie w skorupie.
    if (BOTY_PODGLADU.test(ua) || BOTY_MODELI.test(ua) || botBezPodpisu(request) || chceMarkdown(request)) {
      const mirror = MIRROR_POD_INNA_NAZWA[bezUkosnika]
        || (bezUkosnika === '/' || ROZSZERZENIE_PLIKU.test(bezUkosnika) ? null : bezUkosnika + '.html');
      if (mirror) {
        const odpowiedz = await zasob(env, url.origin, mirror);
        if (odpowiedz.status === 200) return oznaczMirror(odpowiedz);
      }
    }

    // 2b) Artykuły, które istnieją WYŁĄCZNIE jako plik statyczny, bez trasy React.
    //     Do 8.09.2026 człowiek dostawał je pod adresem .html. Od reguły 1a
    //     .html przekierowuje na czysty adres, a tam nie było czego podać:
    //     aplikacja React odpowiadała stroną 404, a pod /kultury/:slug
    //     komunikatem „Nie mamy takiej kultury". Przez tydzień ludzie z Google
    //     lądowali na pustej stronie, choć mapa strony i canonical wskazują
    //     właśnie czysty adres. Boty dostają ten sam plik regułą 2.
    //     Sprawdzenie przed wdrożeniem reguły 1a objęło tylko odpowiedzi dla
    //     botów, więc tej luki nie zobaczyło. Lista z przejścia 15.09.2026 przez
    //     wszystkie adresy mapy strony w działającej aplikacji.
    //     ⚠ Jeśli któryś z tych artykułów dostanie trasę React, usunąć go stąd.
    if (TYLKO_PLIK_STATYCZNY.has(bezUkosnika)) {
      const plik = await zasob(env, url.origin, bezUkosnika + '.html');
      if (plik.status === 200) return plik;
    }

    // 3) Katalog z index.html — odpowiednik DirectoryIndex Apache'a.
    //    Dotyczy /kultury/ i /wege/ (jedyne katalogi z index.html) oraz "/".
    //    UWAGA: dodanie public/<trasa>/index.html przesłoniłoby trasę React
    //    o tej nazwie. Stąd wyjątek ZAWSZE_APLIKACJA.
    if (!ROZSZERZENIE_PLIKU.test(url.pathname) && !ZAWSZE_APLIKACJA.has(bezUkosnika)) {
      const odpowiedz = await zasob(env, url.origin, (bezUkosnika === '/' ? '' : bezUkosnika) + '/index.html');
      // Jako mirror liczą się katalogi treści (/kultury/, /wege/) — tam index.html
      // to prawdziwy dokument dla botów. Strona główna NIE: pod "/" leży index.html
      // aplikacji React, czyli skorupa. Bot pod "/" i tak tu nie dojdzie — łapie go
      // wcześniej reguła 2, która oddaje mu /index-mirror.html. Oznaczenie jej jako mirrora zafałszowałoby
      // widok bot_czytane_strony. Wyszło na produkcji: prawdziwy ChatGPT-User dostał
      // pod "/" 13 810 B — tyle samo, co człowiek na trasie React.
      if (odpowiedz.status === 200) {
        return bezUkosnika === '/' ? odpowiedz : oznaczMirror(odpowiedz);
      }
    }

    // 3b) Brakujący plik w /assets/ → 410 Gone, nie 404.
    //     Vite daje przy każdym buildzie nowe hashe w nazwach, więc Bing wraca po
    //     pliki z poprzedniego wdrożenia — w ciągu doby 83 odpowiedzi 4xx wobec 36
    //     poprawnych. Strony działały, marnował się budżet indeksowania. 410 znaczy
    //     „usunięte na stałe" i crawlery przestają pytać szybciej niż po 404, które
    //     zachęca do ponawiania tygodniami.
    //     WYŁĄCZNIE /assets/: reszta serwisu ma dalej dostawać 404, bo tam brak pliku
    //     bywa literówką w adresie, a nie plikiem skasowanym na zawsze.
    if (url.pathname.startsWith('/assets/')) {
      return odpowiedzZ(await zasob(env, url.origin, '/404.html'), 410, adresTestowy);
    }

    // 4) Brakujący plik z rozszerzeniem → prawdziwe 404 (nie index.html z 200).
    if (ROZSZERZENIE_PLIKU.test(url.pathname)) {
      const strona = await zasob(env, url.origin, '/404.html');
      return odpowiedzZ(strona, 404, adresTestowy);
    }

    // 5) Wszystko inne to trasa React — aplikacja rozstrzyga sama, czy strona
    //    istnieje. Odpowiedź nigdy nie może być cache'owana: pod tym adresem
    //    jutro może stać zupełnie co innego.
    // Strona wypisania z wiadomosci nie ma po co stac w wynikach wyszukiwania.
    // Sama strona ustawia <meta name="robots"> juz po uruchomieniu JavaScriptu,
    // ale crawler czytajacy sam HTML tego nie zobaczy — wiec zakaz idzie tez
    // naglowkiem, ktory dziala bez wykonywania czegokolwiek. Adres niesie
    // prywatny token z maila: wyjątek od zasady bez noindex (README.md, „Noindex”).
    if (bezUkosnika === '/wypisz') {
      const spa = await zasob(env, url.origin, '/index.html');
      const naglowki = new Headers(spa.headers);
      naglowki.set('x-robots-tag', 'noindex, nofollow');
      return new Response(spa.body, { status: 200, headers: naglowki });
    }

    // 5b) Adres spoza tras React → prawdziwe 404 (20.11.2026). Wcześniej każdy
    //     wymyślony adres dostawał stronę główną z kodem 200 i „index, follow”,
    //     także Googlebot: miękkie 404 i ryzyko śmieciowych adresów w indeksie.
    //     Człowiek widzi tę samą stronę „nie znaleziono” z aplikacji, tylko z kodem 404.
    //     Trasy z parametrem (/przepisy/:id) dalej rozstrzyga aplikacja.
    //
    // 5c) Kultura albo przepis, których nie ma → też 404 (27.11.2026, audyt łączników: /kultury/to-nie-istnieje-xyz
    //     dawało 200). Trasa z parametrem pasuje do każdego adresu, więc rozstrzyga plik dla botów: każda kultura
    //     i każdy przepis ma swój public/<trasa>.html (sprawdzone 27.11: 188 kultur z bazy, 25 przepisów,
    //     5 kulinarnych, bez wyjątku). ⚠ Nowa kultura w bazie bez przegenerowanych mirrorów
    //     (scripts/gen-kultury-strony.py) dostanie tu 404, choć aplikacja ją pokaże.
    //     /serowarnie/:slug tu nie ma: wizytówki są w bazie, a plik ma tylko jedna (strona sama daje noindex).
    const trasa = trasaAplikacji(zrodloAplikacji, bezUkosnika);
    let status = trasa ? 200 : 404;
    if (TRASY_Z_PLIKIEM.has(trasa)) {
      const plik = await zasob(env, url.origin, bezUkosnika + '.html');
      await plik.body?.cancel();
      if (plik.status !== 200) status = 404;
    }
    return odpowiedzZ(await zasob(env, url.origin, '/index.html'), status, adresTestowy);
  },
};

export default router;
