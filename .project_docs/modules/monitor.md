# Monitor GUI

## Odgovornost

React SPA za praćenje i podešavanje harnessa. Sav tekst je na srpskom.

## Ključni fajlovi

- `app/packages/monitor/src/App.tsx`: navigacija i rute
- `app/packages/monitor/src/lib/api.ts`: `request`, objekat `api`, React Query hookovi
- `app/packages/monitor/src/lib/useRunEvents.ts`: SSE hook, `mergeEvent`
- `app/packages/monitor/src/pages/*.tsx`: stranice
- `app/packages/monitor/src/components/Select.tsx`: padajući izbor sa pretragom (Headless UI `Combobox`), koristi se umesto `<select>` svuda
- `app/packages/monitor/vite.config.ts`: build u `dist/`, dev proksi

## Stranice

| Ruta | Stranica | Sadržaj |
| --- | --- | --- |
| `/` | `RunsPage` | Lista runova, osvežava se na 5 s |
| `/runs/:id` | `RunPage` | Detalji runa (osvežava se na 3 s dok je `running`), uživo log, dugme za zaustavljanje |
| `/lanes` | `LanesPage` | Linije: dodavanje, izmena modela, efforta i uključenosti, brisanje; liste iz PM-a |
| `/projects` | `ProjectsPage` | Tabela projekata (`DataTable` na `@tanstack/react-table`) sa pretragom i paginacijom na klijentu, 25 po strani; klik na red ili "Novi projekat" otvara formu u `Modal`u. Postojeći projekat u `Modal`u ima tabove "Podešavanja" i "Katalog" (`ProjectCatalog.tsx`): Katalog prikazuje stranicu kataloga preko `react-markdown` i `remark-gfm`, bez frontmattera i HTML komentara. Statusne liste se biraju u `Select`u koji puni `api.pmLists` za izabrani PM projekat, bez završenih listi; stari projekat bez ID-ja dobija ih po imenu pri otvaranju forme |
| `/settings` | `SettingsPage` | Glavni prekidač, radno vreme, pauza, blokirani taskovi sa odblokiranjem |

## Uživo log

`useRunEvents` otvara `EventSource` na `/api/runs/:id/events`, pamti poslednji `seq`, na prekid se povezuje ponovo posle 1 s sa `?after=<seq>`, a na `end` zatvara tok. `mergeEvent` odbacuje duplikate i drži redosled po `seq`.

## Greške

`request` pretvara mrežnu grešku u "Server nije dostupan." i koristi polje `error` iz odgovora servera.

## Testovi

`lib/useRunEvents.test.ts` (jsdom). Stranice nemaju testove.
