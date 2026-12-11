-- ==========================================================================
-- Liczniki pokazan i klikniec ofert sklepow z lacznika dane.mojaserowarnia.pl
--
-- SERWIS I PROJEKT: Moja Serowarnia, projekt Supabase Serowarni (hsgxmbhunclhgzumafrk).
-- GDZIE WKLEIC:     Supabase > SQL Editor tego projektu, potem Run.
-- CO ZMIENIA:       dodaje tabele oferty_kultur_liczniki i dwie funkcje. Niczego nie usuwa
--                   i nie rusza istniejacych danych.
-- CZY MOZNA POWTORZYC: tak.
-- JAK SPRAWDZIC:    wynik pod edytorem: tabela 1, funkcje 2, anon false, service_role true.
--
-- Same sumy na dzien: oferta (skrot adresu strony produktu), sklep (domena), aplikacja
-- (znacznik ?z=), ruch wlasny. Bez adresu IP, ciasteczek, User-Agenta i godziny.
-- Wzor: oferty_pasz_liczniki w repozytorium Mojej Paszy.
-- ==========================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.oferty_kultur_liczniki (
  dzien        DATE    NOT NULL,
  id_oferty    TEXT    NOT NULL CHECK (id_oferty ~ '^o[0-9a-z]{14}$'),
  aplikacja    TEXT    NOT NULL DEFAULT '' CHECK (char_length(aplikacja) <= 60),
  wlasne       BOOLEAN NOT NULL DEFAULT false,
  sklep_id     TEXT,
  wyswietlenia INTEGER NOT NULL DEFAULT 0,
  klikniecia   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (dzien, id_oferty, aplikacja, wlasne)
);

COMMENT ON TABLE public.oferty_kultur_liczniki IS
  'Dzienne sumy pokazan ofert kultur w odpowiedziach lacznika dane.mojaserowarnia.pl i klikniec przez /idz/. Bez danych osoby.';

ALTER TABLE public.oferty_kultur_liczniki ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.oferty_kultur_liczniki FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.zlicz_oferty_kultur(
  _ids       TEXT[],
  _sklepy    TEXT[],
  _aplikacja TEXT,
  _rodzaj    TEXT,
  _wlasne    BOOLEAN DEFAULT false
)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  INSERT INTO public.oferty_kultur_liczniki AS l
    (dzien, id_oferty, aplikacja, wlasne, sklep_id, wyswietlenia, klikniecia)
  SELECT (now() AT TIME ZONE 'UTC')::date, t.id, left(coalesce(_aplikacja, ''), 60), coalesce(_wlasne, false),
         left(t.sklep, 100),
         CASE WHEN _rodzaj = 'wyswietlenie' THEN 1 ELSE 0 END,
         CASE WHEN _rodzaj = 'klikniecie' THEN 1 ELSE 0 END
  FROM (SELECT DISTINCT ON (id) id, sklep FROM unnest(_ids, _sklepy) AS u(id, sklep)) AS t
  WHERE _rodzaj IN ('wyswietlenie', 'klikniecie')
  ON CONFLICT (dzien, id_oferty, aplikacja, wlasne)
  DO UPDATE SET wyswietlenia = l.wyswietlenia + EXCLUDED.wyswietlenia,
                klikniecia   = l.klikniecia + EXCLUDED.klikniecia,
                sklep_id     = coalesce(EXCLUDED.sklep_id, l.sklep_id);
$$;

CREATE OR REPLACE FUNCTION public.liczniki_ofert_kultur(_od DATE, _do DATE)
RETURNS TABLE (
  dzien        DATE,
  aplikacja    TEXT,
  wlasne       BOOLEAN,
  sklep_id     TEXT,
  wyswietlenia BIGINT,
  klikniecia   BIGINT
)
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT l.dzien, l.aplikacja, l.wlasne, l.sklep_id, sum(l.wyswietlenia), sum(l.klikniecia)
  FROM public.oferty_kultur_liczniki l
  WHERE l.dzien BETWEEN _od AND _do
  GROUP BY 1, 2, 3, 4
$$;

COMMENT ON FUNCTION public.liczniki_ofert_kultur(DATE, DATE) IS
  'Sumy pokazan i klikniec ofert kultur po dniach UTC, aplikacjach i sklepach, dla danerolne.com/admin/liczniki.';

REVOKE ALL ON FUNCTION public.zlicz_oferty_kultur(TEXT[], TEXT[], TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.liczniki_ofert_kultur(DATE, DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.zlicz_oferty_kultur(TEXT[], TEXT[], TEXT, TEXT, BOOLEAN) TO service_role;
GRANT EXECUTE ON FUNCTION public.liczniki_ofert_kultur(DATE, DATE) TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';

SELECT 'tabela' AS co, count(*)::text AS wynik FROM information_schema.tables
WHERE table_schema = 'public' AND table_name = 'oferty_kultur_liczniki'
UNION ALL
SELECT 'funkcje', count(*)::text FROM pg_proc WHERE proname IN ('zlicz_oferty_kultur', 'liczniki_ofert_kultur')
UNION ALL
SELECT 'anon ma dostep', has_function_privilege('anon', 'public.liczniki_ofert_kultur(date,date)', 'EXECUTE')::text
UNION ALL
SELECT 'service_role ma dostep', has_function_privilege('service_role', 'public.liczniki_ofert_kultur(date,date)', 'EXECUTE')::text;
