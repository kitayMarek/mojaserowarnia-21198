import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import Navigation from "@/components/Navigation";
import Footer from "@/components/Footer";
import PageBreadcrumbs from "@/components/PageBreadcrumbs";
import TLDRSection from "@/components/TLDRSection";
import SeeAlso from "@/components/SeeAlso";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Info, Scale } from "lucide-react";
import PageHeader from "@/components/PageHeader";

const NotaPrawna = () => {
  useEffect(() => {
    document.title = "Nota Prawna - Moja Serowarnia";

    const metaDescription = document.querySelector('meta[name="description"]');
    if (metaDescription) {
      metaDescription.setAttribute('content', 'Warunki korzystania z serwisu Moja Serowarnia. Informacje o odpowiedzialności, aktualności danych i weryfikacji informacji o kulturach bakteryjnych.');
    }
  }, []);

  // Linki do sekcji (#cookies, #serwer-mcp z /warunki-mcp i ze zgłoszeń łącznika).
  // Router sam nie przewija do kotwicy przy wejściu z zewnątrz; drugi skok po
  // chwili, bo treść nad sekcją jeszcze się układa (jak w AsystenciAi).
  const location = useLocation();
  useEffect(() => {
    const cel = location.hash.slice(1);
    if (!cel) return;
    const skocz = () => document.getElementById(cel)?.scrollIntoView({ block: "start" });
    const t1 = setTimeout(skocz, 50);
    const t2 = setTimeout(skocz, 700);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [location.hash]);

  // Zgodę trzeba móc wycofać tak samo łatwo, jak się ją daje. Usunięcie ciasteczka
  // banera sprawia, że po przeładowaniu baner pojawia się znowu.
  const zmienDecyzjeCookies = () => {
    (window as any).wylaczAnalityke?.();
    document.cookie = "moja-serowarnia-consent=; Max-Age=0; path=/";
    window.location.reload();
  };

  return (
    <div className="min-h-screen">
      <Navigation />
      <PageBreadcrumbs items={[{ label: "Nota Prawna" }]} />
      <main className="pt-20 pb-12" role="main">
        <div className="container mx-auto px-4 py-8 max-w-4xl">
          <div className="mb-8">
            <PageHeader
              icon={Scale}
              color="emerald"
              title="Nota Prawna"
              subtitle="Zastrzeżenia prawne, zakres odpowiedzialności i polityka plików cookie serwisu"
            />
          </div>

          {/* TL;DR Section */}
          <TLDRSection>
            <ul className="space-y-1">
              <li>• Informacje w serwisie mają charakter <strong>edukacyjno-informacyjny</strong></li>
              <li>• <strong>Zawsze weryfikuj</strong> dane produktów u producentów przed użyciem</li>
              <li>• Serwis <strong>nie odpowiada</strong> za skutki użycia prezentowanych informacji</li>
              <li>• Dane są chronione zgodnie z <strong>RODO</strong></li>
            </ul>
          </TLDRSection>

          <Alert className="mb-6">
            <Info className="h-4 w-4" />
            <AlertTitle>Ważne informacje o korzystaniu z serwisu</AlertTitle>
            <AlertDescription>
              Przed skorzystaniem z informacji zawartych w serwisie, zapoznaj się z poniższymi warunkami.
            </AlertDescription>
          </Alert>

          <Card className="mb-6">
            <CardHeader>
              <CardTitle>Charakter Informacji</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-muted-foreground">
              <p>
                „Moja Serowarnia” udostępnia informacje o kulturach bakteryjnych, przepisach i narzędziach w celach <strong>informacyjno-edukacyjnych</strong>. Dokładamy starań o rzetelność przedstawianych treści, jednak należy mieć na uwadze następujące ograniczenia:
              </p>
              <ul className="list-disc pl-6 space-y-2">
                <li>
                  <strong>Zmienność danych:</strong> Opisy produktów, ceny, dostępność i składy mogą ulec zmianie po stronie sprzedawców lub producentów bez zapowiedzi i poza naszą kontrolą.
                </li>
                <li>
                  <strong>Automatyczne agregowanie:</strong> Dane mogą być niekompletne lub zawierać błędy powstałe podczas automatycznego pobierania informacji z kart produktów sprzedawców.
                </li>
                <li>
                  <strong>Brak porad specjalistycznych:</strong> Materiały dostępne w serwisie nie stanowią porady technologicznej, medycznej ani żywieniowej. Decyzje produkcyjne i wybór produktów podejmujesz na własną odpowiedzialność.
                </li>
                <li>
                  <strong>Wymóg weryfikacji:</strong> Zawsze weryfikuj aktualną kartę produktu i dokumentację producenta, zwłaszcza w zakresie dawek, przechowywania, składu i potencjalnych alergenów.
                </li>
              </ul>
            </CardContent>
          </Card>

          <Card className="mb-6">
            <CardHeader>
              <CardTitle>Wyłączenie Odpowiedzialności</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-muted-foreground">
              <p>
                <strong>Serwis nie ponosi odpowiedzialności za:</strong>
              </p>
              <ul className="list-disc pl-6 space-y-2">
                <li>Skutki użycia kultur bakteryjnych, podpuszczek lub innych produktów wymienionych w serwisie</li>
                <li>Nieaktualność lub niekompletność prezentowanych danych</li>
                <li>Błędy w opisach produktów pochodzące ze źródeł zewnętrznych</li>
                <li>Straty lub szkody wynikłe z zastosowania informacji zawartych w serwisie</li>
                <li>Zmiany cen, składów lub dostępności produktów u sprzedawców</li>
              </ul>
              <p className="font-semibold text-foreground mt-4">
                Użytkownik ponosi wyłączną odpowiedzialność za dobór kultur, dawek, parametrów procesu produkcyjnego oraz zgodność swoich działań z obowiązującymi przepisami prawa.
              </p>
            </CardContent>
          </Card>

          <Card className="mb-6">
            <CardHeader>
              <CardTitle>Własność Intelektualna</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-muted-foreground">
              <p>
                Znaki towarowe, nazwy produktów i logotypy należą do odpowiednich właścicieli. Prezentujemy je wyłącznie w celu identyfikacji i porównania produktów dostępnych na rynku.
              </p>
              <p>
                Dane pochodzą z publicznie dostępnych kart produktów i katalogów sklepów specjalistycznych. Wszelkie treści są agregowane w dobrej wierze i dla wygody użytkowników.
              </p>
            </CardContent>
          </Card>

          <Card className="mb-6">
            <CardHeader>
              <CardTitle>Zgłaszanie Błędów i Nieścisłości</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-muted-foreground">
              <p>
                Jeśli zauważysz błąd, nieaktualność lub nieścisłość w prezentowanych danych, prosimy o kontakt:
              </p>
              <ul className="list-disc pl-6 space-y-2">
                <li>Poprzez formularz kontaktowy dostępny w serwisie</li>
                <li>E-mail: admin@mojaserowarnia.pl</li>
              </ul>
              <p>
                Dokładamy wszelkich starań, aby bezzwłocznie weryfikować i aktualizować zgłoszone informacje.
              </p>
            </CardContent>
          </Card>

          <Card className="mb-6 scroll-mt-24" id="cookies">
            <CardHeader>
              <CardTitle>Pliki cookie i pamięć przeglądarki</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-muted-foreground">
              <p>
                <strong>Google Analytics działa wyłącznie za Twoją zgodą.</strong> Dopóki jej nie wyrazisz,
                strona nie ładuje skryptu Google i nie zakłada ciasteczek analitycznych. Po zgodzie Google
                Analytics zapisuje ciasteczka <code>_ga</code> i <code>_ga_XR997KZQKB</code>, dzięki którym
                wiemy, które strony są czytane i jak długo. Nie używamy ich do reklam.
              </p>
              <p>
                <strong>Niezależnie od zgody serwer liczy wejścia na strony w postaci sum:</strong> dzień,
                strona, serwis, z którego ktoś przyszedł, kraj, rodzaj urządzenia i przeglądarki. Nie
                zapisuje adresu IP ani pełnego podpisu przeglądarki i nie używa ciasteczek, więc z tych sum
                nie da się odtworzyć ani osoby, ani pojedynczej wizyty. Jeśli przeglądarka wysyła sygnał
                Global Privacy Control, wejście trafia tylko do sumy dnia, bez żadnych szczegółów.
              </p>
              <p>
                Bez pytania o zgodę zapisujemy tylko to, bez czego strona nie działa albo o co sam prosisz:
              </p>
              <ul className="list-disc pl-6 space-y-2">
                <li><code>moja-serowarnia-consent</code>: Twoja decyzja w sprawie ciasteczek, przechowywana przez rok,</li>
                <li>sesja logowania, jeśli masz konto,</li>
                <li>informacja, że komunikat o charakterze treści był już wyświetlony,</li>
                <li>dane producenta w generatorze etykiety RHD i dane rolnika w fakturze VAT RR, żeby nie trzeba było wpisywać ich ponownie,</li>
                <li>szkic mieszanki z kalkulatora pasz, jeśli przed jej zapisem klikniesz logowanie. Kasujemy go, gdy tylko wczytamy go z powrotem,</li>
                <li>wybrany motyw, jasny albo ciemny.</li>
              </ul>
              <p>Decyzję możesz zmienić w każdej chwili. Po kliknięciu baner pojawi się ponownie.</p>
              <Button type="button" variant="outline" onClick={zmienDecyzjeCookies}>
                Zmień decyzję w sprawie plików cookie
              </Button>
            </CardContent>
          </Card>

          <Card className="mb-6 scroll-mt-24" id="serwer-mcp">
            <CardHeader>
              <CardTitle>Serwer MCP dla asystentów AI</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-muted-foreground">
              <p>
                Serwer <code>https://dane.mojaserowarnia.pl/mcp</code> udostępnia asystentom AI (Claude, ChatGPT,
                Perplexity i innym) przepisy i bazę kultur. Działa bez konta i klucza, tylko do odczytu. Łącznik Dane
                Rolne (<code>https://danerolne.com/mcp</code>), który polecamy na stronie Asystenci AI, korzysta z tego
                serwera i ma własne zasady: <a href="https://danerolne.com/prywatnosc" className="underline">danerolne.com/prywatnosc</a>.
              </p>
              <p>
                <strong>Przy każdym zapytaniu serwer zwiększa sumę dnia:</strong> dzień, nazwa narzędzia, rodzaj
                programu (np. Claude, ChatGPT, Perplexity), kod odpowiedzi, czy to ruch własny serwisu i znacznik
                źródła z adresu łącznika (np. strona, z której go dodano). Nie zapisuje adresu IP, podpisu programu,
                godziny ani treści pytań i odpowiedzi.
              </p>
              <p>
                Linki do sklepów w odpowiedziach serwera prowadzą przez <code>dane.mojaserowarnia.pl/idz/</code>,
                który od razu przekierowuje do sklepu. Liczymy dzienne sumy pokazań i kliknięć oferty: oferta, sklep,
                znacznik źródła i czy to ruch własny. Nie zapisujemy adresu IP, ciasteczek, podpisu programu ani
                godziny. Do adresu sklepu dopisujemy znacznik, po którym sklep widzi, że wejście pochodzi od nas.
              </p>
              <p>
                Limit zapytań liczy się na skrócie adresu IP, który istnieje tylko w liczniku limitu i nie trafia do
                żadnej bazy. Zapytania obsługuje Cloudflare, a sumy przechowujemy w bazie Supabase.
              </p>
              <p>
                Kliknięcie przycisku „Dodaj do Claude”, „Dodaj do ChatGPT” albo „Dodaj do Perplexity”, a także
                przycisku w ramce z gotowym tekstem dla czatu, zapisujemy jako jeden wiersz: rodzaj przycisku,
                strona i czas, bez adresu IP i bez danych o osobie. Jak długo to przechowujemy, piszemy niżej
                w części <a href="#prywatnosc" className="underline">Prywatność</a>.
              </p>
              <p>
                Zasady korzystania z serwera: <a href="/warunki-mcp" className="underline">warunki korzystania z
                serwera MCP</a>.
              </p>
            </CardContent>
          </Card>

          <Card className="mb-6 scroll-mt-24" id="prywatnosc">
            <CardHeader>
              <CardTitle>Prywatność: jak długo przechowujemy dane i Twoje prawa</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-muted-foreground">
              <p>
                Administrator danych: Marek Walczak, Gietrzwałd.
              </p>
              <p>
                Dane osobowe przetwarzamy zgodnie z RODO. Przechowujemy je w bazie Supabase, a stronę i serwer MCP
                obsługuje Cloudflare. W sprawach danych pisz na admin@mojaserowarnia.pl.
              </p>
              <p><strong>Jak długo przechowujemy:</strong></p>
              <ul className="list-disc pl-6 space-y-2">
                <li>
                  sumy dzienne wejść na strony i wywołań serwera MCP: bez limitu czasu, bo nie ma w nich adresu IP
                  ani niczego, co wskazuje osobę,
                </li>
                <li>
                  kliknięcia przycisków „Dodaj do Claude”, „Dodaj do ChatGPT”, „Dodaj do Perplexity” i ramki z
                  gotowym tekstem dla czatu: 24 miesiące,
                </li>
                <li>kliknięcia w linki do sklepów: 12 miesięcy, a podpis przeglądarki usuwamy z nich po 3 miesiącach,</li>
                <li>wizyty robotów wyszukiwarek i asystentów AI: 12 miesięcy,</li>
                <li>zapisy chroniące formularz kontaktowy przed nadużyciami: 24 godziny,</li>
                <li>
                  zgłoszenia produktów w kalkulatorze pasz: zdjęcie etykiety do rozpatrzenia zgłoszenia, reszta
                  zgłoszenia 12 miesięcy od rozpatrzenia,
                </li>
                <li>konto, zapisane mieszanki i inne dane, które sam wpisujesz: do usunięcia konta,</li>
                <li>ciasteczko z decyzją w sprawie plików cookie: rok.</li>
              </ul>
              <p id="zgloszenia-produktow">
                <strong>Zgłoszenia produktów w kalkulatorze pasz:</strong> zapisujemy to, co wpiszesz w formularzu
                „Zgłoś produkt albo poprawkę” (nazwę produktu, sklep albo producenta, link, cenę i opakowanie, kim
                jesteś, uwagi i adres e-mail, jeśli go podasz), zdjęcie etykiety, jeśli je dodasz, oraz to, z którego
                konta przyszło zgłoszenie. Zgłoszenie widzisz Ty na swoim koncie i administrator serwisu, nikt więcej.
                Zdjęcie przed wysłaniem zmniejszamy w Twojej przeglądarce i usuwamy z niego dane o miejscu zrobienia
                (GPS). Służy nam tylko do sprawdzenia składu: usuwamy je, gdy zgłoszenie jest rozpatrzone. Resztę
                zgłoszenia usuwamy 12 miesięcy po rozpatrzeniu. Adresu e-mail używamy tylko do odpowiedzi w sprawie
                zgłoszenia. Po usunięciu konta zgłoszenia znikają od razu, a zdjęcie najpóźniej przy najbliższym
                przeglądzie zgłoszeń.
              </p>
              <p>
                <strong>Twoje prawa:</strong> możesz zobaczyć swoje dane, poprawić je, przenieść albo usunąć. Po
                zalogowaniu w <a href="/ustawienia" className="underline">ustawieniach konta</a> pobierzesz swoje dane
                i usuniesz konto razem z nimi. W pozostałych sprawach napisz na admin@mojaserowarnia.pl. Możesz też
                złożyć skargę do Prezesa Urzędu Ochrony Danych Osobowych.
              </p>
              <p>
                <strong>Asystenci AI:</strong> serwer MCP nie wymaga konta i nie dostaje treści Twoich rozmów, tylko
                zapytania, które asystent do niego wyśle. Rozmowy przechowuje dostawca Twojego asystenta (np. OpenAI,
                Anthropic, Perplexity) według swoich zasad.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Akceptacja Warunków</CardTitle>
            </CardHeader>
            <CardContent className="text-muted-foreground">
              <p>
                <strong>Korzystając z serwisu „Moja Serowarnia”, akceptujesz powyższe warunki i zobowiązujesz się do weryfikacji wszystkich informacji przed ich praktycznym zastosowaniem.</strong>
              </p>
            </CardContent>
          </Card>

          <div className="mt-8 text-center text-sm text-muted-foreground">
            <p>Ostatnia aktualizacja: 11 grudnia 2026</p>
          </div>

          {/* See Also Section */}
          <SeeAlso links={[
            { href: "/kontakt", title: "Kontakt", description: "Zgłoś błąd lub nieścisłość" },
            { href: "/prawo", title: "Prawo dla serowarów", description: "RHD, MOL i regulacje UE" },
            { href: "/poradnik", title: "Poradnik serowarstwa", description: "Jak zacząć robić ser" },
            { href: "/baza-kultur", title: "Baza kultur bakteryjnych", description: "Kultury i ich zastosowanie" }
          ]} />
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default NotaPrawna;
