# Agenti i workflowi: plan implementacije

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fiksni tok taska postaje workflow od globalnih agenata, koji pokreće PM lista ili cron.

**Architecture:** Nove tabele `agents`, `workflows`, `workflow_steps` i `ledger`; `lanes` postaju okidači (PM lista ili cron) vezani za workflow. Novi modul `orchestrator/workflow.ts` izvršava korake i petlju i zamenjuje plan i cikluse u `runLane.ts`. Scheduler pored PM laneova proverava cron okidače.

**Tech Stack:** Node 26, TypeScript, `node:sqlite`, Fastify, vitest, React monitor, nova zavisnost `cron-parser`.

**Spec:** `docs/superpowers/specs/2026-12-10-agents-workflows-design.md`

## Global Constraints

- Posle migracije postojeći laneovi rade isto kao pre: plan, do 3 ciklusa razvoj i review, PR, isti komentari i statusi.
- Modeli `opus | sonnet | haiku`, effort `low | medium | high | xhigh | max`. Fable se ne koristi.
- Zabrane iz `DENIED_COMMANDS` važe za svaki korak, bez izuzetka.
- Read korak koji promeni fajl u root-u obara run.
- Cron run se nikad ne blokira i nikad ne premešta PM task.
- Bez komentara u kodu osim neophodnih, jedan red. Bez crtica kao interpunkcije u tekstu koji ide u PM, PR ili UI.
- Commit na master, bez grana. Posle izmene: `pnpm -C app test`, `pnpm -C app build` kad je dirnut monitor, `scripts/app-manager.sh restart` i `status`.

## Review Focus

- Postojeća baza sa runovima i laneovima: migracija ne sme da izgubi istoriju runova niti da ostavi lane bez workflowa. Test u Task 1.
- Workflow obrisan ili agent obrisan dok ga okidač koristi: brisanje se odbija sa 409. Test u Task 7.
- Restart servisa usred cron runa: `recoverLostRuns` ne sme da blokira task 0 ni da zove PM. Test u Task 6.
- Cron izraz koji je neispravan: API ga odbija pri čuvanju, scheduler ga preskače bez pada `tick()`. Testovi u Task 6 i Task 7.
- Dva cron termina u istom ticku ili termin tačno na granici: okidač se pokreće najviše jednom po terminu. Test u Task 6.

---

### Task 1: Šema, tipovi i migracija

**Files:**
- Modify: `app/packages/shared/src/types.ts`
- Modify: `app/packages/harness/src/db/schema.ts`
- Modify: `app/packages/harness/src/db/store.ts`
- Create: `app/packages/harness/src/db/migrateV2.ts`
- Create: `app/packages/harness/src/runner/defaultAgents.ts`
- Test: `app/packages/harness/src/db/store.test.ts`, `app/packages/harness/src/db/migrateV2.test.ts`

**Interfaces:**
- Produces (shared/types.ts):
  - `AGENT_MODES = ['read', 'write'] as const`, `type AgentMode`
  - `interface Agent { id: number; name: string; instructions: string; model: Model; effort: Effort; skill: string | null; mode: AgentMode }`
  - `interface WorkflowStep { id: number; workflowId: number; position: number; agentId: number; inLoop: boolean; isGate: boolean; postComment: boolean; saveReport: boolean }`
  - `interface Workflow { id: number; pmProjectId: number; name: string; maxLoops: number; steps: WorkflowStep[] }`
  - `Lane` postaje `{ id; pmProjectId; name; enabled; workflowId: number; source: 'pm_list' | 'cron'; pmTaskListId: number | null; cron: string | null; cronInstructions: string | null }` (bez `model` i `effort`)
  - `Run` dobija `stepId: number | null`, `stepName: string | null`, `pmTaskId: number | null`; `RUN_PHASES` postaje `['plan', 'implement', 'review', 'read', 'write']`
  - `interface LedgerEntry { id: number; laneId: number; runId: number; createdAt: string; outcome: 'pr' | 'no_work' | 'questions' | 'not_ready' | 'error'; summary: string; prUrl: string | null; prState: 'OPEN' | 'MERGED' | 'CLOSED' | null }`
