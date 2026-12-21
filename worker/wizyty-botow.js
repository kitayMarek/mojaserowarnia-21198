/**
 * mojaserowarnia.pl — licznik wizyt botów modeli językowych, z weryfikacją
 *
 * DLACZEGO NIE WYSTARCZY PANEL CLOUDFLARE: 2026-09-03 sprawdzone
 * doświadczalnie — AI Crawl Control przypisuje żądanie do operatora po samym
 * nagłówku User-Agent. Dwa `curl` z polskiego łącza, podpisane jako
 * PerplexityBot, podniosły tam "AI Answer retrievals" z 16 na 18. Nagłówek
 * ustawia klient, więc licznik oparty wyłącznie na nim mierzy deklaracje,
 * nie ruch. Ten moduł porównuje adres źródłowy z listami CIDR, które
 * operatorzy publikują właśnie po to, żeby dało się ich odróżnić od podszywek.
 *
 * CZEGO SIĘ STĄD NIE DOWIEMY: po co bot przyszedł. Zapytanie użytkownika nie
 * jest przekazywane w żadnym nagłówku i nie będzie — to cudze dane. Najbliżej
 * odpowiedzi "czego szukał" jest kod 404/410, czyli "pytał i nie dostał".
 *
 * PRYWATNOŚĆ: adres IP służy wyłącznie do porównania z listą i nigdzie nie
 * trafia. Zapisujemy numer sieci (ASN) i kraj — opisują serwerownię, nie osobę.
 */

// Listy zakresów publikowane przez operatorów. Wszystkie mają ten sam kształt:
// { creationTime, prefixes: [ { ipv4Prefix } | { ipv6Prefix } ] }.
// Sprawdzone 2026-09-03 — cztery adresy, każdy oddaje 200.
const ZRODLA_ZAKRESOW = {
  // Wyszukiwarki. Google i Bing publikuja swoje zakresy w dokladnie tym samym
  // formacie co operatorzy AI, wiec weryfikacja dziala bez zmian w kodzie.
  // To wazne przy KALIBRACJI: Google i Bing raportuja wlasna aktywnosc
  // w GSC i Bing Webmaster Tools, a tego nie da sie podrobic — wiec ich ruch
  // jest jedynym punktem, w ktorym mozna sprawdzic, czy licznik nie gubi zadan.
  Google: [
    'https://developers.google.com/static/search/apis/ipranges/googlebot.json',
    'https://developers.google.com/static/search/apis/ipranges/special-crawlers.json',
    'https://developers.google.com/static/search/apis/ipranges/user-triggered-fetchers-google.json',
  ],
  Microsoft: ['https://www.bing.com/toolbox/bingbot.json'],
  OpenAI: [
    'https://openai.com/gptbot.json',
    'https://openai.com/searchbot.json',
    'https://openai.com/chatgpt-user.json',
  ],
  // Jedna lista dla wszystkich trzech botów Anthropic (ClaudeBot, Claude-User,
  // Claude-SearchBot) — operator wystawia je pod wspólnym adresem.
  Anthropic: ['https://claude.com/crawling/bots.json'],
  // Apple publikuje adresy Applebota w tym samym formacie (sprawdzone 21.12.2026, 200). Do tego dnia Applebot
  // nie mial zadnej metody i kazda wizyta wychodzila jako niesprawdzona (55 tys. na mojagmina.org w 14 dni).
  Apple: ['https://search.developer.apple.com/applebot.json'],
  // Perplexity oddaje te dwa adresy przez 302 (stan na 2026-09-04). fetch()
  // w Workers domyślnie podąża za przekierowaniem, więc działa — ale gdyby
  // kiedyś przestało, listy przyjdą puste i operator zacznie wychodzić NULL.
  Perplexity: [
    'https://www.perplexity.com/perplexitybot.json',
    'https://www.perplexity.com/perplexity-user.json',
  ],
};

