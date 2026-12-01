-- ============================================================
-- cultures i price_history: SR 62 LYO w GAP Poland to teraz SR 82 LYO, 2026-12-01
-- SERWIS: mojaserowarnia.pl, baza Supabase projektu Serowarni (hsgxmbhunclhgzumafrk),
--   NIE baza huba Dane Rolne.
-- GDZIE: Supabase -> projekt Serowarni -> SQL Editor -> wkleic calosc -> Run.
-- CO ZMIENIA: jeden wiersz w cultures (ten sam produkt sklepu, numer 22902182:
--   sklep zmienil nazwe na SR 82 LYO, temperature na 32-42°C, opakowanie na 2 500 l
--   mleka i cene na 85,90 zl) oraz jeden wiersz historii cen. Nic nie kasuje.
--   Zgoda Marka 1.12.2026: „Możesz zmienić bo chyba go usunęli ale opis pomieszali”
--   (na stronie SR 82 LYO zostalo zdanie „SR 62 LYO składa się…”).
-- POWTORZENIE: bezpieczne. UPDATE szuka po id i starej albo nowej nazwie, historia
--   ma warunek NOT EXISTS (jeden wiersz na kulture i dzien).
-- PO WGRANIU: zrzut, python scripts/gen-cultures-ts.py <zrzut>, generatory mirrorow,
--   npm run deploy i npm run deploy:magazyn. Stary adres /kultury/sr-62-lyo
--   przekierowuje public/_redirects.
-- ============================================================

BEGIN;

UPDATE public.cultures SET name = 'SR 82 LYO',
       temperature = '32-42°C',
       pack_liters = 2500,
       product_url = 'https://sklep.gappoland.com/pl/p/SR-82-LYO-/22902182',
       price_numeric = 85.90,
       price_label = '85,90 zł',
       price_previous = NULL,
       last_checked = DATE '2026-12-01',
       updated_at = now()
 WHERE id = 'abda61e3-79d2-41dc-a5f0-e1bfd8f7d952'
   AND shop = 'GAP Poland'
   AND name IN ('SR 62 LYO', 'SR 82 LYO');

INSERT INTO public.price_history (culture_id, price_label, price_numeric, source, recorded_at)
SELECT c.id, '85,90 zł', 85.90, 'sprawdzenie', DATE '2026-12-01'::timestamptz
  FROM public.cultures c
 WHERE c.id = 'abda61e3-79d2-41dc-a5f0-e1bfd8f7d952'
   AND NOT EXISTS (SELECT 1 FROM public.price_history h
                    WHERE h.culture_id = c.id AND h.recorded_at::date = DATE '2026-12-01');

COMMIT;

-- Kontrola po wykonaniu:
--   select name, temperature, pack_liters, price_label, last_checked
--     from public.cultures where id = 'abda61e3-79d2-41dc-a5f0-e1bfd8f7d952';
