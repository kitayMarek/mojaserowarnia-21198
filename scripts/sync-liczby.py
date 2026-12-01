#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Liczby o bazie kultur w tekstach pisanych ręcznie, wyliczane z migawki.

DLACZEGO TO ISTNIEJE:
Liczba kultur była wpisana ręcznie w kilkunastu miejscach i rozjechała się na
CZTERY różne wartości: 145+, 147, 180+ i 188. Google AI Overview zacytował nas
2026-08-21 jako "ponad 180 rodzajów kultur", czyli wziął wersję ZANIŻONĄ.
Model nie liczy wierszy w tabeli, tylko czyta liczbę, którą sami podajemy.

1.12.2026 to samo drugi raz: po dodaniu Nomart i Jelux (10.11) baza miała 215
kultur z 8 sklepów, a llms.txt, opis /baza-kultur i kilka mirrorów dalej mówiły
„193 kultury z 6 sklepów”. Pierwsza wersja liczyła tylko kultury, w czterech
plikach, i nikt jej nie uruchomił. Od 1.12.2026 (zasada huba nr 8: „liczby
w tekstach bierzemy z danych”) skrypt liczy wszystko, co stoi w tekstach,
i uruchamia go `npm run deploy` (scripts/wdroz.mjs) przed budową.

CO LICZY (z src/data/culturesDataComplete.ts, tak jak src/data/liczbyBazyKultur.ts
dla stron React):
  liczbę pozycji, liczbę i listę sklepów (od największej oferty), ile ma cenę,
  zakres cen, ile zniknęło z oferty, podział według typu, a z scripts/gen-zamienniki.py
  ile pozycji ma skład wspólny z inną (i jaki to procent) oraz liczbę grup składowych.

JAK PISAĆ ZDANIA, ŻEBY SKRYPT JE OBSŁUŻYŁ:
  Liczba ma stać przed rzeczownikiem w dopełniaczu: „baza 215 kultur”, „zestawienie
  215 pozycji”, „spośród 215 kultur”, „z 8 sklepów”, „z ośmiu polskich sklepów”.
  Ta forma jest poprawna dla każdej liczby. Mianownik („215 kultur są…”, „222 kultury”)
  zależy od końcówki liczby; skrypt odmienia w nim tylko sam rzeczownik, przymiotniki
  za nim zostają, dlatego takich zdań lepiej nie pisać. Wyjątek: tytuł w metaStron.ts.

CZEGO NIE RUSZA:
  Linii z datą albo ze słowem przeglądu („Sprawdziliśmy”, „przegląd”, „audyt”):
  opisują stan z dnia przeglądu (np. „188 kultur z pięciu sklepów” z 22.08.2026).
  Takie linie z liczbą wypisuje osobno, żeby człowiek zdecydował.

UŻYCIE:
  python scripts/sync-liczby.py           # podgląd, nic nie zapisuje
  python scripts/sync-liczby.py --apply   # zapisuje zmiany

