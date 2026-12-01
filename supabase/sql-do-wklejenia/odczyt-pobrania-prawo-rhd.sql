-- ============================================================
-- TYLKO ODCZYT: pobrania /dane/prawo-rhd.json przez boty i czaty od 19.10.2026
-- SERWIS: mojaserowarnia.pl, baza Supabase projektu Serowarni (hsgxmbhunclhgzumafrk).
-- GDZIE: Supabase -> projekt Serowarni -> SQL Editor -> wkleic -> Run.
-- CO ZMIENIA: nic (SELECT). Mozna uruchamiac dowolnie czesto.
-- PO CO: ocena kroku 0 (prog 10 pobran przez zweryfikowanych ChatGPT-User,
--   Claude-User albo Perplexity-User, bez wlasnych testow test-marek).
-- ============================================================
select bot,
       zweryfikowany,
       count(*)                as pobran,
       min(odwiedzono)::date   as pierwsze,
       max(odwiedzono)::date   as ostatnie
  from public.bot_visits
 where sciezka like '/dane/prawo-rhd.json%'
   and odwiedzono >= '2026-10-19'
   and coalesce(ua, '') not ilike '%test-marek%'
 group by 1, 2
 order by 3 desc;
