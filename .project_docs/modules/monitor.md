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

Meni: Dashboard (`/`, i logo), Projects, Agents, RUN history, Settings. U UI tekstu se ne koriste pojmovi "linija" i "harness"; linija je "lista za agenta".

| Ruta | Stranica | Sadržaj |
| --- | --- | --- |
| `/` | `DashboardPage` | Aktivni runovi (`status = running`) grupisani po projektu (`groupActiveRuns` u `lib/activeRuns.ts`). Kartica pokazuje task, PM #, fazu, model, trajanje i poslednjih 5 nepraznih događaja preko `useRunEvents`, svaki u jednom redu; klik otvara `/runs/:id` sa punim logom. Iznad je `AgentStatusBanner` |
| `/projects` | `ProjectsPage` | Rečenica šta agent radi, `AgentStatusBanner` (status iz `agentStatus` sa razlogom i dugmetom), kartice projekata: bez liste za agenta "Nema liste za agenta" i "Nastavi" (`AgentListForm`), inače brojevi po kolonama table. "+ Dodaj projekat" otvara `ProjectWizard` |
| `/projects/:id` | `ProjectPage` | Tabovi Board, Workflows (`/projects/:id/workflows`) i Catalog. Board (`classifyBoard`): Waiting for agent, Working, In review, Blocked. U zaglavlju svake kolone bira se PM lista: Waiting menja listu prvog `pm_list` okidača (ili ga pravi sa prvim workflowom projekta, a bez workflowa pravi "Default" preko `ensureWorkflow`), Working i In review menjaju statusne liste projekta, Blocked menja `blockedListId`. Kolona prikazuje sve taskove izabrane liste; Working dodaje i taskove sa `running` runom (cron runovi bez taska se preskaču), Blocked i blokirane taskove van liste |
| `/agents` | `AgentsPage` | Tabela globalnih agenata (ime, model, effort, skill, režim); klik na red ili "Add agent" otvara modal sa textarea za uputstvo i brisanjem (409 ako agenta koristi workflow) |
| `/runs` | `RunsPage` | Istorija rada: runovi sa projektom, osvežava se na 5 s. Kolona Step prikazuje `stepName`, inače fazu; PM # se ne prikazuje za cron run |
| `/runs/:id` | `RunPage` | Detalji runa (Step: `stepName` ili faza) (osvežava se na 3 s dok je `running`), uživo log, dugme za zaustavljanje |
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

`lib/useRunEvents.test.ts` (jsdom), `lib/agentStatus.test.ts`, `lib/board.test.ts`, `lib/wizard.test.ts`, `lib/workflowEdit.test.ts`. Stranice nemaju testove.

## Prekidač po projektu

`components/ProjectSwitch.tsx` uključuje i isključuje agenta za jedan projekat (`PUT /api/projects/:id/enabled`). Prikazan je na stranici projekta pored "Project settings", na svakoj kartici na Home i na završnom ekranu čarobnjaka. Globalnog prekidača nema: `agentStatus(settings, projects, lanes, runs, now)` daje `disabled` kad nijedan projekat nije uključen, a `noLanes` kad nijedan uključen projekat nema uključenu listu za agenta.

## Katalog projekta

Tab "Catalog" (`pages/ProjectCatalog.tsx`) prikazuje stranicu iz kataloga i dugme **Sync**. Sync zove `POST /api/projects/:id/catalog/sync`; harness (`catalog/sync.ts`, `CatalogSync`) pokreće `claude -p "/project-catalog <folder>"` sa sonnet modelom, cwd je koren agent-harness repoa, timeout 15 min. Dodatni system prompt unapred odobrava korak 4 skilla: menja se samo ono što je zastarelo, ostali tekst ostaje kako ga je Human napisao. Dok posao radi, tab osvežava stanje na 3 s. Novi projekat bez stranice u katalogu dobija sync automatski pri prvom čuvanju. Harness ne komituje katalog.

## Workflows tab

`pages/ProjectWorkflows.tsx`:

- Lista workflowa projekta sa koracima u jednom redu, izmenom i brisanjem (409 ako ga koristi okidač).
- Editor (`WorkflowEditor`): ime, `maxLoops`, za svaki korak izbor agenta, strelice gore i dole, checkbox Loop, radio Gate (samo za korak u petlji), PM comment i Report, uklanjanje; dodavanje koraka na kraj. Greška servera (`validateWorkflow`) stoji iznad Save.
- Izmene koraka su čiste funkcije u `lib/workflowEdit.ts`: `moveStep`, `addStep`, `removeStep`, `toggleLoop` (uključenje proširuje blok petlje do koraka, isključenje skraćuje blok od tog koraka do kraja, a prvi korak petlje skida samo njega), `setGate` (jedna kapija); sve vraćaju nov niz sa `position` 0..n-1. `defaultSteps` slaže podrazumevani workflow od agenata Planer, Developer i Attack reviewer. Validaciju radi server.
- Triggers: okidači projekta (`AgentListForm`: izvor PM list ili cron, workflow, lista ili ime, cron izraz i uputstvo, enabled). Cron okidač ima "Run now" (`POST /api/lanes/:id/run`) i tabelu ledgera (`GET /api/lanes/:id/ledger`, osvežava se na 10 s).
- Model i effort su na agentu, ne na okidaču; `AgentFields` ima samo enabled. Čarobnjak pravi `pm_list` okidač sa `ensureWorkflow`.