Skrypt jest idempotentny: drugie uruchomienie nic nie zmienia.
"""
import importlib.util
import io
import os
import re
import sys
from collections import Counter
from datetime import date

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ZRODLO = os.path.join(ROOT, "src", "data", "culturesDataComplete.ts")

# Pliki z liczbami pisanymi ręcznie. Strony React biorą liczby z liczbyBazyKultur.ts,
# a treść kultury/baza.html i zamienniki-kultur.html piszą generatory.
PLIKI = [
    "index.html",
    "src/data/metaStron.ts",
    "src/pages/BazaKultur.tsx",
    "public/llms.txt",
    "public/humans.txt",
    "public/index-mirror.html",
    "public/404.html",
    "public/kultury/baza.html",
    "public/porownywarka-kultur.html",
    "public/boty-ai.html",
    "public/asystenci-ai.html",
    "public/kto-produkuje-kultury.html",
    "public/przepisy/ser-z-jogurtu.html",
    "public/przepisy/zsiadle-mleko.html",
]

# W tych plikach liczby opisują głównie stan z dnia przeglądu albo cudze wypowiedzi
# („wychodzi 204 pozycje” w boty-ai). Poprawiamy tylko linie z odnośnikiem do bazy kultur.
TYLKO_LINIE_Z = {
    "public/kto-produkuje-kultury.html": "/baza-kultur\"",
    "public/boty-ai.html": "/baza-kultur\"",
}

# Pliki z linią „Ostatnia aktualizacja: RRRR-MM-DD”: przy zmianie treści dostają dzisiejszą datę.
Z_DATA_AKTUALIZACJI = {"public/llms.txt", "public/humans.txt"}

MIESIACE = "stycznia|lutego|marca|kwietnia|maja|czerwca|lipca|sierpnia|września|października|listopada|grudnia"
DATOWANA = re.compile(
    r"\b\d{1,2}\.\d{1,2}\.20\d\d\b|\b20\d\d-\d\d-\d\d\b|\b\d{1,2} (?:%s)\b|Sprawdziliśmy|przegląd|audyt|metodyczn" % MIESIACE,
    re.I,
)

LICZEBNIK = {2: "dwóch", 3: "trzech", 4: "czterech", 5: "pięciu", 6: "sześciu", 7: "siedmiu",
             8: "ośmiu", 9: "dziewięciu", 10: "dziesięciu"}
SLOWA = "|".join(LICZEBNIK.values())

# Nazwy sklepów, także dawnych, żeby rozpoznać listę w tekście.
ZNANE_SKLEPY = ["Lactic.pl", "Wańczykówka", "Serowar.pl", "Artiser.pl", "GAP Poland", "Browin", "Nomart.pl", "Jelux"]

ETYKIETY_TYPOW = {"kefir": "kefirowe", "wege": "wegańskie"}


def odm(n, jeden, kilka, wiele):
    """1 kultura, 193 kultury, 215 kultur."""
    if n == 1:
        return jeden
    j, d = n % 10, n % 100
    return kilka if 2 <= j <= 4 and not 12 <= d <= 14 else wiele


def zl(x):
    """6.0 -> „6”, 16.5 -> „16,5”, jak toLocaleString("pl-PL") w liczbyBazyKultur.ts."""
    return ("%.2f" % x).rstrip("0").rstrip(".").replace(".", ",")


def statystyki():
    if not os.path.exists(ZRODLO):
        sys.exit("Brak źródła: %s (najpierw gen-cultures-ts.py)" % ZRODLO)
    h = io.open(ZRODLO, encoding="utf-8").read()
    n = len(re.findall(r"^\s*name:\s*\"", h, re.M))
    sklepy = Counter(re.findall(r"^\s*shop:\s*\"([^\"]+)\"", h, re.M))
    # Od największej oferty; przy remisie kolejność pierwszego wystąpienia, jak w liczbyBazyKultur.ts.
    kolejnosc = sorted(sklepy, key=lambda s: -sklepy[s])
    ceny = [float(x) for x in re.findall(r"price_numeric:\s*([\d.]+)", h)]
    ceny = [x for x in ceny if x > 0]
    typy = Counter(re.findall(r"^\s*type:\s*\"([^\"]+)\"", h, re.M))

    spec = importlib.util.spec_from_file_location("gen_zamienniki", os.path.join(ROOT, "scripts", "gen-zamienniki.py"))
    zam = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(zam)
    rekordy = zam.wczytaj()
    grupy = zam.grupuj(rekordy)
    w_grupach = sum(len(g["kultury"]) for g in grupy)

    return {
        "n": n, "s": len(sklepy), "sklepy": kolejnosc, "z_cena": len(ceny),
        "min": min(ceny), "max": max(ceny), "bez_ceny": n - len(ceny), "typy": typy,
        "wspolne": w_grupach, "proc": round(100.0 * w_grupach / len(rekordy)), "grupy": len(grupy),
    }


def reguly(st, mianownik):
    """Lista (wyrażenie, funkcja zamiany). Kolejność ma znaczenie: najpierw zdania złożone."""
    n, w = st["n"], st["wspolne"]
    nazwa = "(?:%s)" % "|".join(re.escape(x) for x in sorted(set(ZNANE_SKLEPY) | set(st["sklepy"]), key=len, reverse=True))

    def opis_typow(_m):
        czesci = ["%s %d" % (ETYKIETY_TYPOW.get(t, t), c) for t, c in st["typy"].most_common() if t != "zestaw"]
        if st["typy"].get("zestaw"):
            z = st["typy"]["zestaw"]
            czesci.append("%d %s" % (z, odm(z, "zestaw", "zestawy", "zestawów")))
        return _m.group(1) + ", ".join(czesci[:-1]) + " i " + czesci[-1] + _m.group(3)

    def lista(m):
        tekst = m.group(0)
        if len(re.findall(nazwa, tekst)) < 4:
            return tekst  # dwie, trzy nazwy to zwykle grupa zamienników, nie cała baza
        if " i " in tekst:
            return ", ".join(st["sklepy"][:-1]) + " i " + st["sklepy"][-1]
        return ", ".join(st["sklepy"])

    def znikniete(m):
        b = st["bez_ceny"]
        slowa = {1: ("jedna", "zniknęła"), 2: ("dwie", "zniknęły"), 3: ("trzy", "zniknęły"), 4: ("cztery", "zniknęły")}
        if b == 0:
            return m.group(0)
        slowo, czas = slowa.get(b, (str(b), "zniknęło"))
        return "%s %s%s" % (slowo, czas, m.group(3))

    def razem(m):
        rzecz = m.group(4)
        if rzecz in ("kultura", "kultury") or (mianownik and rzecz == "kultur"):
            rzecz = odm(n, "kultura", "kultury", "kultur")
        elif rzecz in ("pozycja", "pozycje"):
            rzecz = odm(n, "pozycja", "pozycje", "pozycji")
        return "%d%s%s" % (n, m.group(3), rzecz)

    return [
        (re.compile(r"(Podział według typu działania: )([^.]*?)(\.)"), opis_typow),
        (re.compile(r"\b(\d{2,3}) (?:z|ze) (tych )?(\d{3}) (pozycji|kultur)( w bazie)? \((\d{1,2})%\) (?:ma|mają)\b"),
         lambda m: "%d z %s%d %s%s (%d%%) %s" % (w, m.group(2) or "", n, m.group(4), m.group(5) or "", st["proc"],
                                                   odm(w, "ma", "mają", "ma"))),
        (re.compile(r"\b(\d{2,3}) (?:pozycja|pozycje|pozycji) \((\d{1,2})%\) (?:ma|mają)\b"),
         lambda m: "%d %s (%d%%) %s" % (w, odm(w, "pozycja", "pozycje", "pozycji"), st["proc"], odm(w, "ma", "mają", "ma"))),
        (re.compile(r"\b(\d{1,2})(% kultur (?:ma|mają) skład)"), lambda m: "%d%s" % (st["proc"], m.group(2))),
        (re.compile(r"\b(\d{1,2}) (grupa składowa|grupy składowe|grup składowych|grupach składowych)\b"),
         lambda m: "%d %s" % (st["grupy"], odm(st["grupy"], "grupa składowa", "grupy składowe", "grup składowych")
                               if m.group(2) in ("grupa składowa", "grupy składowe") else m.group(2))),
        (re.compile(r"(\bma )(\d{2,3})( z )(?=\d{3} (?:pozycji|kultur))"), lambda m: "%s%d%s" % (m.group(1), st["z_cena"], m.group(3))),
        (re.compile(r"(Cenę(?: liczbową)? ma )(\d{2,3})( z nich)"), lambda m: "%s%d%s" % (m.group(1), st["z_cena"], m.group(3))),
        (re.compile(r"\b(\d{2,3})( z ceną)"), lambda m: "%d%s" % (st["z_cena"], m.group(2))),
        (re.compile(r"(zakres(?:ie)?:?\s*(?:<strong>)?)(\d+(?:,\d+)?)–(\d+(?:,\d+)?)( zł)"),
         lambda m: "%s%s–%s%s" % (m.group(1), zl(st["min"]), zl(st["max"]), m.group(4))),
        (re.compile(r"\b(jedna|dwie|trzy|cztery|pięć|sześć|siedem)( (?:zniknęła|zniknęły|zniknęło))( z oferty)"), znikniete),
        (re.compile(r"%s(?:, %s)+(?: i %s)?" % (nazwa, nazwa, nazwa)), lista),
        (re.compile(r"\b(z|w) ([1-9])( polskich)? (sklepów|sklepach)\b"),
         lambda m: "%s %d%s %s" % (m.group(1), st["s"], m.group(3) or "", m.group(4))),
        (re.compile(r"\b(z|w) (%s)( polskich)? (sklep(?:ów|ach))\b" % SLOWA),
         lambda m: "%s %s%s %s" % (m.group(1), LICZEBNIK.get(st["s"], str(st["s"])), m.group(3) or "", m.group(4))),
        (re.compile(r"(porównania )(%s)( naraz)" % SLOWA),
         lambda m: "%s%s%s" % (m.group(1), LICZEBNIK.get(st["s"], str(st["s"])), m.group(3))),
        (re.compile(r"(?<![\d,.])\b([1-9]\d\d)(\s*\+)?(\s+)(kultura|kultury|kultur|pozycja|pozycje|pozycji)\b(?!\s*\(\d{1,2}%\))"), razem),
        # „lista wszystkich 193 (statyczna…)”: liczba bez rzeczownika, więc „kultur” musi stać przed nią.
        (re.compile(r"(?<=wszystkich )([1-9]\d\d)\b(?!\s*(?:kultur|pozycj))"),
         lambda m: str(n) if re.search(r"kultur", m.string[max(0, m.start() - 40):m.start()], re.I) else m.group(0)),
    ]


def popraw_linie(linia, st, mianownik):
    for rx, zamiana in reguly(st, mianownik):
        linia = rx.sub(zamiana, linia)
    return linia


def main():
    zapis = "--apply" in sys.argv
    st = statystyki()
    print("Źródło: %s" % os.path.relpath(ZRODLO, ROOT))
    print("Pozycji %d, sklepów %d, z ceną %d (%s–%s zł), bez ceny %d, skład wspólny %d (%d%%), grup %d"
          % (st["n"], st["s"], st["z_cena"], zl(st["min"]), zl(st["max"]), st["bez_ceny"], st["wspolne"], st["proc"], st["grupy"]))
    print("Sklepy: %s\n" % ", ".join(st["sklepy"]))

    zmienione, pominiete = [], []
    for wzgl in PLIKI:
        sciezka = os.path.join(ROOT, wzgl)
        if not os.path.exists(sciezka):
            print("  brak pliku: %s" % wzgl)
            continue
        tekst = io.open(sciezka, encoding="utf-8", newline="").read()
        linie = tekst.split("\n")
        nowe, zmiany = [], 0
        filtr = TYLKO_LINIE_Z.get(wzgl)
        for nr, linia in enumerate(linie, 1):
            if filtr and filtr not in linia:
                nowe.append(linia)
                continue
            mianownik = wzgl.endswith("metaStron.ts") and "title:" in linia
            poprawiona = popraw_linie(linia, st, mianownik)
            if poprawiona != linia and DATOWANA.search(linia):
                pominiete.append("%s:%d" % (wzgl, nr))
                poprawiona = linia
            if poprawiona != linia:
                zmiany += 1
            nowe.append(poprawiona)
        wynik = "\n".join(nowe)
        if wynik != tekst and wzgl in Z_DATA_AKTUALIZACJI:
            wynik = re.sub(r"(Ostatnia aktualizacja:\s*)\d{4}-\d{2}-\d{2}", r"\g<1>" + date.today().isoformat(), wynik)
        if wynik != tekst:
            zmienione.append(wzgl)
            print("  %-36s %d %s" % (wzgl, zmiany, odm(zmiany, "linia", "linie", "linii")))
            if zapis:
                io.open(sciezka, "w", encoding="utf-8", newline="").write(wynik)

    if pominiete:
        print("\nPominięte, bo linia ma datę albo słowo przeglądu (opisuje stan z tamtego dnia; sprawdź, czy tak ma zostać):")
        for p in pominiete:
            print("  " + p)
    print()
    if not zmienione:
        print("Liczby w tekstach zgadzają się z bazą.")
    elif zapis:
        print("ZAPISANO zmiany w %d plikach. Zatwierdź je razem z wdrożeniem." % len(zmienione))
    else:
        print("[podgląd] do zmiany: %d plików. Powtórz z --apply." % len(zmienione))
    return 0


if __name__ == "__main__":
    sys.exit(main())
