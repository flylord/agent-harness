# HTTP API

Definisan u `app/packages/harness/src/server/app.ts` (`buildServer`). Server sluša na `127.0.0.1:<port>` (podrazumevano 4780). Nema autentifikacije; pravila pristupa su u [security.md](security.md).

Greške su JSON `{ "error": "<poruka>" }`. `HttpError` nosi svoj status; ostale 4xx greške Fastify-ja vraćaju "Neispravan zahtev.", ostalo 500.

## Runovi

| Metod | Ruta | Opis |
| --- | --- | --- |
| GET | `/api/runs?limit=N` | Najnoviji prvi; podrazumevano 100, najviše 1000 |
| GET | `/api/runs/:id` | Jedan run, 404 ako ne postoji |
| POST | `/api/runs/:id/stop` | Postavlja ručno otkazivanje; 409 ako run nije `running` |
| GET | `/api/runs/:id/events` | SSE tok događaja, vidi dole |

## Projekti

| Metod | Ruta | Opis |
| --- | --- | --- |
| GET | `/api/projects` | Svi projekti |
| GET | `/api/projects/:id/catalog` | Stranica kataloga projekta: `{ markdown, file }` iz `catalog/project_docs/project_catalog/`, uparena po liniji `**Putanja:**` jednakoj `repoPath`. `404` kad projekta ili stranice nema |
| PUT | `/api/projects` | Upsert jednog objekta ili niza. `repoPath` mora biti apsolutan postojeći direktorijum; prazan `checkCommand` postaje `null`. `inProgressListId` i `inReviewListId` su obavezni, različiti, moraju postojati u PM projektu, ne smeju biti liste sa `finishedTask`; mogu biti i liste linija; imena listi server uzima iz PM-a |

## Linije

| Metod | Ruta | Opis |
| --- | --- | --- |
| GET | `/api/lanes` | Sve linije |
| POST | `/api/lanes` | 201. Validacija ispod |
| PUT | `/api/lanes/:id` | Delimična izmena (spaja se sa postojećom), ista validacija |
| DELETE | `/api/lanes/:id` | 204; 409 ako linija ima aktivan run |

| GET | `/api/lanes/:id/ledger` | Dnevnik linije, najnoviji prvi (`?limit=`, najviše 500); 404 za nepoznatu liniju |
| POST | `/api/lanes/:id/run` | `Scheduler.runNow`: 202 pokrenuto, 409 zauzeto, 404 nepoznata linija |

Validacija linije: projekat mora biti podešen, `workflowId` mora pripadati istom projektu, i lista ne sme već imati liniju (409). `pm_list` traži `pmTaskListId` (bilo koja lista projekta, uključujući statusne i završne). `cron` traži ispravan izraz (`isValidCron`) i `cronInstructions`.

## Agenti i workflowi

| Metod | Ruta | Opis |
| --- | --- | --- |
| GET | `/api/agents` | Svi agenti |
| POST | `/api/agents` | 201; `model` iz `MODELS`, `effort` iz `EFFORTS`, `mode` `read` ili `write`, `name` i `instructions` obavezni, `skill` tekst ili null |
| PUT | `/api/agents/:id` | 404 nepoznat; 400 ako bi neki workflow koji agenta koristi postao neispravan |
| DELETE | `/api/agents/:id` | 204; 409 ako ga koristi korak workflowa |
| GET | `/api/projects/:id/workflows` | Workflowi projekta |
| POST | `/api/workflows` | 201; koraci `{position, agentId, inLoop, isGate, postComment, saveReport}`; `validateWorkflow` greška daje 400 sa porukom |
| PUT | `/api/workflows/:id` | Ista validacija; projekat se ne menja ako ga koristi linija |
| DELETE | `/api/workflows/:id` | 204; 409 ako ga koristi linija |

## PM proksi

| Metod | Ruta | Opis |
| --- | --- | --- |
| GET | `/api/pm/projects` | `listProjects` iz PM-a, sa `repoUrl` (https URL iz `repoProvider` i `repoPath`, za github, gitlab i bitbucket, inače null) |
| GET | `/api/repo-status?path=&branch=` | `repoStatus`: `missing`, `notGit`, `noBranch` ili `ready`, plus `origin` remote |
| POST | `/api/repo-init` | `initRepo` za `{path, baseBranch, remoteUrl}`: pravi folder, `git init -b`, prazan commit, `remote add origin`; odbija postojeći repo i URL koji nije https. Ništa ne pushuje |
| GET | `/api/pm/projects/:id/lists` | `listTaskLists` iz PM-a |

## Podešavanja i blokovi

| Metod | Ruta | Opis |
| --- | --- | --- |
| GET | `/api/settings` | `{ workingHours, pausedUntil }` |
| PUT | `/api/settings` | Menja `workingHours` (`HH:MM`); `pausedUntil` je samo za čitanje (400), a `enabled` se odbija (400) jer globalnog prekidača nema |
| GET | `/api/projects/:id/catalog/job` | Poslednji posao osvežavanja kataloga za projekat (`CatalogJob`) ili null |
| POST | `/api/projects/:id/catalog/sync` | Pokreće `CatalogSync.start` (202); 409 ako posao već radi ili projekat nije direktno u `/home/flylord/projects`. `PUT /api/projects` ga pokreće sam za novi projekat koji nema stranicu u katalogu |
| PUT | `/api/projects/:id/enabled` | `{ enabled }` uključuje ili isključuje agenta za projekat (404 za nepoznat projekat); uključivanje odmah pokreće `scheduler.tick()` |
| GET | `/api/blocks` | Blokirani taskovi |
| DELETE | `/api/blocks/:pmTaskId` | Odblokira task, 204 |

## SSE `/api/runs/:id/events`

- Početni `seq` iz zaglavlja `Last-Event-ID` ili parametra `?after=`.
- Šalje istoriju iz baze, pa nove događaje sa `EventEmitter`-a; svaki je `event: run-event`, `id: <seq>`, `data: <RunEvent JSON>`.
- Svakih 500 ms proverava da li run više nije `running`; tada šalje preostale događaje i `event: end`, pa zatvara tok.
- Ping komentar svakih 15 s.

## Statički fajlovi

Ako postoji `app/packages/monitor/dist`, servira se; svaki GET van `/api` koji ne nađe fajl vraća `index.html` (SPA rutiranje).