- Produces (Store): `saveAgent(a: Omit<Agent,'id'> & {id?: number}): Agent`, `listAgents(): Agent[]`, `getAgent(id): Agent | null`, `deleteAgent(id): void`, `saveWorkflow(w: Omit<Workflow,'id'|'steps'> & {id?: number; steps: Omit<WorkflowStep,'id'|'workflowId'>[]}): Workflow` (zamenjuje sve korake u transakciji), `listWorkflows(pmProjectId?: number): Workflow[]`, `getWorkflow(id): Workflow | null`, `deleteWorkflow(id): void`, `addLedger(e: Omit<LedgerEntry,'id'>): LedgerEntry`, `listLedger(laneId: number, limit: number): LedgerEntry[]`, `setLedgerPrState(id: number, state): void`, `lastCronFire(laneId): string | null`, `setLastCronFire(laneId, iso): void` (preko `settings`, ključ `cronFired:<laneId>`)
- Produces (defaultAgents.ts): `DEFAULT_AGENTS: Array<{ key: 'planner' | 'developer' | 'reviewer'; name: string; instructions: string; mode: AgentMode; skill: string | null }>` sa imenima "Planer", "Developer", "Attack reviewer"; uputstva su tekst iz `PLAN_SYSTEM_APPEND`, `IMPLEMENT_SYSTEM_APPEND` i `REVIEW_SYSTEM_APPEND` bez `COMMON_RULES`; reviewer ima skill `attack-review`.
- Produces (migrateV2.ts): `migrateV2(db: DatabaseSync): void`, idempotentna preko `PRAGMA user_version` (0 ili 1 na 2).

- [ ] **Step 1: Testovi migracije.** U `migrateV2.test.ts` napravi bazu sa starom šemom (kopija današnjeg `SCHEMA`), ubaci 2 projekta, 3 lanea (`opus/high`, `opus/high`, `sonnet/low`) i 2 runa, pa otvori `openStore`. Asercije:
  - `listAgents()` vraća 3 agenta, svi `opus`/`high` (najčešća vrednost), reviewer ima `skill === 'attack-review'` i `mode === 'read'`;
  - svaki projekt ima tačno jedan workflow "Podrazumevani": koraci Planer (`postComment`), Developer (`inLoop`), Attack reviewer (`inLoop`, `isGate`, `saveReport`), `maxLoops === 3`;
  - svaki lane ima `source === 'pm_list'`, svoj `pmTaskListId` i `workflowId` workflowa svog projekta;
  - oba runa su sačuvana sa istim `id`, `phase`, `model`, `cost_usd`; `stepId === null`;
  - drugo otvaranje iste baze ne pravi nove agente ni workflowe;
  - prazna baza (bez laneova) dobija agente sa `sonnet`/`high` i nijedan workflow.
- [ ] **Step 2:** `pnpm -C app test migrateV2` pada.
- [ ] **Step 3:** Implementiraj `migrateV2`. `lanes` i `runs` se prave ponovo (`CREATE TABLE ..._new`, `INSERT SELECT`, `DROP`, `RENAME`) u jednoj transakciji, jer kolone `pm_task_list_id` i `pm_task_id` postaju nullable, a `model` i `effort` napuštaju `lanes`. `runs` dobija `step_id INTEGER` i `step_name TEXT`. Nove tabele: `agents`, `workflows (max_loops INTEGER NOT NULL DEFAULT 3)`, `workflow_steps`, `ledger`. `openStore` zove `migrateV2` posle postojećih ALTER provera.
- [ ] **Step 4:** Testovi CRUD u `store.test.ts`: `saveWorkflow` sa 3 koraka pa sa 2 koraka ostavlja 2 koraka sortirana po `position`; `deleteWorkflow` briše i korake; `runningRunForProject` radi za run sa `pmTaskId === null`; `listLedger` vraća najnovije prvo.
- [ ] **Step 5:** Implementiraj Store metode. `pnpm -C app test` prolazi (postojeći testovi koji prave lane sa `model` prilagodi novom tipu).
- [ ] **Step 6:** Commit `feat: agents, workflows and ledger tables with migration of lanes`.

### Task 2: Provera workflowa

**Files:**
- Create: `app/packages/harness/src/workflow/validate.ts`
- Test: `app/packages/harness/src/workflow/validate.test.ts`

**Interfaces:**
- Consumes: `Workflow`, `WorkflowStep`, `Agent` iz Task 1.
- Produces: `validateWorkflow(steps: Omit<WorkflowStep,'id'|'workflowId'>[], maxLoops: number, agents: Agent[]): string | null` (poruka greške ili `null`); `loopRange(steps): { start: number; end: number } | null` (indeksi u nizu sortiranom po `position`).