// Rozpoznanie bota z User-Agenta. KOLEJNOŚĆ MA ZNACZENIE — wzorce bardziej
// szczegółowe muszą stać przed ogólnymi.
//
// ⚠ Lista musi pozostać zgodna z BOTY_MODELI w worker/index.js. Tam regex
// decyduje o SERWOWANIU mirrora (logika krytyczna dla GEO), tutaj tylko
// o etykiecie w bazie — dlatego są to dwa osobne byty, a nie jeden.
const BOTY = [
  [/OAI-SearchBot/i,     'OpenAI',     'OAI-SearchBot'],
  [/ChatGPT-User/i,      'OpenAI',     'ChatGPT-User'],
  [/GPTBot/i,            'OpenAI',     'GPTBot'],
  [/Claude-SearchBot/i,  'Anthropic',  'Claude-SearchBot'],
  [/Claude-User/i,       'Anthropic',  'Claude-User'],
  [/ClaudeBot/i,         'Anthropic',  'ClaudeBot'],
  [/anthropic-ai/i,      'Anthropic',  'anthropic-ai'],
  [/Perplexity-User/i,   'Perplexity', 'Perplexity-User'],
  [/PerplexityBot/i,     'Perplexity', 'PerplexityBot'],
  // WYSZUKIWARKI. Zlecenie rozstrzyga: kategoryzujemy je, NIE filtrujemy.
  // Granica "wyszukiwarka kontra crawler AI" juz nie istnieje — Googlebot karmi
  // AI Overviews, Bingbot Copilota, a ChatGPT historycznie korzystal z indeksu
  // Bing. Czesci pracy "dla GPT" fizycznie nie da sie oddzielic po stronie
  // serwera. Filtrowanie kasowaloby dane bezpowrotnie; kategoria pozwala je
  // ciac dowolnie i zmienic zdanie pozniej.
  //
  // ⚠ To NIE zmienia serwowania: BOTY_MODELI w worker/index.js nadal nie
  // zawiera wyszukiwarek, wiec Googlebot dostaje trase React, a nie mirror.
  [/Googlebot-Image/i,   'Google',     'Googlebot-Image'],
  [/Googlebot/i,         'Google',     'Googlebot'],
  [/Google-Extended/i,   'Google',     'Google-Extended'],
  // ⚠ PRZED Bingbotem: podpis AdIdxBota zawiera slowo "bingbot", wiec przy
  //   odwrotnej kolejnosci nigdy by sie nie dopasowal. To crawler REKLAMOWY
  //   (sprawdza strony docelowe reklam Microsoft Advertising), nie wyszukiwarka
  //   i nie model — kategoria_bota() slusznie zostawia go w 'inne'.
  [/adidxbot/i,          'Microsoft',  'AdIdxBot'],
  [/Bingbot/i,           'Microsoft',  'Bingbot'],
  [/Applebot/i,          'Apple',      'Applebot'],
  [/Seznam-?Bot/i,       'inny',       'Seznam-Bot'],
  [/YandexBot|Yandex/i,  'inny',       'YandexBot'],
  [/Baiduspider/i,       'inny',       'Baiduspider'],
  [/Naverbot/i,          'inny',       'Naverbot'],
  // NARZEDZIA SEO — nie karmia zadnego modelu, ale zuzywaja budzet i warto
  // wiedziec, ile ich jest.
  [/AhrefsBot/i,         'inny',       'AhrefsBot'],
  [/SemrushBot/i,        'inny',       'SemrushBot'],
  [/DotBot/i,            'inny',       'DotBot'],
  [/MJ12bot/i,           'inny',       'MJ12bot'],
  // Nasza aplikacja analityczna (analiza.mojaserowarnia.pl) sprawdza przekierowania
  // adresow .html. Do 15.09.2026 zapisywala sie jako "(nierozpoznany podpis)".
  // Jako ruch wlasny oznacza ja i tak znacznik test-marek w podpisie.
  [/seo-evidence/i,      'Moja Serowarnia', 'seo-evidence'],
  // Poniżej operatorzy bez publicznej listy zakresów w tym formacie.
  // Trafiają do bazy ze zweryfikowany = NULL, czyli "nie da się rozstrzygnąć".
  [/CCBot/i,             'inny',       'CCBot'],
  [/cohere-ai/i,         'inny',       'cohere-ai'],
  [/MistralAI-User/i,    'inny',       'MistralAI-User'],
  [/DuckAssistBot/i,     'inny',       'DuckAssistBot'],
  [/meta-externalagent/i,'Meta',       'Meta-ExternalAgent'],
  [/Amazonbot/i,         'inny',       'Amazonbot'],
  [/Bytespider/i,        'inny',       'Bytespider'],
  [/YouBot/i,            'inny',       'YouBot'],
  [/Diffbot/i,           'inny',       'Diffbot'],

  // ── Dopisane 9 wrzesnia 2026 po przejrzeniu kubelka "(nierozpoznany podpis)".
  //
  // Mial 386 zadan na dobe i wygladal, jakby wymagal podpiecia gotowej bazy
  // botow. Po rozbiciu na podpisy okazalo sie, ze to OSIEMNASCIE nazw, z czego
  // wiekszosc ruchu nie ma nazwy Z PREMEDYTACJA — najwiekszy pojedynczy podpis
  // (177 zadan, 176 sciezek, 91% bledow, 139 prob o pliki wrazliwe) to zwykly
  // Chrome 131. Zadna baza nazw tego nie nazwie, bo to skaner w przebraniu.
  //
  // Dopisujemy wiec recznie te, ktore nazwe maja. Dziesiec minut zamiast nowej
  // zaleznosci do utrzymywania.
  [/GoogleOther/i,       'Google',     'GoogleOther'],
  [/DeepSeekBot/i,       'DeepSeek',   'DeepSeekBot'],
  [/facebookexternalhit/i, 'Meta',     'facebookexternalhit'],
  [/SleepBot/i,          'inny',       'SleepBot'],
  [/ShapBot/i,           'inny',       'ShapBot'],

  // ── Biblioteki HTTP, nie tozsamosci.
  //
  // Te podpisy nie mowia KTO przyszedl, tylko CZYM napisano skrypt. To nadal
  // wiecej niz "(nierozpoznany podpis)": wiadomo, ze to nie przegladarka
  // i nie znany crawler, tylko czyjes narzedzie. Weryfikacja jest tu z definicji
  // niemozliwa i tak ma zostac — nie ma czego weryfikowac.
  [/python-httpx/i,      'inny',       'python-httpx'],
  [/python-requests/i,   'inny',       'python-requests'],
  [/Go-http-client/i,    'inny',       'Go-http-client'],

  // Chrome pobiera strony z wyprzedzeniem, zeby otwieraly sie natychmiast
  // po klknieciu w wynikach wyszukiwania. Zaglada najpierw po
  // /.well-known/traffic-advice, zeby sprawdzic, czy strona nie protestuje.
  [/Chrome Privacy Preserving Prefetch Proxy/i, 'Google', 'Prefetch Proxy'],

  // ── Dopisane 27 pazdziernika 2026 po drugim przegladzie kubelka
  //    "(nierozpoznany podpis)": 14,6 tys. zadan w 30 dni, wiecej niz Googlebot.
  //
  // INNE BOTY AI (kategoria ai_inne). Glownie chinskie i otwarte modele.
  // Zaden z tych operatorow nie publikuje listy adresow, wiec kazde zadanie
  // jest "niesprawdzone". W pazdzierniku 2026 prawie caly ten ruch szedl
  // z jednej sieci chmurowej (AS396982), tej samej, z ktorej przychodza
  // podrobione GPTBoty i ClaudeBoty. Liczymy je mimo to (decyzja Marka),
  // ale w osobnej kategorii i osobnym raporcie z numerami sieci, zeby nie
  // mieszaly sie z potwierdzonymi i zeby kazdy mogl ocenic sam.
  //
  // ⚠ Operator "inny" przy OAI-AdsBot jest celowy. Operator 'OpenAI' wlaczylby
  //   sprawdzenie po listach OpenAI, a nie wiemy, czy ten bot z nich chodzi.
  //   Zla lista daje publiczny zarzut podszywania sie (patrz Amazon, 6.09).
  [/Kimi-SearchBot/i,    'Moonshot AI', 'Kimi-SearchBot'],
  [/KimiBot/i,           'Moonshot AI', 'KimiBot'],
  [/MoonshotBot/i,       'Moonshot AI', 'MoonshotBot'],
  [/xAI-SearchBot/i,     'xAI',         'xAI-SearchBot'],
  [/xAI-Grok/i,          'xAI',         'xAI-Grok'],
  [/GrokBot/i,           'xAI',         'GrokBot'],
  [/Qwenbot/i,           'Alibaba',     'Qwenbot'],
  [/ChatGLM-Spider/i,    'Zhipu AI',    'ChatGLM-Spider'],
  [/Hunyuan\//i,         'Tencent',     'Hunyuan'],
  [/PanguBot/i,          'Huawei',      'PanguBot'],
  [/YiBot/i,             '01.AI',       'YiBot'],
  [/Bravebot/i,          'Brave',       'Bravebot'],
  [/OAI-AdsBot/i,        'inny',        'OAI-AdsBot'],
  [/ExaSearchBot/i,      'Exa',         'ExaSearchBot'],
  [/KeenableBot/i,       'Keenable',    'KeenableBot'],
  [/boundless-deep-research/i, 'inny',  'boundless-deep-research'],

  // Meta: nowy crawler wyszukiwarki Meta AI i pobieranie na prosbe uzytkownika.
  // Weryfikacja po sieci AS32934, jak przy facebookexternalhit (ASN_OPERATORA).
  [/meta-webindexer/i,   'Meta',       'Meta-WebIndexer'],
  [/Meta-ExternalFetcher/i, 'Meta',    'Meta-ExternalFetcher'],
  // Google publikuje go jako zwyklego crawlera, wiec sprawdza go lista Google.
  [/Google-CloudVertexBot/i, 'Google', 'Google-CloudVertexBot'],

  [/DuckDuckBot/i,       'inny',       'DuckDuckBot'],
  [/SERankingBacklinksBot/i, 'inny',   'SERankingBacklinksBot'],
  [/AwarioBot/i,         'inny',       'AwarioBot'],

  // Skanery, ktore sie przedstawiaja: badania internetu i firmy bezpieczenstwa.
  [/paloaltonetworks/i,  'inny',       'Palo Alto Cortex Xpanse'],
  [/CensysInspect/i,     'inny',       'CensysInspect'],
  [/l9scan|leakix/i,     'inny',       'LeakIX'],
  [/InternetMeasurement/i, 'inny',     'InternetMeasurement'],
  [/iisec\.ac\.jp|Yokohama Institute of Information Security/i, 'inny', 'IISEC'],
  [/metabase-cve/i,      'inny',       'metabase-cve-detect'],
  [/visionheight/i,      'inny',       'visionheight'],
  [/CMS-Checker/i,       'inny',       'CMS-Checker'],

  // Pozostale narzedzia z nazwa.
  [/Cloudflare-AgentReadiness/i, 'inny', 'Cloudflare-AgentReadiness'],
  [/FortLineAgentShield/i, 'inny',     'FortLine'],
  [/huSpace/i,           'inny',       'huSpace'],
  [/LohiSoftBot/i,       'inny',       'LohiSoftBot'],
  [/ApcosysBot/i,        'inny',       'ApcosysBot'],
  [/TheWebReport/i,      'inny',       'TheWebReport'],
  [/Overture-Maps/i,     'inny',       'Overture-Maps'],
  [/wpbot\//i,           'inny',       'wpbot'],
  [/jscrawler/i,         'inny',       'jscrawler'],
  [/\(Gort\)/i,          'inny',       'Gort'],
  // Podglad linku generuje telefon osoby, ktora go wkleila, wiec to ruch
  // ludzi z ich wlasnych sieci. Bez weryfikacji: AS32934 by ich oskarzyl.
  [/WhatsApp\//i,        'inny',       'WhatsApp (podgląd linku)'],
  [/Google-Lens/i,       'inny',       'Google-Lens'],
  [/^DuckDuckGo\//i,     'inny',       'DuckDuckGo (aplikacja)'],
  [/^curl\//i,           'inny',       'curl'],
];

// --- FCrDNS: weryfikacja operatorow, ktorzy nie publikuja list zakresow ------
//
// FCrDNS (forward-confirmed reverse DNS) to metoda, ktora Google rekomenduje do
// weryfikacji Googlebota. Trzy kroki i ZADNEGO nie wolno pominac:
//   1. odwrotne DNS na adresie zrodlowym  -> nazwa hosta
//   2. nazwa musi konczyc sie domena operatora — dopasowanie SUFIKSU, nie
//      "contains". Roznica jest krytyczna: `evil-crawl.amazon.com.attacker.net`
//      zawiera "amazon.com", ale nalezy do atakujacego.
//   3. forward DNS na tej nazwie -> musi wrocic ten sam adres zrodlowy
// Bez kroku 3 wystarczyloby spreparowac wlasny rekord PTR.
//
// ⚠ WPISUJ TU WYLACZNIE DOMENY SPRAWDZONE PELNYM OBIEGIEM. Zly sufiks nie
// powoduje bledu — powoduje, ze KAZDY prawdziwy bot danego operatora nie
// przechodzi kroku 2 i zostaje publicznie oznaczony jako podszywacz.
//
// Kosztowalo nas to 6 wrzesnia 2026 dwadziescia cztery falszywe oskarzenia
// Amazona. Sufiks brzmial `.crawl.amazon.com` — domena, ktora NIE ISTNIEJE
// (NXDOMAIN). Amazon dokumentuje `crawl.amazonbot.amazon` i to ona przechodzi
// pelny obieg:
//     23.22.35.162                        -> PTR -> 23-22-35-162.crawl.amazonbot.amazon
//     23-22-35-162.crawl.amazonbot.amazon -> A   -> 23.22.35.162
//
// CCBot i Bytespider WYPADAJA z tej mapy do czasu takiego samego sprawdzenia.
// `.crawl.bytedance.com` rowniez nie rozwiazuje sie jako nazwa, a dla Common
// Crawl nie znalazlem udokumentowanego schematu PTR. Brak metody daje
// „niesprawdzone" — i to jest uczciwa odpowiedz. Zly sufiks daje „falszowane",
// czyli zarzut wobec cudzej firmy postawiony na podstawie naszej literowki.
const FCRDNS_SUFIKSY = {
  Amazonbot: ['.crawl.amazonbot.amazon'],
};

// Meta nie publikuje list w formacie prefixes ani nie wystawia PTR-ow —
// dokumentacja odsyla do numeru systemu autonomicznego. Cloudflare podaje go
// w request.cf.asn, wiec sprawdzenie jest darmowe i nie wymaga zapytania DNS.
const ASN_OPERATORA = {
  'Meta-ExternalAgent': [32934],
  // Podglady linkow z Facebooka. Ta sama siec co Meta-ExternalAgent, bo to ta
  // sama firma — a poniewaz Meta nie publikuje listy prefiksow, numer sieci
  // jest jedyna droga weryfikacji, jaka mamy.
  'facebookexternalhit': [32934],
  'Meta-WebIndexer': [32934],
  'Meta-ExternalFetcher': [32934],
};

/**
 * Zapytanie DNS przez DNS-over-HTTPS. Workers nie maja API do zwyklego DNS,
 * a to i tak jest lepsze: odpowiedz leci przez fetch, wiec zalapie sie na cache
 * brzegowy Cloudflare. Stad rezygnacja z tabeli `bot_ip_cache` ze zlecenia —
 * cel byl taki, zeby nie pytac DNS przy kazdej wizycie, i cacheTtl to zalatwia
 * bez dokladania dwoch zapytan do bazy na kazde zadanie bota.
 */
async function dns(nazwa, typ) {
  const adres = `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(nazwa)}&type=${typ}`;
  const o = await fetch(adres, {
    headers: { accept: 'application/dns-json' },
    cf: { cacheTtl: 86400, cacheEverything: true },
  });
  if (!o.ok) return null;
  const dane = await o.json();
  return (dane.Answer ?? []).filter((a) => a.type === (typ === 'PTR' ? 12 : typ === 'A' ? 1 : 28));
}

/** Adres w postaci wymaganej przez PTR: odwrocone oktety + .in-addr.arpa. */
function nazwaPtr(ip) {
  if (!ip.includes(':')) {
    const o = ip.split('.');
    if (o.length !== 4) return null;
    return o.slice().reverse().join('.') + '.in-addr.arpa';
  }
  const liczba = ipv6NaLiczbe(ip);
  if (liczba === null) return null;
  const hex = liczba.toString(16).padStart(32, '0');
  return hex.split('').reverse().join('.') + '.ip6.arpa';
}

export async function sprawdzFcrdns(ip, sufiksy) {
  try {
    const nazwa = nazwaPtr(ip);
    if (!nazwa) return { wynik: null, metoda: 'blad_sprawdzenia' };

    const ptr = await dns(nazwa, 'PTR');
    if (ptr === null) return { wynik: null, metoda: 'blad_sprawdzenia' };
    if (!ptr.length) return { wynik: false, metoda: 'fcrdns' };  // brak PTR = nie jest tym botem

    // Krok 2 — dopasowanie sufiksu. Kropka na koncu jest w odpowiedzi DNS
    // zawsze, wiec zdejmujemy ja przed porownaniem.
    const host = ptr[0].data.replace(/\.$/, '').toLowerCase();
    if (!sufiksy.some((s) => host.endsWith(s))) return { wynik: false, metoda: 'fcrdns' };

    // Krok 3 — potwierdzenie w druga strone.
    const typ = ip.includes(':') ? 'AAAA' : 'A';
    const wprzod = await dns(host, typ);
    if (wprzod === null) return { wynik: null, metoda: 'blad_sprawdzenia' };
    return { wynik: wprzod.some((a) => a.data === ip), metoda: 'fcrdns' };
  } catch {
    return { wynik: null, metoda: 'blad_sprawdzenia' };
  }
}

export function rozpoznajBota(ua) {
  for (const [wzorzec, operator, nazwa] of BOTY) {
    if (wzorzec.test(ua)) return { operator, bot: nazwa };
  }
  return null;
}

// --- Zamiana adresów na liczby, żeby dało się porównać maską ------------

function ipv4NaLiczbe(ip) {
  const czesci = ip.split('.');
  if (czesci.length !== 4) return null;
  let n = 0n;
  for (const czesc of czesci) {
    if (!/^\d{1,3}$/.test(czesc)) return null;
    const bajt = Number(czesc);
    if (bajt > 255) return null;
    n = (n << 8n) | BigInt(bajt);
  }
  return n;
}

function grupyNaLiczbe(grupy) {
  let n = 0n;
  for (const grupa of grupy) {
    if (!/^[0-9a-f]{1,4}$/i.test(grupa)) return null;
    n = (n << 16n) | BigInt(parseInt(grupa, 16));
  }
  return n;
}

function ipv6NaLiczbe(ip) {
  let adres = ip;

  // Postać mieszana ::ffff:1.2.3.4 — ogon zapisany po staremu, zamieniamy
  // go na dwie grupy szesnastkowe, żeby dalej liczyć jednolicie.
  const ostatniDwukropek = adres.lastIndexOf(':');
  const ogon = adres.slice(ostatniDwukropek + 1);
  if (ogon.includes('.')) {
    const czworka = ipv4NaLiczbe(ogon);
    if (czworka === null) return null;
    adres = adres.slice(0, ostatniDwukropek + 1)
      + (czworka >> 16n).toString(16) + ':' + (czworka & 0xffffn).toString(16);
  }

  const polowki = adres.split('::');
  if (polowki.length > 2) return null;

  if (polowki.length === 1) {
    const grupy = adres.split(':');
    return grupy.length === 8 ? grupyNaLiczbe(grupy) : null;
  }

  const lewe  = polowki[0] ? polowki[0].split(':') : [];
  const prawe = polowki[1] ? polowki[1].split(':') : [];
  const brakujace = 8 - lewe.length - prawe.length;
  if (brakujace < 0) return null;
  return grupyNaLiczbe([...lewe, ...Array(brakujace).fill('0'), ...prawe]);
}

function wZakresie(adres, siec, dlugosc, szerokosc) {
  if (adres === null || siec === null) return false;
  if (dlugosc < 0 || dlugosc > szerokosc) return false;
  if (dlugosc === 0) return true;
  const maska = ((1n << BigInt(dlugosc)) - 1n) << BigInt(szerokosc - dlugosc);
  return (adres & maska) === (siec & maska);
}

// --- Listy zakresów: pobranie i przechowanie ----------------------------

// Dwa poziomy pamięci, żeby nie pytać operatorów przy każdej wizyty bota:
//  • `cacheTtl` na fetchu — Cloudflare trzyma odpowiedź na brzegu przez dobę,
//  • `pamiec` w isolate — pomaga przy seriach żądań z tego samego bota.
// Isolate żyje krótko i to jest w porządku: po jego wygaśnięciu i tak
// odpowie cache brzegowy, a nie serwer operatora.
let pamiec = null;
const PAMIEC_MS = 60 * 60 * 1000;

async function pobierzZakresy(operator) {
  const zakresy = { v4: [], v6: [] };
  const odpowiedzi = await Promise.all(
    ZRODLA_ZAKRESOW[operator].map((adres) =>
      fetch(adres, { cf: { cacheTtl: 86400, cacheEverything: true } })
        .then((o) => (o.ok ? o.json() : null))
        .catch(() => null)
    )
  );

  for (const dane of odpowiedzi) {
    for (const wpis of dane?.prefixes ?? []) {
      if (wpis.ipv4Prefix) {
        const [siec, dlugosc] = wpis.ipv4Prefix.split('/');
        zakresy.v4.push([ipv4NaLiczbe(siec), Number(dlugosc)]);
      } else if (wpis.ipv6Prefix) {
        const [siec, dlugosc] = wpis.ipv6Prefix.split('/');
        zakresy.v6.push([ipv6NaLiczbe(siec), Number(dlugosc)]);
      }
    }
  }
  return zakresy;
}

async function wszystkieZakresy() {
  if (pamiec && Date.now() - pamiec.czas < PAMIEC_MS) return pamiec.dane;

  const operatorzy = Object.keys(ZRODLA_ZAKRESOW);
  const pobrane = await Promise.all(operatorzy.map(pobierzZakresy));
  const dane = Object.fromEntries(operatorzy.map((o, i) => [o, pobrane[i]]));

  // Pusty wynik zapisalibyśmy na godzinę i przez tę godzinę każdy prawdziwy
  // bot wyglądałby na podszywacza — gorzej niż brak danych. Więc nie zapisujemy.
  const cokolwiekJest = Object.values(dane).some((z) => z.v4.length || z.v6.length);
  if (cokolwiekJest) pamiec = { czas: Date.now(), dane };
  return dane;
}

/**
 * Czy adres należy do sieci operatora.
 * Zwraca { wynik, metoda }. `wynik` to true / false / null, gdzie null znaczy
 * „nie da się rozstrzygnąć"
 * (operator nie publikuje listy albo lista jest chwilowo nieosiągalna).
 * Rozróżnienie jest istotne: false to zarzut podszywania się i musi być pewny.
 */
export async function czyZOperatora(ip, operator) {
  if (!ip || !ZRODLA_ZAKRESOW[operator]) return { wynik: null, metoda: 'brak_metody' };

  const zakresy = (await wszystkieZakresy())[operator];
  if (!zakresy) return { wynik: null, metoda: 'blad_sprawdzenia' };

  // Kazdy skonfigurowany operator publikuje co najmniej jeden prefiks IPv4.
  // Obie listy puste znacza wiec, ze pobranie sie nie udalo — a to co innego
  // niz "operator nie publikuje IPv6". Rozroznienie idzie do kolumny metoda.
  if (!zakresy.v4.length && !zakresy.v6.length) return { wynik: null, metoda: 'blad_sprawdzenia' };

  const szescnastkowy = ip.includes(':');
  const lista = szescnastkowy ? zakresy.v6 : zakresy.v4;

  // ⚠ Brak prefiksów DLA TEJ WERSJI ADRESU musi dać null, nie false. Stan na
  // 2026-09-04: ŻADEN z sześciu plików operatorów nie zawiera ani jednego
  // ipv6Prefix (OpenAI 21/35/207, Anthropic 26, Perplexity 8/4 — wszystkie
  // wyłącznie IPv4). Poprzednia wersja sprawdzała, czy obie listy są puste
  // naraz, więc bot przychodzący po IPv6 trafiał na `[].some(...)` === false
  // i lądował w bot_podszywacze jako rzekomy oszust. Fałszywe oskarżenie jest
  // tu gorsze od braku rozstrzygnięcia: to na `false` opiera się cały zarzut.
  if (!lista.length) return { wynik: null, metoda: 'brak_metody' };

  const adres = szescnastkowy ? ipv6NaLiczbe(ip) : ipv4NaLiczbe(ip);
  if (adres === null) return { wynik: null, metoda: 'blad_sprawdzenia' };
  return {
    wynik: lista.some(([siec, dlugosc]) => wZakresie(adres, siec, dlugosc, szescnastkowy ? 128 : 32)),
    metoda: 'ip_lista',
  };
}

/**
 * Ktory operator ma ten adres na swojej liscie. To czyZOperatora zadane
 * odwrotnie: tam znamy nazwe z podpisu i sprawdzamy adres, tu nie mamy zadnej
 * nazwy i szukamy jej po adresie.
 *
 * PO CO. Model w trybie agenta nie chodzi po stronach jak crawler — chodzi
 * PRZEGLADARKA. Jego zadania niosa `sec-fetch-mode` i `accept-language`,
 * wiec wypadaja z licznika na warunku „to czlowiek" w zapiszWizyteBota,
 * i to zanim ktokolwiek sprawdzi, skad przyszly. Jedno wejscie agenta to
 * kilkadziesiat takich zadan; u operatora hostingu widac je wszystkie,
 * u nas ani jednego.
 *
 * DLACZEGO TO NIE LAMIE ZASADY „nie logujemy ludzi". Z opublikowanej listy
 * crawlerow operatora nie chodzi po internecie zaden czlowiek — to serwerownia
 * wystawiona wlasnie po to, zeby dalo sie ja rozpoznac. Adres z tej listy jest
 * dowodem, ze zadanie nie jest ruchem prywatnym. Nic poza taka lista tego
 * warunku nie przechodzi.
 *
 * Zwraca nazwe operatora albo null. Zadnych zapytan DNS — samo porownanie
 * z lista trzymana w pamieci, wiec tanie takze przy ruchu ludzi.
 */
export async function ktoZListy(ip) {
  if (!ip) return null;

  const szescnastkowy = ip.includes(':');
  const adres = szescnastkowy ? ipv6NaLiczbe(ip) : ipv4NaLiczbe(ip);
  if (adres === null) return null;

  for (const [operator, zakresy] of Object.entries(await wszystkieZakresy())) {
    const lista = szescnastkowy ? zakresy.v6 : zakresy.v4;
    const bity = szescnastkowy ? 128 : 32;
    if (lista.some(([siec, dlugosc]) => wZakresie(adres, siec, dlugosc, bity))) return operator;
  }
  return null;
}

/**
 * Waga zadania w bajtach — tyle, ile wazy PYTANIE, a nie odpowiedz.
 *
 * PO CO. Rozmiar odpowiedzi zapisujemy od poczatku, ale bez drugiej strony nie
 * mowi on nic o wymianie. Dopiero razem widac, na czym ten handel polega: bot
 * przysyla kilkaset bajtow naglowkow i zabiera kilkadziesiat kilobajtow tresci.
 * Ten stosunek jest tez jedynym sygnalem, ktory samoczynnie wylapalby pomylke
 * w rodzaju obrazka Open Graph wazacego megabajt.
 *
 * ⚠ CO TA LICZBA NAPRAWDE ZNACZY. Dwie rzeczy trzeba wiedziec, zanim sie ja
 * gdziekolwiek poda:
 *  1. Liczymy tak, jakby szlo po HTTP/1.1. Prawdziwe polaczenie uzywa HTTP/2
 *     albo /3, gdzie naglowki ida skompresowane (HPACK/QPACK) — wiec to jest
 *     GORNE OSZACOWANIE, czesto dwu-trzykrotne.
 *  2. Liczymy to, co doszlo DO NASZEGO KODU, a nie to, co wyslal bot. Warstwa
 *     brzegowa dokleja po drodze swoje naglowki (cf-*, x-forwarded-*). Do
 *     porownywania gosci miedzy soba to nie szkodzi, bo kazdy dostaje ten sam
 *     dodatek. Do zdania "bot wyslal N bajtow" — szkodzi i tak pisac nie wolno.
 */
function wagaZadania(request) {
  try {
    // Linia zadania: METODA SP sciezka SP HTTP/1.1 CRLF
    let bajty = request.method.length + new URL(request.url).pathname.length + 13;
    for (const [nazwa, wartosc] of request.headers) bajty += nazwa.length + wartosc.length + 4;
    bajty += 2;  // pusta linia konczaca naglowki

    // Cialo — u nas praktycznie zawsze zero, bo boty wysylaja GET.
    const cialo = Number(request.headers.get('content-length'));
    return bajty + (Number.isFinite(cialo) && cialo > 0 ? cialo : 0);
  } catch {
    return null;
  }
}

// --- Przyjscia z odpowiedzi modelu ---------------------------------------

/**
 * Znaczniki, po ktorych poznajemy, ze czlowiek przyszedl Z ODPOWIEDZI modelu.
 *
 * Dwie drogi, bo klienci czatu roznie sie zachowuja: część dokleja wlasny
 * znacznik do adresu, czesc zostawia zwyklego odsylacza, a czesc nie robi ani
 * jednego, ani drugiego — i tych ostatnich nie zobaczymy nigdy. Zero przy
 * danym operatorze nie znaczy wiec "nikt nie klika", tylko "nie umiemy
 * zobaczyc" — i tak trzeba to podawac.
 */
const ZNACZNIKI_AI = [
  [/^chatgpt\.com$|^chat\.openai\.com$/i, 'ChatGPT'],
  [/^www\.perplexity\.ai$|^perplexity\.ai$/i, 'Perplexity'],
  [/^copilot\.microsoft\.com$/i, 'Copilot'],
  // www.bing.com to wyszukiwarka i Copilot w Bingu pod jednym adresem, a odsylacz
  // niesie tylko domene. Do 15.09.2026 calosc szla jako 'Copilot' i zawyzala ruch
  // z AI na publicznej stronie; wiekszosc to zwykle wyszukiwanie, stad 'Bing'.
  [/^www\.bing\.com$|^bing\.com$/i, 'Bing'],
  [/^gemini\.google\.com$/i, 'Gemini'],
  [/^claude\.ai$/i, 'Claude'],
];

export function zrodloOdpowiedzi(request, url) {
  // 1. Znacznik w adresie — ChatGPT dokleja utm_source=chatgpt.com,
  //    Perplexity utm_source=perplexity.
  const utm = (url.searchParams.get('utm_source') || '').toLowerCase();
  if (utm) {
    // Nie tylko modele: nasz wlasny list tez dostaje znacznik. Dzieki temu
    // wiadomo, ilu z odbiorcow faktycznie weszlo — a to jest jedyna liczba,
    // ktora mowi, czy ten kanal cokolwiek robi.
    if (utm === 'list') return 'Lista';
    // Linki z odpowiedzi serwera MCP bazy kultur (dane.mojaserowarnia.pl,
    // worker-magazyn/). Od 21.10.2026. Stoi przed modelami, bo model, ktory
    // cytuje magazyn, moze dokleic wlasny znacznik; get() bierze pierwszy.
    // Od 25.10.2026 serwer dokleja utm_campaign ze znacznikiem aplikacji
    // (?z= w adresie lacznika, worker-magazyn/src/index.js): „Magazyn: asystent-jana”.
    // Kolumna zrodlo ma 60 znakow, stad 50 na znacznik.
    if (utm === 'magazyn') {
      const aplikacja = (url.searchParams.get('utm_campaign') || '').toLowerCase().replace(/[^a-z0-9/_-]/g, '').slice(0, 50);
      return aplikacja ? `Magazyn: ${aplikacja}` : 'Magazyn';
    }
    if (utm.includes('chatgpt') || utm.includes('openai')) return 'ChatGPT';
    if (utm.includes('perplexity')) return 'Perplexity';
    if (utm.includes('copilot')) return 'Copilot';
    if (utm.includes('bing')) return 'Bing';
    if (utm.includes('gemini')) return 'Gemini';
    if (utm.includes('claude') || utm.includes('anthropic')) return 'Claude';
  }
  // 2. Adres odsylajacy — bierzemy SAMA NAZWE SERWISU, nigdy sciezki: sciezka
  //    odsylajaca potrafi zawierac tresc pytania, a tego nie chcemy widziec
  //    ani przechowywac.
  try {
    const skad = request.headers.get('referer');
    if (!skad) return null;
    const host = new URL(skad).hostname;
    for (const [wzorzec, nazwa] of ZNACZNIKI_AI) if (wzorzec.test(host)) return nazwa;

    // 3. Kazdy inny serwis odsylajacy — sama nazwa. Dopisane 10 wrzesnia 2026:
    //    wczesniej wszystko poza modelami wypadalo stad jako null, wiec licznik
    //    nie widzial ani Facebooka, ani zadnego innego odsylacza z zewnatrz.
    //    Mierzylismy waski wycinek i po samym raporcie nie bylo tego widac.
    //
    //    Normalizacja MUSI byc po tescie wyzej, nie przed: wzorzec Binga to
    //    ^www\.bing\.com$, wiec scieciem 'www.' zmienilbym, co do niego trafia.
    const czysty = host.toLowerCase().replace(/^www\./, '');

    //    Wlasny serwis to nawigacja wewnetrzna, nie przyjscie z zewnatrz.
    if (czysty === url.hostname.toLowerCase().replace(/^www\./, '')) return null;

    //    Wejscia BEZ odsylacza zostaja NIEZAPISANE — obsluguje to `return null`
    //    wyzej. Kubelek 'bezposrednie' to dokladnie ta bezuzyteczna kategoria,
    //    przed ktora ten licznik mial byc odpowiedzia; dokladanie jej tutaj
    //    cofneloby caly sens pomiaru.
    return czysty.slice(0, 60);
  } catch {
    // pokreczony odsylacz — trudno, nie zgadujemy
  }
  return null;
}

/**
 * Zlicza przyjscie czlowieka z odpowiedzi modelu. Slupek dzienny: dzien,
 * zrodlo, sciezka, licznik. Bez adresu, bez podpisu, bez godziny — z takiego
 * wiersza nie da sie odtworzyc ani osoby, ani pojedynczej wizyty.
 *
 * Po co, skoro jest Analytics: bo Analytics wrzuca wizyty bez odsylacza do
 * kubelka "(bezposrednie)", ktory u nas ma 31% ruchu i nie mowi nic. Tu
 * pytamy wezej i dostajemy odpowiedz albo jawne zero.
 */
export async function zapiszPrzyjscie(request, env, status) {
  try {
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) return;
    const url = new URL(request.url);
    if (url.hostname.endsWith('.workers.dev')) return;

    // Tylko ruch ludzi. Bot idzie do bot_visits i nie ma tu czego szukac.
    const przegladarka = request.headers.get('sec-fetch-mode')
                      || request.headers.get('accept-language');
    if (!przegladarka) return;

    // Od 15.09.2026 tylko wejscia, ktore koncza sie strona:
    //  - bez przekierowan 3xx: przegladarka niesie odsylacz dalej, wiec wejscie
    //    na adres .html liczylo sie dwa razy, przed 301 i po nim,
    //  - bez wstepnych pobran (Sec-Purpose: prefetch), ktore Chrome robi, zanim
    //    ktokolwiek kliknie,
    //  - bez obrazkow i zapytan w tle, gdy przegladarka mowi, czego chce.
    if (status >= 300 && status < 400) return;
    if (/prefetch|prerender/i.test(request.headers.get('sec-purpose') || request.headers.get('purpose') || '')) return;
    const cel = request.headers.get('sec-fetch-dest');
    if (cel && cel !== 'document') return;

    // Global Privacy Control: nota prawna obiecuje, ze takie wejscie trafia
    // wylacznie do sumy dnia (tabela wejscia_ludzi), a raport przyjsc publikuje
    // zrodlo i strone.
    if (request.headers.get('sec-gpc') === '1') return;

    const zrodlo = zrodloOdpowiedzi(request, url);
    if (!zrodlo) return;

    await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/zlicz_przyjscie`, {
      method: 'POST',
      headers: {
        apikey: env.SUPABASE_SERVICE_KEY,
        authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ _zrodlo: zrodlo, _sciezka: url.pathname }),
    });
  } catch {
    // Licznik jest dodatkiem i nigdy nie moze przewrocic serwowania stron.
  }
}

// --- Zapis ---------------------------------------------------------------

/**
 * Zapisuje jedną wizytę bota. Wołać przez ctx.waitUntil() — działa PO
 * odesłaniu odpowiedzi, więc nie opóźnia bota nawet o milisekundę.
 *
 * `wynik` to { status, rozmiar, mirror } — router podaje je wprost, bo tylko
 * on wie, czy bot dostał mirror, czy skorupę React.
 *
 * `tabela`: Serowarnia pisze do bot_visits, mojapasza.com (pasze/worker) do
 * bliźniaczej bot_visits_pasze, żeby ruch dwóch serwisów się nie mieszał.
 *
 * Każdy błąd jest połykany celowo: logowanie jest dodatkiem i nigdy nie może
 * przewrócić serwowania stron. Brak sekretów = moduł po prostu nic nie robi,
 * co pozwala wdrożyć kod przed ustawieniem klucza.
 */
export async function zapiszWizyteBota(request, wynik, env, tabela = 'bot_visits') {
  try {
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) return;

    const ua = request.headers.get('user-agent') || '';
    let kto = rozpoznajBota(ua);

    if (!kto) {
      // RUCH BEZ PODPISU. Do 7 wrzesnia 2026 stalo tu `if (!kto) return;`
      // i wszystko spoza listy znanych nazw nie zostawialo zadnego sladu.
      // To samo pytanie wrocilo w niecala dobe trzy razy: 276 zadan dziennie
      // z pustym User-Agentem w panelu Cloudflare, trzej "uzytkownicy" w GA
      // ktorych nie znalismy, i "a moze sitemape czytal ktos nierozpoznany".
      //
      // NIE LOGUJEMY LUDZI. Przegladarka wysyla `sec-fetch-mode` (naglowek
      // metadanych zadania) albo przynajmniej `accept-language`. Skrypt
      // i prosty klient HTTP nie wysylaja zadnego z nich. Ten warunek jest
      // granica miedzy licznikiem BOTOW a licznikiem wszystkiego — bez niego
      // tabela zmienialaby przeznaczenie, a razem z nim zakres prywatnosci.
      const przegladarka = request.headers.get('sec-fetch-mode')
                        || request.headers.get('accept-language');

      if (przegladarka) {
        // ...ale naglowki przegladarki wysyla tez model chodzacy w trybie
        // agenta, bo on DOSLOWNIE uzywa przegladarki. Do 8 wrzesnia 2026
        // stalo tu samo `if (przegladarka) return;` i caly taki ruch przepadal
        // bez sladu — jedno wejscie agenta potrafi byc kilkudziesiecioma
        // zadaniami, ktorych nasz licznik nie widzial ani jednego.
        //
        // Rozstrzyga adres: z opublikowanej listy crawlerow operatora nie
        // chodzi po internecie zaden czlowiek. Wszystko inne z naglowkami
        // przegladarki nadal wypada.
        const operator = await ktoZListy(request.headers.get('cf-connecting-ip'));
        if (!operator) return;

        // Nazwy bota nie zmyslamy — zadanie jej nie podalo. Trafi przez
        // kategoria_bota() do 'inne', czyli poza statystyki crawlerow
        // i uzytkownikow AI, i tam ma zostac, dopoki nie zobaczymy, co to
        // naprawde jest.
        kto = { operator, bot: '(przegladarka z sieci operatora)' };
      } else {
        // BRAK PODPISU to co innego niz PODPIS, KTOREGO NIE ZNAMY, a do
        // 8 wrzesnia 2026 obie sytuacje dostawaly te sama etykiete. Skutek:
        // kazdy bot spoza naszej listy — na przyklad AdIdxBot, crawler
        // reklamowy Microsoftu, ktory przedstawia sie wzorowo — trafial do
        // kubelka "(bez podpisu)" i zawyzal liczbe, ktora publikujemy jako
        // "ruch, ktory nie przedstawia sie wcale".
        //
        // Lista nazw zawsze bedzie spozniona wobec rzeczywistosci, wiec ten
        // drugi kubelek nie zniknie nigdy — ale ma byc widoczny jako osobny,
        // bo znaczy dokladnie tyle: "nie nadazamy z lista", a nie "ktos sie
        // ukrywa". Zarzut ukrywania sie stawiamy tylko przy pustym podpisie.
        kto = ua.trim()
          ? { operator: 'nieznany', bot: '(nierozpoznany podpis)' }
          : { operator: 'nieznany', bot: '(bez podpisu)' };
      }
    }

    const url = new URL(request.url);

    // Adresy testowe *.workers.dev to kopia serwisu — ruch na nią nie mówi
    // nic o zainteresowaniu treścią i tylko zaszumiłby statystyki.
    if (url.hostname.endsWith('.workers.dev')) return;

    const ip = request.headers.get('cf-connecting-ip');
    const asn = request.cf?.asn ?? null;

    // TRZY DROGI WERYFIKACJI, w kolejnosci od najpewniejszej:
    //  1. lista zakresow publikowana przez operatora (OpenAI, Anthropic,
    //     Perplexity, Google, Microsoft),
    //  2. numer systemu autonomicznego — tam, gdzie operator odsyla do ASN
    //     zamiast publikowac prefiksy (Meta),
    //  3. FCrDNS — dla operatorow bez listy i bez ASN (Amazon, CommonCrawl,
    //     ByteDance).
    // Kazda konczy sie tym samym ksztaltem { wynik, metoda }, wiec reszta kodu
    // nie musi wiedziec, ktora zadzialala.
    let { wynik: zweryfikowany, metoda } = await czyZOperatora(ip, kto.operator);

    if (metoda === 'brak_metody' && ASN_OPERATORA[kto.bot]) {
      zweryfikowany = asn === null ? null : ASN_OPERATORA[kto.bot].includes(asn);
      metoda = asn === null ? 'blad_sprawdzenia' : 'asn_operatora';
    } else if (metoda === 'brak_metody' && FCRDNS_SUFIKSY[kto.bot] && ip) {
      ({ wynik: zweryfikowany, metoda } = await sprawdzFcrdns(ip, FCRDNS_SUFIKSY[kto.bot]));
    }

    // WEB BOT AUTH — standard IETF, w ktorym bot podpisuje zadanie kluczem
    // Ed25519. Docelowo zastapi listy IP. Na razie tylko LOGUJEMY obecnosc
    // naglowkow, bez walidacji: gdy adopcja wzrosnie, beda dane historyczne
    // i gotowe miejsce na implementacje.
    const maPodpis = Boolean(
      request.headers.get('signature-agent') ||
      (request.headers.get('signature-input') && request.headers.get('signature'))
    );


    const zapis = await fetch(`${env.SUPABASE_URL}/rest/v1/${tabela}`, {
      method: 'POST',
      headers: {
        apikey: env.SUPABASE_SERVICE_KEY,
        authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
        'content-type': 'application/json',
        prefer: 'return=minimal',
      },
      body: JSON.stringify({
        operator: kto.operator,
        bot: kto.bot,
        zweryfikowany,
        metoda_weryfikacji: metoda,
        ma_podpis: maPodpis,
        sciezka: url.pathname,
        status: wynik.status,
        rozmiar: wynik.rozmiar,
        rozmiar_zadania: wagaZadania(request),
        mirror: wynik.mirror,
        asn,
        kraj: request.cf?.country ?? null,
        ua: ua.slice(0, 500),
      }),
    });

    // Odrzucony zapis (brak tabeli, zły klucz, zmieniona kolumna) NIE może
    // przewrócić serwisu, ale musi zostawić ślad — inaczej licznik po cichu
    // nie działa i nikt się o tym nie dowie. Trafia do logów Workers, bo
    // observability jest włączona w wrangler.jsonc.
    if (!zapis.ok) {
      console.error(`${tabela}: zapis odrzucony`, zapis.status, (await zapis.text()).slice(0, 300));
    }
  } catch (blad) {
    console.error(`${tabela}: wyjątek przy zapisie`, blad?.message);
  }
}

// Udostępnione wyłącznie dla testów w scripts/test-wizyty-botow.mjs.
// Błąd w masce sprawiłby, że każdy prawdziwy bot zostałby uznany za
// podszywacza — dlatego ta część ma testy, mimo że reszta ich nie ma.
export const __wewnetrzne = { ipv4NaLiczbe, ipv6NaLiczbe, wZakresie, nazwaPtr, zrodloOdpowiedzi };
