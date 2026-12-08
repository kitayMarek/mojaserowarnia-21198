-- =============================================================================
-- DZIENNY PRZEGLAD ZBIERACZY: mail, gdy ktos spoza listy znanych botow pobral
-- w dobe duzo roznych stron (decyzja Marka z 8.12.2026)
-- =============================================================================
-- SERWIS I PROJEKT: mojaserowarnia.pl, Supabase projekt "Mojaserowarnia"
--                   (hsgxmbhunclhgzumafrk, organizacja Fermly). NIE projekt huba.
-- GDZIE WKLEIC:     SQL Editor tego projektu, calosc naraz, Run.
-- CO ZMIENIA:       dodaje funkcje public.zglos_zbieraczy i zadanie cron
--                   "przeglad-zbieraczy" (codziennie 6:45 UTC, czyli 7:45 czasu
--                   polskiego zima i 8:45 latem). Niczego nie usuwa ani nie
--                   zmienia w danych. Istniejacy alarm ciszy zostaje bez zmian.
-- CZY MOZNA POWTORZYC: tak, dowolna liczbe razy (CREATE OR REPLACE, zadanie
--                   cron jest najpierw zdejmowane).
-- JAK SPRAWDZIC:    select public.zglos_zbieraczy(true);   -- wysyla maila probnego
--                   select jobname, schedule from cron.job where jobname = 'przeglad-zbieraczy';
--
-- PO CO. 7 i 8 grudnia 2026 podpis "KontaktyFirm/1.0" pobral po kolei ponad
-- 4 tysiace wpisow katalogu firm w hubie, jedna strone co 21 sekund, z czterech
-- sieci. Przez dobe nikt tego nie zauwazyl, bo jedyny alarm pilnuje ciszy
-- licznikow, a nie nadmiaru. Zakaz po nazwie dziala tylko do zmiany nazwy,
-- wiec ten przeglad patrzy na ZACHOWANIE: ile ROZNYCH stron jeden podpis albo
-- jedna siec pobrala w 24 godziny.
--
-- KOGO SPRAWDZA. Tylko zadania z podpisem nierozpoznanym, pustym albo
-- z nieudana weryfikacja (podszywacze). Znane boty z potwierdzonym adresem
-- (Googlebot, ClaudeBot i podobne) pobieraja tysiace stron z definicji i tu
-- nie trafiaja. Licza sie tylko odpowiedzi 200: zbieracz, ktory dostaje juz
-- 403, nie zbiera, wiec nie budzi alarmu co rano.
--
-- CZEGO NIE ZOBACZY. Zbieracza, ktory udaje przegladarke kompletem naglowkow
-- (sec-fetch-mode, accept-language): licznik botow z zasady nie zapisuje
-- takich zadan, bo nie zapisuje ludzi.
--
-- Wlasne Workery rodziny (Moja Gmina, Targ, Policz i Kup pytajace huba) sa
-- pominiete po sieci AS13335 i podpisie. Gdy licznik przestanie je zapisywac,
-- ten warunek stanie sie zbedny, ale nie szkodzi.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.zglos_zbieraczy(
  _proba       BOOLEAN DEFAULT false,
  _prog_wpisow INTEGER DEFAULT 300,
  _prog_stron  INTEGER DEFAULT 1000
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  _od         TIMESTAMPTZ := now() - interval '24 hours';
  _sprawdzono BIGINT;
  _ile        INTEGER;
  _lista      TEXT;
  _zakazani   TEXT;
  _tresc      TEXT;
  _klucz      TEXT;
  _odbiorca   TEXT;
BEGIN
  WITH w AS MATERIALIZED (
    SELECT 'mojaserowarnia.pl'::text AS serwis, bot, ua, asn, kraj, sciezka, status, zweryfikowany
      FROM public.bot_visits       WHERE odwiedzono > _od AND NOT wlasne
    UNION ALL
    SELECT 'danerolne.com', bot, ua, asn, kraj, sciezka, status, zweryfikowany
      FROM public.bot_visits_hub   WHERE odwiedzono > _od AND NOT wlasne
    UNION ALL
    SELECT 'mojagmina.org', bot, ua, asn, kraj, sciezka, status, zweryfikowany
      FROM public.bot_visits_gmina WHERE odwiedzono > _od AND NOT wlasne
    UNION ALL
    SELECT 'mojapasza.com', bot, ua, asn, kraj, sciezka, status, zweryfikowany
      FROM public.bot_visits_pasze WHERE odwiedzono > _od AND NOT wlasne
  ), obcy AS (
    SELECT serwis,
           CASE WHEN btrim(coalesce(ua, '')) = '' THEN '(pusty podpis)' ELSE left(ua, 80) END AS podpis,
           asn, kraj, sciezka
    FROM w
    WHERE status = 200
      AND (bot IN ('(nierozpoznany podpis)', '(bez podpisu)') OR zweryfikowany = false)
      AND NOT (asn = 13335 AND (ua LIKE 'DaneRolne-%' OR ua LIKE 'MojaGmina/%' OR ua LIKE 'MojaSerowarnia-%'
                                OR ua IN ('targ-rolny', 'policz-i-kup')))
  ), grupy AS (
    SELECT serwis, 'podpis ' || podpis AS kto,
           count(*) AS zadan,
           count(DISTINCT sciezka) AS stron,
           count(DISTINCT sciezka) FILTER (WHERE sciezka LIKE '/wpis/%' OR sciezka LIKE '/serowarnie/%') AS wpisow,
           format('sieci: %s', count(DISTINCT asn)) AS obok,
           string_agg(DISTINCT kraj, ',') AS kraje
    FROM obcy GROUP BY serwis, podpis
    UNION ALL
    SELECT serwis, U&'sie\0107 AS' || coalesce(asn::text, '?'),
           count(*),
           count(DISTINCT sciezka),
           count(DISTINCT sciezka) FILTER (WHERE sciezka LIKE '/wpis/%' OR sciezka LIKE '/serowarnie/%'),
           format(U&'podpis\00f3w: %s', count(DISTINCT podpis)),
           string_agg(DISTINCT kraj, ',')
    FROM obcy GROUP BY serwis, asn
  ), trafione AS (
    SELECT * FROM grupy WHERE wpisow > _prog_wpisow OR stron > _prog_stron
  )
  SELECT (SELECT count(*) FROM w),
         (SELECT count(*) FROM trafione),
         (SELECT string_agg(
                   format(U&'%s, %s: %s r\00f3\017cnych wpis\00f3w, %s r\00f3\017cnych stron, %s \017c\0105da\0144, %s, kraje: %s',
                          serwis, kto, wpisow, stron, zadan, obok, coalesce(kraje, '?')),
                   chr(10) ORDER BY wpisow DESC, stron DESC, kto)
            FROM trafione)
    INTO _sprawdzono, _ile, _lista;

  -- Podpisy z pelnym zakazem: czy nadal przychodza i czy dostaja odmowe.
  -- Nowa nazwe dopisz do VALUES.
  SELECT string_agg(format(U&'%s %s pr\00f3b, z tego %s odrzuconych (403)', nazwa, proby, odrzucone), '; ' ORDER BY nazwa)
    INTO _zakazani
  FROM (
    SELECT z.nazwa, count(*) AS proby, count(*) FILTER (WHERE v.status = 403) AS odrzucone
    FROM (VALUES ('KontaktyFirm')) AS z(nazwa)
    JOIN (
      SELECT ua, status FROM public.bot_visits       WHERE odwiedzono > _od AND NOT wlasne
      UNION ALL
      SELECT ua, status FROM public.bot_visits_hub   WHERE odwiedzono > _od AND NOT wlasne
      UNION ALL
      SELECT ua, status FROM public.bot_visits_gmina WHERE odwiedzono > _od AND NOT wlasne
      UNION ALL
      SELECT ua, status FROM public.bot_visits_pasze WHERE odwiedzono > _od AND NOT wlasne
    ) v ON v.ua ILIKE '%' || z.nazwa || '%'
    GROUP BY z.nazwa
  ) s;

  IF _ile = 0 AND NOT _proba THEN
    RETURN format(U&'bez zbieraczy: sprawdzono %s \017c\0105da\0144 bot\00f3w z ostatnich 24 godzin; zakazane podpisy: %s',
                  _sprawdzono, coalesce(_zakazani, U&'\017cadnych pr\00f3b'));
  END IF;

  _tresc := CASE WHEN _ile = 0
                 THEN format(U&'Pr\00f3ba przegl\0105du zbieraczy. W ostatnich 24 godzinach nikt spoza listy znanych bot\00f3w nie przekroczy\0142 prog\00f3w (sprawdzono %s \017c\0105da\0144 bot\00f3w).',
                             _sprawdzono)
                 ELSE U&'W ostatnich 24 godzinach kto\015b spoza listy znanych bot\00f3w pobra\0142 du\017co r\00f3\017cnych stron:'
                      || chr(10) || chr(10) || _lista END
            || chr(10) || chr(10)
            || format(U&'Progi: ponad %s r\00f3\017cnych wpis\00f3w (adresy /wpis/ i /serowarnie/) albo ponad %s r\00f3\017cnych stron jednego serwisu w 24 godziny. Liczone s\0105 tylko odpowiedzi 200, osobno wed\0142ug podpisu i wed\0142ug sieci, wi\0119c jeden zbieracz mo\017ce zaj\0105\0107 kilka linijek.',
                      _prog_wpisow, _prog_stron)
            || chr(10)
            || 'Zakazane podpisy w tej dobie: ' || coalesce(_zakazani, U&'\017cadnych pr\00f3b') || '.'
            || chr(10) || chr(10)
            || U&'Zakaz dla nowego podpisu dopisuje si\0119 w hubie (BOTY_ZAKAZANE w src/boty-trenujace.js) i w robots.txt serwis\00f3w.';

  -- Odczyt z Vault w bloku z wyjatkiem, tak jak w alarmie ciszy: brak sekretu
  -- ma zwrocic tresc, a nie wywrocic zadania cron.
  BEGIN
    SELECT decrypted_secret INTO _klucz FROM vault.decrypted_secrets WHERE name = 'klucz_alertu_botow';
    SELECT decrypted_secret INTO _odbiorca FROM vault.decrypted_secrets WHERE name = 'odbiorca_alertow';
  EXCEPTION WHEN OTHERS THEN
    _klucz := NULL;
    _odbiorca := NULL;
  END;

  IF _klucz IS NULL OR _odbiorca IS NULL THEN
    RETURN U&'Przegl\0105d NIE zosta\0142 wys\0142any, w vault brakuje: '
           || concat_ws(', ',
                CASE WHEN _klucz IS NULL THEN 'klucz_alertu_botow' END,
                CASE WHEN _odbiorca IS NULL THEN 'odbiorca_alertow' END)
           || chr(10) || _tresc;
  END IF;

  PERFORM net.http_post(
    url := 'https://hsgxmbhunclhgzumafrk.supabase.co/functions/v1/send-notification',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || _klucz
    ),
    body := jsonb_build_object(
      'recipients', jsonb_build_array(_odbiorca),
      'subject', CASE WHEN _ile = 0
                      THEN U&'Licznik bot\00f3w: pr\00f3ba przegl\0105du zbieraczy'
                      ELSE U&'Licznik bot\00f3w: masowy zbieracz w ostatniej dobie' END,
      'message', _tresc
    )
  );

  RETURN CASE WHEN _ile = 0 THEN U&'wys\0142ano pr\00f3b\0119 przegl\0105du'
              ELSE format(U&'wys\0142ano przegl\0105d zbieraczy, linijek: %s', _ile) END;
END;
$$;

COMMENT ON FUNCTION public.zglos_zbieraczy(BOOLEAN, INTEGER, INTEGER) IS
  U&'Sprawdza ostatnie 24 godziny w czterech licznikach bot\00f3w i wysy\0142a maila, gdy podpis albo sie\0107 spoza listy znanych bot\00f3w pobra\0142a ponad _prog_wpisow r\00f3\017cnych wpis\00f3w albo ponad _prog_stron r\00f3\017cnych stron (tylko odpowiedzi 200). Pr\00f3ba: select public.zglos_zbieraczy(true);';

REVOKE ALL ON FUNCTION public.zglos_zbieraczy(BOOLEAN, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;

-- Harmonogram: codziennie 6:45 UTC, razem z alarmem ciszy.
SELECT cron.unschedule('przeglad-zbieraczy')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'przeglad-zbieraczy');

SELECT cron.schedule(
  'przeglad-zbieraczy',
  '45 6 * * *',
  $cron$ SELECT public.zglos_zbieraczy(); $cron$
);