- [ ] **Step 1: Testovi.** Greška za: prazan niz (`'workflow has no steps'`); korak sa nepostojećim agentom; dva odvojena bloka `inLoop`; petlja bez kapije; dve kapije; `isGate` van petlje; kapija čiji agent nije `read`; `maxLoops` van 1..10; workflow bez ijednog `write` koraka (`'workflow has no write step'`). `null` za podrazumevani workflow iz Task 1 i za workflow bez petlje sa jednim write korakom. `loopRange` vraća `{start:1,end:2}` za podrazumevani.
- [ ] **Step 2:** Test pada. **Step 3:** Implementacija. **Step 4:** Test prolazi.
- [ ] **Step 5:** Commit `feat: workflow validation`.

### Task 3: Argumenti CLI po režimu i skillu

**Files:**
- Modify: `app/packages/harness/src/runner/claudeArgs.ts`
- Test: `app/packages/harness/src/runner/claudeArgs.test.ts`

**Interfaces:**
- Produces: `buildClaudeArgs(o: { mode: AgentMode; skill: string | null; model; effort; prompt; mcpConfigPath; systemAppend }): string[]` (umesto `phase`).

- [ ] **Step 1: Testovi.** `read`: allowed su `Bash,Read,Glob,Grep` i PM alati, bez `Edit`, `Write`, `Agent`; disallowed sadrži `Bash(git commit:*)`, `Edit`, `Write`, `NotebookEdit`. `write`: allowed dodaje `Edit,Write`; disallowed je tačno `DENIED_COMMANDS`. `Skill` je u allowed samo kad je `skill !== null`. `Agent` je u allowed samo za `read` sa skillom (attack-review ga koristi).
- [ ] **Step 2:** Test pada. **Step 3:** Implementacija. **Step 4:** Test prolazi.
- [ ] **Step 5:** Commit `feat: claude arguments by agent mode and skill`.

### Task 4: Promptovi koraka

**Files:**
- Modify: `app/packages/harness/src/runner/prompt.ts`
- Test: `app/packages/harness/src/runner/prompt.test.ts`

**Interfaces:**
- Produces:
  - `agentSystemAppend(agent: Agent): string` = `COMMON_RULES` + `agent.instructions` + za `read`: `'Do not create, change or delete any file and do not commit. Your final message is your output; the harness saves it.'`
  - `type StepSource = { kind: 'task'; task: PmTask; comments: PmComment[] } | { kind: 'cron'; instructions: string; ledger: LedgerEntry[] }`
  - `buildStepPrompt(o: { source: StepSource; project: Project; ctx: WorkContext; baseBranch: string; agent: Agent; loop: { round: number; max: number } | null; firstOutput: string | null; previousOutput: string | null; checkOutput: string | null }): string`
  - `parseNoWork(report: string): boolean` (blok `<no_work>`)
- Uklanja: `buildFixPrompt`, `buildReviewPrompt`, `PLAN_SYSTEM_APPEND`, `IMPLEMENT_SYSTEM_APPEND`, `REVIEW_SYSTEM_APPEND` se sele u `defaultAgents.ts` kao uputstva (Task 1).

- [ ] **Step 1: Testovi.**
  - Task izvor sadrži naslov, ID, opis, komentare (isto kao današnji `buildPrompt`).
  - Agent sa skillom: prvi red prompta je `/<skill>` (danas `/attack-review implementation` za reviewer; za njega dodaj `implementation` preko uputstva, ne specijalnim slučajem).
  - `firstOutput` ide pod `Output of the first step:`, `previousOutput` pod `Output of the previous step:`, `checkOutput` pod `The project check failed:` samo kad nije `null`.
  - `loop` daje red `This is round 2 of at most 3.`
  - Cron izvor sadrži uputstvo, poslednje unose ledgera (`datum, ishod, PR, stanje PR-a, opis`) i red `If there is nothing worth doing, end your final message with <no_work></no_work> and change nothing.`
  - Write korak sadrži `The changes so far are the commits on branch <branch> since <base>.`
  - `parseNoWork('x <no_work></no_work>') === true`, `parseNoWork('x') === false`.
- [ ] **Step 2:** Test pada. **Step 3:** Implementacija. **Step 4:** Test prolazi.
- [ ] **Step 5:** Commit `feat: step prompts built from agent, source and previous outputs`.

### Task 5: Izvršavanje workflowa za task iz PM liste

**Files:**
- Create: `app/packages/harness/src/orchestrator/workflow.ts`
- Modify: `app/packages/harness/src/orchestrator/runLane.ts`
- Modify: `app/packages/harness/src/orchestrator/comments.ts`
- Test: `app/packages/harness/src/orchestrator/workflow.test.ts`, `app/packages/harness/src/orchestrator/runLane.test.ts`

