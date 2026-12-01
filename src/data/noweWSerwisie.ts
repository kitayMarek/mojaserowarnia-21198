/**
 * „Nowe w serwisie” na stronie głównej (od 24.10.2026, przebudowa według makiety A).
 *
 * DOPISUJ NA GÓRZE przy każdej nowej stronie albo dużej zmianie. Strona główna
 * pokazuje 4 najnowsze. Do 24.10 była tu lista z lipca w FeaturedSection, której
 * nikt nie zmieniał, a stare daty mówiły, że serwis stoi.
 */
export interface NowoscWSerwisie {
  /** RRRR-MM-DD */
  data: string;
  tytul: string;
  href: string;
}

export const NOWE_W_SERWISIE: NowoscWSerwisie[] = [
  { data: "2026-11-10", tytul: "Masło domowe ze słodkiej i kwaśnej śmietany", href: "/przepisy/maslo" },
  { data: "2026-11-10", tytul: "Kultury z dwóch kolejnych sklepów: Nomart.pl i Jelux", href: "/baza-kultur" },
  { data: "2026-11-09", tytul: "Etykieta sera do sprzedaży w RHD: wymagania i edytor do druku", href: "/etykieta-rhd" },
  { data: "2026-11-09", tytul: "Nazwy chronione ChNP, ChOG i GTS: co wolno serowarowi", href: "/prawo/nazwy-chronione" },
  { data: "2026-10-27", tytul: "Kultury Browin w bazie kultur", href: "/baza-kultur" },
  { data: "2026-10-24", tytul: "Podłącz serwis do swojego czatu: gotowe teksty dla ChatGPT i Claude", href: "/asystenci-ai" },
  { data: "2026-10-20", tytul: "Dotacja dla rolniczego handlu detalicznego", href: "/prawo/rhd/dotacja" },
  { data: "2026-10-19", tytul: "Emmental: ser i jak go zrobić w domu", href: "/sery/emmental" },
];

/** „24.10.2026” z „2026-10-24”. */
export const dataPL = (iso: string) => iso.split("-").reverse().join(".");
