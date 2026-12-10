-- =============================================================================
-- SUMY DZIENNE WIZYT BOTOW: strona danerolne.com/boty czyta gotowe sumy
-- =============================================================================
-- SERWIS I PROJEKT: mojaserowarnia.pl, Supabase projekt "Mojaserowarnia"
--                   (hsgxmbhunclhgzumafrk). NIE projekt huba.
-- GDZIE WKLEIC:     SQL Editor tego projektu, calosc naraz, Run.
--                   Ostatnia linijka liczy sumy za 35 dni wstecz i moze potrwac
--                   minute albo dwie.
-- CO ZMIENIA:       dodaje tabele public.boty_sumy_dzienne, funkcje
--                   public.porownanie_botow_na_zywo i public.odswiez_sumy_botow,
--                   zadanie cron "sumy-botow" (codziennie 0:10 UTC) i podmienia
--                   tresc public.porownanie_botow. Nazwa, argumenty i kolumny
--                   wyniku porownanie_botow zostaja te same, wiec hub nie
--                   wymaga zmiany ani wdrozenia. Niczego nie usuwa z wizyt.
-- CZY MOZNA POWTORZYC: tak (IF NOT EXISTS, CREATE OR REPLACE, cron najpierw
--                   zdejmowany, sumy dnia sa liczone od nowa).
-- JAK SPRAWDZIC:    select count(*) from public.porownanie_botow(current_date - 13, current_date);
--                   (powinno trwac ulamek sekundy)
--
-- PO CO. Od 4 do 8 grudnia 2026 zbieracz KontaktyFirm pobieral z danerolne.com
-- 60-90 tysiecy stron na dobe. porownanie_botow liczylo sumy z surowych wizyt
-- przy kazdym wejsciu na strone, a strona pyta dwa razy (po 1000 wierszy).
-- Przy ponad 600 tysiacach wizyt w 7 dni zapytanie nie miescilo sie w limicie
-- czasu i strona pokazywala "baza odpowiedziala 500" (10.12.2026).
--
-- JAK DZIALA. Dni zakonczone (przed dzisiejsza doba UTC) sa czytane z tabeli
-- sum. Dzisiejsza doba jest liczona na zywo, wiec strona dalej pokazuje dzien
-- biezacy. Cron o 0:10 UTC liczy od nowa dwa ostatnie dni, zeby zlapac wizyty
-- zapisane z opoznieniem. Tabela sum jest mala (setki wierszy na dobe)
-- i nie ma w niej IP, podpisow, sieci, krajow ani sciezek.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.boty_sumy_dzienne (
  serwis        TEXT    NOT NULL,
  dzien         DATE    NOT NULL,
  kategoria     TEXT,
  operator      TEXT,
  bot           TEXT,
  zweryfikowany BOOLEAN,
  sciezka_typ   TEXT,
  kody          TEXT,
  wlasne        BOOLEAN,
  wizyt         BIGINT  NOT NULL,
  policzono     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS boty_sumy_dzienne_dzien_idx ON public.boty_sumy_dzienne (dzien);

COMMENT ON TABLE public.boty_sumy_dzienne IS
  'Sumy wizyt botow czterech serwisow po dniach UTC (z bot_visits, bot_visits_pasze, bot_visits_hub, bot_visits_gmina). Liczy public.odswiez_sumy_botow, cron sumy-botow o 0:10 UTC. Czyta porownanie_botow dla danerolne.com/boty.';

ALTER TABLE public.boty_sumy_dzienne ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.boty_sumy_dzienne FROM anon, authenticated;

-- Dotychczasowe liczenie z surowych wizyt, bez zmian, pod nowa nazwa.
CREATE OR REPLACE FUNCTION public.porownanie_botow_na_zywo(_od DATE, _do DATE)
RETURNS TABLE (
  serwis        TEXT,
  dzien         DATE,
  kategoria     TEXT,
  operator      TEXT,
  bot           TEXT,
  zweryfikowany BOOLEAN,
  sciezka_typ   TEXT,
  kody          TEXT,
  wlasne        BOOLEAN,
  wizyt         BIGINT
)
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  WITH wszystkie AS (
    SELECT 'mojaserowarnia.pl'::TEXT AS serwis, v.odwiedzono, v.kategoria, v.operator, v.bot, v.zweryfikowany, v.sciezka_typ, v.status, v.wlasne
    FROM public.bot_visits v
    UNION ALL
    SELECT 'mojapasza.com', v.odwiedzono, v.kategoria, v.operator, v.bot, v.zweryfikowany, v.sciezka_typ, v.status, v.wlasne
    FROM public.bot_visits_pasze v
    UNION ALL
    SELECT 'danerolne.com', v.odwiedzono, v.kategoria, v.operator, v.bot, v.zweryfikowany, v.sciezka_typ, v.status, v.wlasne
    FROM public.bot_visits_hub v
    UNION ALL
    SELECT 'mojagmina.org', v.odwiedzono, v.kategoria, v.operator, v.bot, v.zweryfikowany, v.sciezka_typ, v.status, v.wlasne
    FROM public.bot_visits_gmina v
  )
  SELECT
    w.serwis,
    (w.odwiedzono AT TIME ZONE 'UTC')::DATE,
    w.kategoria,
    w.operator,
    w.bot,
    w.zweryfikowany,
    w.sciezka_typ,
    CASE WHEN w.status < 300 THEN '2xx' WHEN w.status < 400 THEN '3xx' WHEN w.status < 500 THEN '4xx' ELSE '5xx' END,
    w.wlasne,
    count(*)
  FROM wszystkie w
  WHERE w.odwiedzono >= (_od::TIMESTAMP AT TIME ZONE 'UTC')
    AND w.odwiedzono <  ((_do + 1)::TIMESTAMP AT TIME ZONE 'UTC')
  GROUP BY 1, 2, 3, 4, 5, 6, 7, 8, 9
$$;

REVOKE ALL ON FUNCTION public.porownanie_botow_na_zywo(DATE, DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.porownanie_botow_na_zywo(DATE, DATE) TO service_role;

-- Liczy sumy od nowa, dzien po dniu (kazdy dzien osobno, zeby nie trzymac
-- naraz calego okresu).
CREATE OR REPLACE FUNCTION public.odswiez_sumy_botow(_od DATE, _do DATE)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _d   DATE;
  _k   INTEGER;
  _n   INTEGER := 0;
BEGIN
  FOR _d IN SELECT g::DATE FROM generate_series(_od, _do, INTERVAL '1 day') AS g LOOP
    DELETE FROM public.boty_sumy_dzienne WHERE dzien = _d;
    INSERT INTO public.boty_sumy_dzienne
      (serwis, dzien, kategoria, operator, bot, zweryfikowany, sciezka_typ, kody, wlasne, wizyt)
    SELECT z.serwis, z.dzien, z.kategoria, z.operator, z.bot, z.zweryfikowany, z.sciezka_typ, z.kody, z.wlasne, z.wizyt
    FROM public.porownanie_botow_na_zywo(_d, _d) z;
    GET DIAGNOSTICS _k = ROW_COUNT;
    _n := _n + _k;
  END LOOP;
  RETURN _n;
END;
$$;

REVOKE ALL ON FUNCTION public.odswiez_sumy_botow(DATE, DATE) FROM PUBLIC, anon, authenticated;

-- Strona: dni zakonczone z tabeli sum, dzisiejsza doba UTC na zywo.
CREATE OR REPLACE FUNCTION public.porownanie_botow(_od DATE, _do DATE)
RETURNS TABLE (
  serwis        TEXT,
  dzien         DATE,
  kategoria     TEXT,
  operator      TEXT,
  bot           TEXT,
  zweryfikowany BOOLEAN,
  sciezka_typ   TEXT,
  kody          TEXT,
  wlasne        BOOLEAN,
  wizyt         BIGINT
)
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT s.serwis, s.dzien, s.kategoria, s.operator, s.bot, s.zweryfikowany, s.sciezka_typ, s.kody, s.wlasne, s.wizyt
  FROM public.boty_sumy_dzienne s
  WHERE s.dzien >= _od
    AND s.dzien <= _do
    AND s.dzien <  (now() AT TIME ZONE 'UTC')::DATE
  UNION ALL
  SELECT z.serwis, z.dzien, z.kategoria, z.operator, z.bot, z.zweryfikowany, z.sciezka_typ, z.kody, z.wlasne, z.wizyt
  FROM public.porownanie_botow_na_zywo(GREATEST(_od, (now() AT TIME ZONE 'UTC')::DATE), _do) z
  WHERE _do >= (now() AT TIME ZONE 'UTC')::DATE
$$;

COMMENT ON FUNCTION public.porownanie_botow(DATE, DATE) IS
  'Sumy wizyt botow czterech serwisow po dniach UTC dla danerolne.com/boty: dni zakonczone z boty_sumy_dzienne, dzisiejsza doba na zywo z porownanie_botow_na_zywo. Tylko agregaty, bez IP, podpisow, ASN, krajow i sciezek.';

REVOKE ALL ON FUNCTION public.porownanie_botow(DATE, DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.porownanie_botow(DATE, DATE) TO service_role;

-- Harmonogram: codziennie 0:10 UTC, dwa ostatnie zakonczone dni.
SELECT cron.unschedule('sumy-botow')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'sumy-botow');

SELECT cron.schedule(
  'sumy-botow',
  '10 0 * * *',
  $cron$ SELECT public.odswiez_sumy_botow((now() AT TIME ZONE 'UTC')::DATE - 2, (now() AT TIME ZONE 'UTC')::DATE - 1); $cron$
);

-- Sumy wstecz: 35 zakonczonych dni (strona pokazuje najwyzej 28).
SELECT public.odswiez_sumy_botow((now() AT TIME ZONE 'UTC')::DATE - 35, (now() AT TIME ZONE 'UTC')::DATE - 1) AS policzonych_wierszy;
