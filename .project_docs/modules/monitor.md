# Monitor GUI

## Odgovornost

React SPA za praćenje i podešavanje harnessa. Sav tekst je na engleskom.

## Ključni fajlovi

- `app/packages/monitor/src/App.tsx`: navigacija i rute
- `app/packages/monitor/src/lib/api.ts`: `request`, objekat `api`, React Query hookovi
- `app/packages/monitor/src/lib/useRunEvents.ts`: SSE hook, `mergeEvent`
- `app/packages/monitor/src/pages/*.tsx`: stranice
- `app/packages/monitor/src/components/Select.tsx`: padajući izbor sa pretragom (Headless UI `Combobox`), koristi se umesto `<select>` svuda
- `app/packages/monitor/vite.config.ts`: build u `dist/`, dev proksi

## Stranice

Meni: Dashboard (`/`, i logo), Projects, RUN history, Settings. U UI tekstu se ne koriste pojmovi "linija" i "harness"; linija je "lista za agenta".

| Ruta | Stranica | Sadržaj |
| --- | --- | --- |
| `/` | `DashboardPage` | Aktivni runovi (`status = running`) grupisani po projektu (`groupActiveRuns` u `lib/activeRuns.ts`). Kartica pokazuje task, PM #, fazu, model, trajanje i poslednjih 5 nepraznih događaja preko `useRunEvents`, svaki u jednom redu; klik otvara `/runs/:id` sa punim logom. Iznad je `AgentStatusBanner` |
| `/projects` | `ProjectsPage` | Rečenica šta agent radi, `AgentStatusBanner` (status iz `agentStatus` sa razlogom i dugmetom), kartice projekata: bez liste za agenta "Nema liste za agenta" i "Nastavi" (`AgentListForm`), inače brojevi po kolonama table. "+ Dodaj projekat" otvara `ProjectWizard` |
| `/projects/:id` | `ProjectPage` | Tabovi Tabla i Katalog. Tabla (`classifyBoard`): Waiting for agent, Working, In review, Blocked. U zaglavlju svake kolone bira se PM lista: Waiting menja listu prve linije (ili je pravi), Working i In review menjaju statusne liste projekta, Blocked menja `blockedListId` (None znači da task ostaje u listi linije). Kolona prikazuje sve taskove izabrane liste; Working dodaje i taskove sa `running` runom, Blocked i blokirane taskove van liste. Ispod: liste za agenta sa uključivanjem, izmenom i "Dodaj još jednu listu" |
| `/runs` | `RunsPage` | Istorija rada: runovi sa projektom, osvežava se na 5 s |
| `/runs/:id` | `RunPage` | Detalji runa (osvežava se na 3 s dok je `running`), uživo log, dugme za zaustavljanje |
| `/settings` | `SettingsPage` | Prekidač agenta, radno vreme, pauza, i blokirani taskovi čija je lista za agenta obrisana (`projectOfBlock` vraća `null`) |
| `/lanes` | | Preusmerava na `/projects` |

## Logika

- `lib/agentStatus.ts`: `agentStatus` bira prvi važeći razlog: isključen, nema uključene liste, pauza (`pausedUntil` u sekundama), van radnog vremena, radi, spreman.
- `lib/board.ts`: `classifyBoard` sa prednošću Radi, Blokirano, Za pregled, Čeka agenta; "sledeći" je prvi task svake liste za agenta; taskovi ručno stavljeni u listu "u radu" se ne prikazuju. `projectOfBlock` ide preko runa i linije.
- `components/RepoPanel.tsx`: u prvom koraku čarobnjaka prikazuje stanje repoa (`/api/repo-status`) i nudi "Initialize git repo" sa remote URL-om iz PM projekta. Korak 1 ne prolazi dok repo nije `ready`. `PUT /api/projects` takođe odbija putanju koja nije git repo sa base granom.
- `lib/wizard.ts`: validacija koraka čarobnjaka. Čarobnjak čuva sve na kraju: `PUT /api/projects`, pa `POST` ili `PUT /api/lanes`, jer server ne prima projekat bez statusnih listi. Lista za agenta može biti bilo koja lista projekta; u izboru je posivljena samo lista koja je već lista za agenta.

## Uživo log

`useRunEvents` otvara `EventSource` na `/api/runs/:id/events`, pamti poslednji `seq`, na prekid se povezuje ponovo posle 1 s sa `?after=<seq>`, a na `end` zatvara tok. `mergeEvent` odbacuje duplikate i drži redosled po `seq`.

## Greške

`request` pretvara mrežnu grešku u "Server nije dostupan." i koristi polje `error` iz odgovora servera.

## Testovi

`lib/useRunEvents.test.ts` (jsdom), `lib/agentStatus.test.ts`, `lib/board.test.ts`, `lib/wizard.test.ts`. Stranice nemaju testove.

## Prekidač po projektu

`components/ProjectSwitch.tsx` uključuje i isključuje agenta za jedan projekat (`PUT /api/projects/:id/enabled`). Prikazan je na stranici projekta pored "Project settings", na svakoj kartici na Home i na završnom ekranu čarobnjaka. Globalnog prekidača nema: `agentStatus(settings, projects, lanes, runs, now)` daje `disabled` kad nijedan projekat nije uključen, a `noLanes` kad nijedan uključen projekat nema uključenu listu za agenta.

## Katalog projekta

Tab "Catalog" (`pages/ProjectCatalog.tsx`) prikazuje stranicu iz kataloga i dugme **Sync**. Sync zove `POST /api/projects/:id/catalog/sync`; harness (`catalog/sync.ts`, `CatalogSync`) pokreće `claude -p "/project-catalog <folder>"` sa sonnet modelom, cwd je koren agent-harness repoa, timeout 15 min. Dodatni system prompt unapred odobrava korak 4 skilla: menja se samo ono što je zastarelo, ostali tekst ostaje kako ga je Human napisao. Dok posao radi, tab osvežava stanje na 3 s. Novi projekat bez stranice u katalogu dobija sync automatski pri prvom čuvanju. Harness ne komituje katalog.