**Interfaces:**
- Consumes: Task 1 do 4.
- Produces:
  - `interface WorkflowRunContext { deps: Deps; project: Project; lane: Lane; workflow: Workflow; agents: Map<number, Agent>; source: StepSource; root: string; branch: string; snapshot: ProtectedSnapshot; pmTaskId: number | null; taskName: string; emit; pmWrite }`
  - `type WorkflowResult = { kind: 'done'; lastRun: Run; outputs: string[]; checkOutput: string; gate: ReviewResult & { reportPath: string | null; rounds: number } | null; lastWriteReport: string } | { kind: 'no_work'; lastRun: Run; report: string } | { kind: 'stop'; run: Run; verdict: Verdict; outcome: Outcome | null; report: string }`
  - `runWorkflow(c: WorkflowRunContext): Promise<WorkflowResult>`
  - `Verdict` i `finalize` iz `runLane.ts` se izvoze.

Pravila koja `runWorkflow` sprovodi (iz spec-a):
- Koraci idu po `position`; blok petlje se ponavlja dok kapija ne vrati READY ili READY WITH MINOR IMPROVEMENTS, najviše `maxLoops` puta. NOT READY posle poslednjeg kruga daje `stop` sa porukom današnjeg teksta ("NOT READY after N ...").
- Svaki korak je novi red u `runs` sa `phase = agent.mode`, `stepId`, `stepName = agent.name`, `model` i `effort` agenta.
- Read korak: `afterPlan` logika (zaštićeni fajlovi, root mora ostati čist, pitanja). Kapija bez presude daje `stop`.
- Write korak: `afterDevelop` logika, ali pad provere ne daje `stop`, nego `checkOutput` ide sledećem koraku. Poruka commita: `agent: <task> (#id)` u prvom krugu, `agent: fixes after review <k>, ...` posle.
- Prvi write korak bez novog commita: kod taska `stop` sa "the agent did not change any file"; kod crona `no_work`.
- `<no_work>` u izlazu bilo kog koraka kod crona daje `no_work`.
- `postComment`: izlaz kao PM komentar preko `planComment` (samo kad `pmTaskId !== null`).
- `saveReport`: harness piše izlaz u `docs/reviews/run-<firstRunId>-step-<position>-loop-<round>.md` (fajl je u `.gitignore`).
- Kad workflow nema petlju, ili posle izlaza iz petlje, poslednja provera mora biti prošla; inače `stop` sa "the project check failed".

- [ ] **Step 1: Regresija.** Postojeći `runLane.test.ts` (650 redova) ostaje zelen bez promene asercija, uz podrazumevani workflow iz Task 1 u fixture-u. To je dokaz da migracija ne menja ponašanje. Jedine dozvoljene izmene: putanja izveštaja i to da reviewer više ne piše fajl sam.
- [ ] **Step 2: Novi testovi u `workflow.test.ts`** sa lažnim `runClaude` koji vraća zadate izlaze po koraku:
  - workflow bez petlje (samo Developer): jedan run, PR, nema review komentara;
  - petlja sa `maxLoops` 2 i dva NOT READY: `stop`, nema PR-a, 1 + 2*2 runova;
  - pad provere u krugu 1, pa READY u krugu 2: sledeći Developer prompt sadrži izlaz provere, PR se otvara;
  - kapija bez `<verdict>`: `stop`;
  - read korak koji ostavi izmenjen fajl: `stop`;
  - `<questions>` u drugom koraku: task blokiran, PM komentar sa pitanjima;
  - `saveReport` piše fajl sa izlazom kapije;
  - run redovi imaju `stepName` i model svog agenta.
- [ ] **Step 3:** Testovi padaju. **Step 4:** Implementiraj `runWorkflow` i prepiši `runLaneOnce` tako da posle pripreme grane zove `runWorkflow`, pa `publish` i `finalize` kao danas. **Step 5:** `pnpm -C app test` prolazi.
- [ ] **Step 6:** Commit `feat: run tasks through project workflows`.

### Task 6: Cron okidač, ledger i draft PR

**Files:**
- Create: `app/packages/harness/src/orchestrator/runSchedule.ts`
- Create: `app/packages/harness/src/scheduler/cronDue.ts`
- Modify: `app/packages/harness/src/orchestrator/scheduler.ts`
- Modify: `app/packages/harness/src/git/workspace.ts`
- Modify: `app/packages/harness/package.json` (dodaj `cron-parser`)
- Test: `cronDue.test.ts`, `runSchedule.test.ts`, `scheduler.test.ts`, `workspace.test.ts`

