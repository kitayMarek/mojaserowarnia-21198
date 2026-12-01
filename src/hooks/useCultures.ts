/**
 * useCultures — hook zastępujący import z culturesDataComplete.ts
 *
 * PRZED (stary kod):
 *   import { culturesData } from "@/data/culturesDataComplete";
 *
 * PO (nowy kod):
 *   import { useCultures } from "@/hooks/useCultures";
 *   const { cultures, loading, error } = useCultures();
 */

import { useEffect, useState, useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";

// Typ zgodny ze starym interfejsem Culture z culturesDataComplete.ts
// + dodatkowe pola z bazy danych
export interface Culture {
  id: string;
  name: string;
  composition: string;
  application: string;
  temperature: string;
  type: string;
  shop: string;
  shopUrl: string;
  /** Identyfikator sklepu w hubie danerolne.com (domena), klucz do sklepy_z_huba. */
  sklepId?: string;
  productUrl?: string;
  price: string;           // price_label z bazy — kompatybilność wsteczna
  price_numeric?: number;
  /** Poprzednia cena brutto — pokazujemy „teraz X (było Y)". NULL = bez zmiany. */
  pricePrevious?: number;
  /** Na ile litrów mleka starcza opakowanie (wariant domowy = najmniejszy). */
  packLiters?: number;
  /** Dawkowanie podane przez sklep, np. „2 g / 100 L". Podaje je 1 sklep z 5. */
  doseLabel?: string;
  /** Producent deklarowany w danych strukturalnych strony produktu (185 z 188). */
  manufacturer?: string;
  /** Proporcja szczepów, np. „80:20". Rzadka, ale rozstrzyga o zamienności. */
  strainRatio?: string;
  image_url?: string;      // miniatura produktu ze sklepu (hotlink)
  lastChanged?: string;
  lastChecked?: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

// ─── Sklepy z huba ───────────────────────────────────────────────────────────

export interface SklepZHuba {
  nazwa: string;
  strona: string;
  /** Opis dostawy z katalogu Dane Rolne (lista zakupów na stronie przepisu). */
  dostawa: unknown;
}

// Hub danerolne.com jest jedynym źródłem nazwy i adresu sklepu (plan „Sklepy
// i oferty”, krok 6). Kopia w sklepy_z_huba odświeża się co godzinę. Kolumny
// cultures.shop i shop_url zostają jako zapas, dopóki używają ich skrypty cen,
// i na wypadek, gdyby kopia nie odpowiedziała: wtedy strona pokazuje je jak dawniej.
//
// TYLKO SKLEPY, O KTÓRE PYTAMY (1.12.2026). Kopia ma cały katalog huba (388 wpisów),
// a kultury sprzedaje 8 sklepów. Do 1.12 każda strona z kulturami pobierała całość
// (13 kB po kompresji, 67 kB danych) i osobno jeszcze raz z dostawą. Spis odczytów
// bazy dla huba: transfer Supabase w planie darmowym jest wspólny z Moją Paszą
// i licznikami całej rodziny. null w mapie = sklepu nie ma w kopii, nie pytamy drugi raz.
const sklepyZHuba = new Map<string, SklepZHuba | null>();
// Kolejka: dwa komponenty pytające naraz nie pobiorą tego samego sklepu dwa razy.
let kolejkaSklepow: Promise<unknown> = Promise.resolve();

export function pobierzSklepyZHuba(
  ids: Iterable<string | null | undefined>,
): Promise<Map<string, SklepZHuba | null>> {
  const potrzebne = [...new Set([...ids].filter((id): id is string => Boolean(id)))];
  const wczytanie = kolejkaSklepow.then(async () => {
    const brak = potrzebne.filter((id) => !sklepyZHuba.has(id));
    if (brak.length === 0) return;
    try {
      const { data, error } = await supabase
        .from("sklepy_z_huba")
        .select("sklep_id, nazwa, strona, dostawa")
        .in("sklep_id", brak);
      if (error) throw error;
      for (const id of brak) sklepyZHuba.set(id, null);
      for (const s of data ?? []) sklepyZHuba.set(s.sklep_id, { nazwa: s.nazwa, strona: s.strona, dostawa: s.dostawa });
    } catch (err: unknown) {
      // Bez zapisu do mapy: następne pytanie spróbuje jeszcze raz.
      console.error("[sklepy_z_huba]", err);
    }
  });
  kolejkaSklepow = wczytanie;
  return wczytanie.then(() => sklepyZHuba);
}

// Mapowanie z formatu bazy danych na format zgodny z poprzednim interfejsem
function mapDbRow(row: Record<string, unknown>, sklepy: Map<string, SklepZHuba | null>): Culture {
  const sklep = sklepy.get(row.sklep_id as string);
  return {
    id:           row.id as string,
    name:         row.name as string,
    composition:  row.composition as string ?? "",
    application:  row.application as string ?? "",
    temperature:  row.temperature as string ?? "",
    type:         row.type as string ?? "",
    shop:         sklep?.nazwa ?? row.shop as string ?? "",
    shopUrl:      sklep?.strona ?? row.shop_url as string ?? "",
    sklepId:      row.sklep_id as string ?? undefined,
    productUrl:   row.product_url as string ?? undefined,
    price:        row.price_label as string ?? "",      // kompatybilność wsteczna
    price_numeric: row.price_numeric as number ?? undefined,
    pricePrevious: row.price_previous as number ?? undefined,
    packLiters:   row.pack_liters as number ?? undefined,
    doseLabel:    row.dose_label as string ?? undefined,
    manufacturer: row.manufacturer as string ?? undefined,
    strainRatio:  row.strain_ratio as string ?? undefined,
    image_url:    row.image_url as string ?? undefined,
    lastChanged:  row.last_changed as string ?? undefined,
    lastChecked:  row.last_checked as string ?? undefined,
    is_active:    row.is_active as boolean ?? true,
    created_at:   row.created_at as string,
    updated_at:   row.updated_at as string,
  };
}

// ─── Katalog kultur: jedno pobranie na wizytę ────────────────────────────────

// Karta kultury potrzebuje całego katalogu (zamienniki liczy grupa składu), więc
// pobieramy go raz i trzymamy w pamięci karty przeglądarki. Do 1.12.2026 każda
// strona z kulturami i każde przejście między kartami w aplikacji pobierało go
// od nowa (29 kB po kompresji). Ceny zmieniają się raz na kilka tygodni, więc pół
// godziny pamięci niczego nie psuje, a dłużej otwarta karta pobierze go świeży.
const PAMIEC_KATALOGU_MS = 30 * 60 * 1000;
const katalogi = new Map<boolean, { kiedy: number; obietnica: Promise<Culture[]>; dane?: Culture[] }>();

async function wczytajKatalog(onlyActive: boolean): Promise<Culture[]> {
  let query = supabase.from("cultures").select("*").order("name", { ascending: true });
  if (onlyActive) query = query.eq("is_active", true);
  const { data, error } = await query;
  if (error) throw error;
  const wiersze = data ?? [];
  const sklepy = await pobierzSklepyZHuba(wiersze.map((w) => w.sklep_id));
  return wiersze.map((row) => mapDbRow(row, sklepy));
}

function swiezyWpis(onlyActive: boolean) {
  const wpis = katalogi.get(onlyActive);
  return wpis && Date.now() - wpis.kiedy < PAMIEC_KATALOGU_MS ? wpis : null;
}

function pobierzKatalog(onlyActive: boolean): Promise<Culture[]> {
  const wpis = swiezyWpis(onlyActive);
  if (wpis) return wpis.obietnica;
  const nowy: { kiedy: number; obietnica: Promise<Culture[]>; dane?: Culture[] } = {
    kiedy: Date.now(),
    obietnica: wczytajKatalog(onlyActive),
  };
  katalogi.set(onlyActive, nowy);
  nowy.obietnica.then(
    (dane) => { nowy.dane = dane; },
    // Błąd nie zostaje w pamięci: następne wejście spróbuje jeszcze raz.
    () => { if (katalogi.get(onlyActive) === nowy) katalogi.delete(onlyActive); },
  );
  return nowy.obietnica;
}

// ─── Główny hook ─────────────────────────────────────────────────────────────

interface UseCulturesOptions {
  type?: string;        // filtr po typie (np. "mezofilne")
  shop?: string;        // filtr po sklepie
  search?: string;      // wyszukiwanie tekstowe
  onlyActive?: boolean; // domyślnie true
}

interface UseCulturesReturn {
  cultures: Culture[];
  loading: boolean;
  error: string | null;
  refresh: () => void;
  // Unikalne wartości do budowania filtrów
  uniqueTypes: string[];
  uniqueShops: string[];
}

export function useCultures(options: UseCulturesOptions = {}): UseCulturesReturn {
  const { type, shop, search, onlyActive = true } = options;

  // Katalog już wczytany w tej karcie przeglądarki: od razu, bez „Wczytuję…”.
  const [allCultures, setAllCultures] = useState<Culture[]>(() => swiezyWpis(onlyActive)?.dane ?? []);
  const [loading, setLoading] = useState(() => !swiezyWpis(onlyActive)?.dane);
  const [error, setError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function fetchCultures() {
      if (!swiezyWpis(onlyActive)?.dane) setLoading(true);
      setError(null);

      try {
        const dane = await pobierzKatalog(onlyActive);
        if (!cancelled) {
          setAllCultures(dane);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : "Błąd pobierania kultur";
          setError(msg);
          console.error("[useCultures]", err);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    fetchCultures();
    return () => { cancelled = true; };
  }, [onlyActive, refreshTick]);

  // Filtrowanie po stronie klienta (szybkie dla 180-500 rekordów)
  const cultures = useMemo(() => {
    let result = allCultures;

    if (type && type !== "all") {
      result = result.filter(c => c.type === type);
    }

    if (shop && shop !== "all") {
      result = result.filter(c => c.shop === shop);
    }

    if (search && search.trim()) {
      const q = search.toLowerCase().trim();
      result = result.filter(c =>
        c.name.toLowerCase().includes(q) ||
        c.composition.toLowerCase().includes(q) ||
        c.application.toLowerCase().includes(q) ||
        c.shop.toLowerCase().includes(q)
      );
    }

    return result;
  }, [allCultures, type, shop, search]);

  const uniqueTypes = useMemo(
    () => [...new Set(allCultures.map(c => c.type).filter(Boolean))].sort(),
    [allCultures]
  );

  const uniqueShops = useMemo(
    () => [...new Set(allCultures.map(c => c.shop).filter(Boolean))].sort(),
    [allCultures]
  );

  return {
    cultures,
    loading,
    error,
    refresh: () => {
      katalogi.delete(onlyActive);
      setRefreshTick(t => t + 1);
    },
    uniqueTypes,
    uniqueShops,
  };
}

// ─── Hook dla szczegółów pojedynczej kultury ──────────────────────────────────

interface UseCultureDetailReturn {
  culture: Culture | null;
  priceHistory: PriceHistoryEntry[];
  loading: boolean;
  error: string | null;
}

export interface PriceHistoryEntry {
  id: string;
  price_label: string;
  price_numeric: number | null;
  recorded_at: string;
  source: string;
}

export function useCultureDetail(id: string | null): UseCultureDetailReturn {
  const [culture, setCulture] = useState<Culture | null>(null);
  const [priceHistory, setPriceHistory] = useState<PriceHistoryEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;

    let cancelled = false;
    setLoading(true);
    setError(null);

    async function fetchDetail() {
      try {
        const [cultureRes, historyRes] = await Promise.all([
          supabase.from("cultures").select("*").eq("id", id).single(),
          supabase
            .from("price_history")
            .select("*")
            .eq("culture_id", id)
            .order("recorded_at", { ascending: false })
            .limit(20),
        ]);

        if (cultureRes.error) throw cultureRes.error;
        const sklepy = await pobierzSklepyZHuba([cultureRes.data?.sklep_id]);

        if (!cancelled) {
          setCulture(mapDbRow(cultureRes.data as Record<string, unknown>, sklepy));
          setPriceHistory((historyRes.data ?? []) as PriceHistoryEntry[]);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : "Błąd pobierania kultury";
          setError(msg);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    fetchDetail();
    return () => { cancelled = true; };
  }, [id]);

  return { culture, priceHistory, loading, error };
}
