# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Czym jest projekt

Plugin Obsidiana (tylko desktop, id `claude-launcher`) z dwiema niezależnymi częściami:

- **Launcher** — ikona, która otwiera sesję Claude Code w pluginie Terminal (polyipseity).
- **Karta Pulsa** — panel rutyn sterujący Pulsem, czyli schedulerem z repo `claude-cron`, przez jego API HTTP.

Użytkownikami są kursanci instalujący plugin przez BRAT; README jest instrukcją dla nich.

## Komendy

```bash
npm ci
npm test                                  # node:test na src/**/*.test.js
node --test src/puls/format.test.js       # pojedynczy plik
npm run build                             # esbuild: src/main.js → main.js
```

Nie ma lintera ani typecheckera. `main.js` w katalogu głównym jest wynikiem budowy (w `.gitignore`) — edytuj `src/`. CI puszcza testy i budowę na Linuksie, macOS i Windowsie.

## Gałęzie i wydania

- Praca nad kartą Pulsa idzie na `v2` (PR z bazą `v2`). `main` jest źródłem wydań i ma cofnięte (revert 58767dc) omyłkowe scalenie karty: przy wydaniu `v2` → `main` trzeba najpierw cofnąć ten revert.
- Wydanie = tag równy `version` w `manifest.json`; `release.yml` przerywa, gdy się różnią. Wersji manifestu nie zmieniaj bez zgody właściciela.
- `src/puls/pin.js` wskazuje wersję Pulsa instalowaną przyciskiem „Zainstaluj Pulsa”; `sha` ustawia się przy wydaniu.

## Architektura

`src/main.js` rozszerza klasę z `src/launcher.js` i po jej `onload()` woła `registerPuls()` z `src/puls/index.js`. Ustawienia obu części leżą w jednym `data.json`; Puls ma w nim klucz `puls`.

### `src/launcher.js`

Terminal otwiera sesje tylko z własnych profili, więc Launcher dopisuje mu profil przez `settings.mutate()`, na moment ustawia go jako domyślny, wywołuje komendę i przywraca poprzedni. Na Windowsie sesja idzie przez `conhost.exe`, a `ConsoleResizer` (pomocnik w PowerShellu) trzyma rozmiar konsoli równy xtermowi — bez tego interfejs Claude'a się łamie. Opis mechanizmu: README, „Jak to działa pod spodem”.

### `src/puls/`

- **Połączenie**: `servers.js` (Lokalny + serwery użytkownika) i `discovery.js` (port z `~/.claude-cron-home` → `data/instance.json`, zapasowo 7777) → `http-client.js` → `api.js` (jedyne miejsce ze ścieżkami API) → ekrany w `screens/`.
- **`view.js`** odpytuje `/api/status` i przerysowuje ekran, gdy zmieni się odcisk stanu (`live.js`). Odpowiedzi GET trzyma `cached-client.js`; `swap.js` podmienia treść z zachowaniem przewinięcia i fokusu.
- **Układ ekranu**: nagłówek to serwer i główna akcja (`ctx.topActions`), bez nazwy ekranu, bo podpisy są na pasku ikon. Tytuł na górze tylko wtedy, gdy coś czeka. Podekran (szczegóły rutyny, dzień, sprawa) woła `ctx.asSubscreen()` i rysuje własny pasek z powrotem; jego adres siedzi w `params`. Rzadkie pola idą pod „Więcej ustawień”.
- **Skrzynka** (`inbox-source.js` → `inbox-note.js` → `screens/inbox.js`) czyta notatkę `Zadania/Skrzynka.md` z vaulta, nie API, więc działa też bez Pulsa. Archiwum (`inbox-archive.js`) czyta pliki miesięczne. Odpowiedź, zamknięcie i pobranie pliku idą przez `/api/inbox/actions` zawsze do **lokalnego** Pulsa (`inbox-host.js`, capability `inbox.actions`), także gdy karta pokazuje inny serwer. Notatki karta nie zmienia. Ikona pojawia się, gdy notatka ma znaczniki sekcji. Formaty piszą `inbox-pull.mjs` i `inbox-push.mjs` (`scripts/inbox/` w `claude-cron`); po ich zmianie wygeneruj od nowa `testdata/skrzynka.md` i `testdata/archiwum.md`.
- **Logika bez DOM-u i bez `obsidian`** siedzi w osobnych modułach (`schedule.js`, `routine-form.js`, `usage-model.js`, `run-status.js`…) i tylko ona ma testy. Nową logikę wydzielaj tak samo, bo pliki z `require('obsidian')` nie załadują się w `node:test`.

## Reguły, które łatwo złamać

- Zapytania do Pulsa tylko przez `http-client.js` (moduł `http` z Node). `fetch` i `requestUrl` wysyłają `Origin: app://obsidian.md`, a Puls odrzuca takie zapisy kodem 403.
- Klient zwraca błąd jako `{ ok: false, kind, message }` zamiast rzucać; ekran ma go pokazać.
- Funkcję spoza zestawu bazowego pokazuj dopiero po `ctx.has('<nazwa>')`. Nazwy definiuje `lib/capabilities.js` w `claude-cron`; Puls 1.x ich nie zwraca i dostaje `BASE_CAPABILITIES`.
- Układ zależy od szerokości karty, nie okna: poniżej 620 px kompaktowy, od 900 px szeroki. Progi w `layout.js` muszą zgadzać się z container queries w `styles.css`.
- Każda reguła w `styles.css` zaczyna się od `.puls-scope .puls-ui`. Bez tego przegrywa ze stylami przycisków i pól Obsidiana, także po najechaniu. Okna modalne dostają te same dwie klasy.
- Pomarańczowy tylko dla głównej akcji i aktywnego ekranu; głębię robią warstwy tła, nie ramki. Kolory stanów i rutyn mają osobne wartości dla jasnego motywu.
- Ikonę i kolor rutyny liczy `routine-look.js`; wybór użytkownika zapisuje Puls w polu `look` (capability `jobs.look`).
- Ikony Hugeicons importuj pojedynczo w `icons.js`; indeks pakietu dokłada 7 MB do `main.js`. `innerHTML` tylko dla tych stałych SVG, nigdy dla danych z serwera.
- Użycie pokazujemy w tokenach (K/M/B), bez kwot w dolarach.

## Konwencje

- CommonJS, vanilla JS i `createEl`/`createDiv` Obsidiana, bez frameworka. Komentarze po polsku, tylko o nieoczywistych decyzjach.
- Testy własności: `src/puls/wlasnosci.property.test.js` (fast-check 5). `fc.assert` zwraca Promise, więc zawsze `await`.