**Interfaces:**
- Produces:
  - `cronDue(expr: string, now: Date, lastFired: string | null, windowMs: number): Date | null` vraća poslednji termin `<= now` ako je noviji od `lastFired` i nije stariji od `windowMs`; za neispravan izraz baca grešku. `isValidCron(expr: string): boolean`.
  - `cronBranchName(workflowName: string, at: Date): string` = `agent/<slug>-<YYYYMMDD-HHmm>`
  - `openPullRequest(path, baseBranch, branch, title, body, draft = false)` dodaje `--draft`
  - `pullRequestState(path: string, url: string): Promise<'OPEN' | 'MERGED' | 'CLOSED'>` preko `gh pr view <url> --json state`
  - `runScheduleOnce(deps: Deps, lane: Lane, firedAt: Date): Promise<Run | null>`
  - `Scheduler.runNow(laneId: number): 'started' | 'busy' | 'missing'`

Pravila (iz spec-a):
- `tick()` za `source === 'cron'` zove `cronDue` sa `windowMs = 2 * intervalMs`; neispravan izraz se loguje i preskače. Termin se upisuje u `setLastCronFire` i kad se run preskoči, da se ne nadoknađuje.
- Pre runa: osveži `prState` za ledger unose sa `OPEN`; ako ijedan ostane `OPEN`, preskoči tiho. Preskoči i kad projekt ima aktivan run ili prljav root. Preskakanje se ne upisuje u `runs`, samo `console.log`.
- Run: grana `cronBranchName`, `runWorkflow` sa `source: 'cron'` i `pmTaskId: null`, posle `done` push i draft PR. Ishodi se upisuju u ledger: `pr`, `no_work`, `questions`, `not_ready`, `error`, sa `summary` od prvih 500 znakova izveštaja.
- Cron nikad ne zove `pm.moveTask`, `pm.addComment` ni `store.block`. Posle runa root se vraća na baznu granu kao kod taska.
- `limited` ishod postavlja `pausedUntil` kao danas.
- `recoverLostRuns` za run sa `pmTaskId === null` samo završava run kao `lost`.

- [ ] **Step 1: Testovi `cronDue`:** `'0 3 * * *'`, `now` 03:01, `lastFired` null daje 03:00; isto sa `lastFired` 03:00 daje null; `now` 03:05 sa prozorom 4 min daje null (propušten termin); `'*/1 * * * *'` dva ticka u istom minutu daju termin jednom; `'x'` baca.
- [ ] **Step 2: Testovi `runScheduleOnce`:** otvoren PR u ledgeru preskače run bez reda u `runs`; `MERGED` u ledgeru ne preskače; `<no_work>` upisuje `no_work` bez push-a; uspeh zove `openPullRequest` sa `draft = true` i upisuje `pr` sa URL-om i `prState: 'OPEN'`; prljav root preskače bez bloka; nijedan PM poziv u svim slučajevima.
- [ ] **Step 3: Testovi scheduler-a:** cron okidač i PM lane istog projekta u istom ticku: pokreće se samo jedan; `runNow` vraća `busy` dok projekt radi; restart sa running cron runom ne zove PM.
- [ ] **Step 4:** Testovi padaju. **Step 5:** Implementacija. **Step 6:** `pnpm -C app test` prolazi.
- [ ] **Step 7:** Commit `feat: cron triggers with ledger and draft pull requests`.

### Task 7: API za agente, workflowe, okidače i ledger

**Files:**
- Modify: `app/packages/harness/src/server/app.ts`
- Test: `app/packages/harness/src/server/app.test.ts`

**Interfaces:**
- Produces rute:
  - `GET/POST /api/agents`, `PUT/DELETE /api/agents/:id`
  - `GET /api/projects/:id/workflows`, `POST /api/workflows`, `PUT/DELETE /api/workflows/:id`
  - `/api/lanes` prihvata nova polja `Lane` iz Task 1
  - `GET /api/lanes/:id/ledger`, `POST /api/lanes/:id/run` (zove `Scheduler.runNow`, 202, 409 za `busy`, 404 za `missing`)

