# Agenti i workflowi: dizajn

Datum: 2026-12-10. Odluke iz razgovora 2026-12-10 (grilling sesija). Polazište je ideja o "fabrici agenata": agenti koji po rasporedu rade mali proverljiv posao i otvaraju draft PR.

## Svrha

Fiksni tok taska (plan, pa do 3 ciklusa razvoj i `attack-review`, pa PR) postaje podesiv. Human definiše agente globalno i od njih slaže workflow u svakom projektu. Workflow pokreće task iz PM liste ili raspored (cron).

## Model podataka

Sve živi u `data/harness.db`.

### Agent (globalan)

- `id`, `name`
- `instructions`: uputstvo, ulazi u `--append-system-prompt` posle zajedničkih pravila (`COMMON_RULES`)
- `model` (`opus`, `sonnet`, `haiku`) i `effort` (`low` do `max`)
- `skill`: opciono ime skilla
- `mode`: `read` ili `write`

Agent je nezavisan od projekta. Isti agent može da se koristi u više workflowa.

### Workflow (po projektu)

- `id`, `pm_project_id`, `name`
- Projekt može imati više workflowa.

### Korak workflowa

- `workflow_id`, `position`, `agent_id`
- `in_loop`: da li je korak u petlji
- `is_gate`: korak čija presuda odlučuje o petlji
- `post_comment`: izlaz se objavljuje kao PM komentar
- `save_report`: izlaz se čuva kao izveštaj u `docs/reviews/`

Petlja je jedan neprekinut blok koraka sa `in_loop`. Workflow ima najviše jednu petlju. Petlja ima `max_loops` (podrazumevano 3), čuva se na workflowu, i tačno jedan korak sa `is_gate`.

### Okidač (bivši lane)

- `pm_project_id`, `workflow_id`, `enabled`
- izvor: `pm_list` (sa `pm_task_list_id`) ili `cron` (sa cron izrazom i uputstvom za posao)
- `model` i `effort` prelaze sa lanea na agenta i uklanjaju se sa okidača.

## Izvršavanje

Workflow zamenjuje tvrdo kodiran tok u `runLaneOnce`. Ne postoje dva toka.

### Prava po režimu

- `read`: Bash, Read, Glob, Grep, Skill i PM alati. Bez Edit, Write, NotebookEdit i `git commit`.
- `write`: isto plus Edit i Write. Agent commituje svoj rad, harness commituje ostatak.
- Zabrane iz `claudeArgs.ts` za sve faze ostaju (push, grane, rebase, reset, SSH).
- Ako read korak promeni fajlove u root-u, run pada, kao danas `afterReview`.
- `Skill` alat je dozvoljen samo agentu sa skillom. Skill ulazi u prompt kao red "koristi skill X".

### Predaja između koraka

Svaki korak dobija:

- task (naslov, opis, komentari) ili, kod crona, uputstvo za posao i ledger;
- izlaz prvog koraka workflowa;
- izlaz prethodnog koraka, uključujući izlaz `check_command` ako je pao.

Izlaz svakog koraka čuva se uz run u bazi.

### Posle write koraka

Harness pušta `check_command` projekta i commituje, kao danas `afterDevelop`. Pad provere ne prekida workflow: izlaz ide sledećem koraku.

### Petlja i kapija

- Izlaz kapije mora da sadrži `<verdict>` sa READY, READY WITH MINOR IMPROVEMENTS ili NOT READY. Bez presude run pada.
- READY izlazi iz petlje. READY WITH MINOR IMPROVEMENTS ponavlja krug dok ima krugova, a posle poslednjeg kruga vodi u PR, kao danas.
- NOT READY posle `max_loops` krugova: task iz PM liste se blokira bez PR-a, cron run se završava bez PR-a i upisuje u ledger.

### Pitanja

Svaki korak može da završi blokom `<questions>`.

- Task: pitanja idu kao PM komentar, task se blokira.
- Cron: pitanja idu u ledger, run se završava bez PR-a.

### Objava izlaza

- `post_comment`: harness objavljuje izlaz kao PM komentar (samo za task).
- `save_report`: harness piše izlaz u `docs/reviews/<run>-step-<n>-loop-<k>.md`. Read agentu zato ne treba Write.

## Okidač iz PM liste

Isto kao današnji lane: polling, `pickTask`, premeštanje u "in progress", provera čistog root-a (prljav root blokira task), grana `agent/task-<id>-<slug>`, PR prema baznoj grani, task u "in review".

## Cron okidač

- Scheduler proverava cron izraze u postojećem `tick()`.
- Poštuje `workingHours` i `pausedUntil`. Propušten termin se ne nadoknađuje.
- Run se tiho preskače, bez bloka, kad:
  - workflow već ima otvoren PR;
  - projekt ima aktivan run;
  - root nije čist.
- Grana: `agent/<workflow-slug>-<datum>`.
- PR ide kao draft.
- Izlaz koji označi "nema posla" završava run bez PR-a.

### Ledger

- Po cron okidaču, u bazi: datum, ishod (PR, nema posla, pitanja, NOT READY, greška), kratak opis i link na PR.
- Harness ubacuje poslednje unose u prompt pre runa i dopisuje unos posle runa.
- Stanje PR-a (mergovan, zatvoren) harness čita preko `gh` pre runa i upisuje u ledger, da agent zna šta je odbijeno.

## Migracija

- Pravi tri agenta sa današnjim promptovima: "Planer" (`read`, `PLAN_SYSTEM_APPEND`), "Developer" (`write`, `IMPLEMENT_SYSTEM_APPEND`) i "Attack reviewer" (`read`, `REVIEW_SYSTEM_APPEND`, skill `attack-review`).
- Model i effort agenata uzimaju se iz najčešće vrednosti u postojećim laneovima.
- Svaki projekt dobija podrazumevani workflow: Planer (`post_comment`), pa petlja od Developera i Attack reviewera (kapija, `save_report`), `max_loops` 3.
- Svaki lane postaje okidač `pm_list` sa tim workflowom.
- Posle migracije harness se ponaša isto kao pre.

## UI (monitor)

- `/agents`: lista agenata (ime, model, effort, skill, režim) i forma za uređivanje uputstva.
- Tab "Workflows" na strani projekta:
  - lista workflowa projekta;
  - editor koraka: dodaj agenta, pomeri gore ili dole strelicama, obeleži petlju, `max_loops`, kapija, opcije objave;
  - okidači: izvor (PM lista ili cron izraz), uputstvo za cron, enabled.
- Bez drag and drop biblioteke.
- Strana runa prikazuje ime koraka i agenta umesto faze.

## Prvi cron agent

"Test gap sweeper" na projektu agent-harness: bira jedan netestiran modul, dodaje testove, `check_command` mora da prođe, draft PR. Drugi cron agent dolazi tek posle nekoliko mergovanih PR-ova.

## Van opsega

- Grananje workflowa po rezultatu (graf).
- Okidači na događaj (npr. crven master).
- Override modela po koraku.
- Ledger za taskove iz PM liste.