- [ ] **Step 1: Testovi:** neispravan model, effort ili mode daje 400; workflow koji ne prođe `validateWorkflow` daje 400 sa porukom; brisanje agenta koji koristi neki korak daje 409; brisanje workflowa koji koristi lane daje 409; cron lane sa neispravnim izrazom ili bez `cronInstructions` daje 400; pm_list lane bez `pmTaskListId` daje 400; lane čiji workflow pripada drugom projektu daje 400.
- [ ] **Step 2:** Testovi padaju. **Step 3:** Implementacija. **Step 4:** Testovi prolaze.
- [ ] **Step 5:** Commit `feat: api for agents, workflows, triggers and ledger`.

### Task 8: Monitor

**Files:**
- Create: `app/packages/monitor/src/pages/AgentsPage.tsx`, `app/packages/monitor/src/pages/ProjectWorkflows.tsx`, `app/packages/monitor/src/lib/workflowEdit.ts`
- Modify: `app/packages/monitor/src/App.tsx`, `app/packages/monitor/src/pages/ProjectPage.tsx`, `app/packages/monitor/src/lib/api.ts`, `app/packages/monitor/src/pages/RunPage.tsx`, `app/packages/monitor/src/pages/RunsPage.tsx`, `app/packages/monitor/src/components/AgentListForm.tsx`, `app/packages/monitor/src/components/AgentFields.tsx`
- Test: `app/packages/monitor/src/lib/workflowEdit.test.ts`

**Interfaces:**
- Produces (`workflowEdit.ts`, čiste funkcije nad nizom koraka): `moveStep(steps, index, dir: -1 | 1)`, `addStep(steps, agentId)`, `removeStep(steps, index)`, `toggleLoop(steps, index)` (drži petlju neprekinutom: uključenje proširuje blok do indeksa, isključenje skraćuje blok), `setGate(steps, index)` (skida kapiju sa ostalih); svaka vraća novi niz sa `position` 0..n-1.

- [ ] **Step 1: Testovi `workflowEdit`:** pomeranje prvog gore ne menja niz; `toggleLoop` na koraku iza petlje proširuje blok; `setGate` ostavlja tačno jednu kapiju; `removeStep` kapije ostavlja petlju bez kapije (validaciju radi server).
- [ ] **Step 2:** Test pada. **Step 3:** Implementacija i UI:
  - `/agents`: tabela (ime, model, effort, skill, režim) i modal forma sa textarea za uputstvo; ruta u `App.tsx` i link u navigaciji.
  - Tab "Workflows" u `ProjectPage.tsx`: lista workflowa, editor koraka (select agenta, strelice, checkbox petlja, radio kapija, checkboxovi objave, `maxLoops`), greška servera prikazana iznad dugmeta Sačuvaj.
  - Okidači u istom tabu: forma lanea dobija izvor (PM lista ili cron), workflow, cron izraz i uputstvo; polja model i effort nestaju iz `AgentFields`. Za cron lane: dugme "Pokreni sad" i tabela ledgera.
  - `RunPage` i `RunsPage` prikazuju `stepName` kad postoji, inače fazu.
- [ ] **Step 4:** `pnpm -C app test` i `pnpm -C app build` prolaze.
- [ ] **Step 5:** Commit `feat(monitor): agents page and project workflows tab`.

### Task 9: Dokumentacija, puštanje i prvi cron agent

**Files:**
- Modify: `.project_docs/modules/run-lifecycle.md`, `scheduler.md`, `claude-runner.md`, `server.md`, `monitor.md`
- Modify: `CLAUDE.md` (pravilo o toku taska: "tok je workflow projekta, podrazumevani je plan pa do 3 ciklusa")

- [ ] **Step 1:** Ažuriraj stranice prema kodu iz Task 1 do 8. Proveri crtice: `ugrep -c -P '[\x{2013}\x{2014}]'` na svakom izmenjenom fajlu daje 0.
- [ ] **Step 2:** Napravi rezervnu kopiju `data/harness.db` u `data/harness.db.bak-2026-12-10` pre prvog pokretanja nove verzije.
- [ ] **Step 3:** `scripts/app-manager.sh restart`, pa `status` je `active`; u monitoru se vide 3 agenta i podrazumevani workflow za svaki projekt.
- [ ] **Step 4:** Commit `docs: agents and workflows`.
- [ ] **Step 5 (Human, kroz UI):** napravi agenta "Test gap sweeper" (`write`, `sonnet`, uputstvo: izaberi jedan modul bez testova, dodaj testove, ne menjaj produkcijski kod, ako nema takvog modula vrati `<no_work>`), workflow sa tim jednim korakom i cron okidač na agent-harness projektu; pokreni ga dugmetom "Pokreni sad" i zajedno pregledamo draft PR.
