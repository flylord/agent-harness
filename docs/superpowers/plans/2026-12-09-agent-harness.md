# Agent harness: plan implementacije

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lokalni servis koji iz PM agent lista uzima taskove, izvršava ih preko `claude -p` na Max pretplati u worktree-u, i prikazuje sve u lokalnom GUI.

**Architecture:** Node proces (`packages/harness`) drži scheduler, runner, PM klijent i HTTP API sa SSE, stanje u SQLite (`node:sqlite`). React GUI (`packages/monitor`) je statički build koji harness servira. Sve spoljne zavisnosti (PM, `claude`, git, sat) idu kroz interfejse, pa se orkestracija testira sa lažnim implementacijama.

**Tech Stack:** Node 26.13, pnpm 12, TypeScript, `node:sqlite` (SQLite 3.54), `@modelcontextprotocol/sdk`, Fastify, Vitest; GUI: React, Vite, Tailwind, TanStack Query.

**Spec:** `docs/superpowers/specs/2026-12-09-agent-harness-design.md`

## Global Constraints

- Samo Claude Code CLI; nikad API ključ: `ANTHROPIC_API_KEY` i `ANTHROPIC_AUTH_TOKEN` se brišu iz okruženja deteta.
- Bez `--bare`.
- Modeli: `opus`, `sonnet`, `haiku`. Effort: `low`, `medium`, `high`, `xhigh`, `max`.
- Timeout runa: 45 min. Polling: 120 s. Gašenje: SIGTERM, pa SIGKILL posle 5000 ms.
- Grana po tasku: `agent/task-<pmTaskId>`. Worktree: `<repo>/.agent-worktrees/task-<pmTaskId>`.
- U PM harness samo premešta taskove i dodaje jedan komentar po runu.
- Server sluša samo na `127.0.0.1`, port iz configa (podrazumevano 4780).
- Podaci samo u `data/` (gitignored). Bez Dockera.
- Bez komentara u kodu osim kad je neophodan, jedna linija. Bez crtica kao interpunkcije u bilo kom tekstu.
- Agent nikad ne commituje, ne pushuje i ne koristi SSH; harness nikad ne pushuje. (Zamenjeno specom `2026-12-09-branch-review-cycles-design.md`: agent commituje na grani taska, harness pushuje tu granu i otvara PR.)

## Review Focus

- Restart harnessa dok run traje: run postaje `lost`, task se vraća u agent listu sa komentarom i blokadom (Task 10).
- PM nedostupan ili MCP vrati grešku usred runa: run se završava kao `failed` lokalno, greška se loguje, sledeći poll pokušava upis u PM ponovo (Task 9).
- Agent ne promeni nijedan fajl: nema commita, task ide u agent listu kao neuspeh "bez izmena" (Task 9).
- Task je u međuvremenu ručno pomeren iz agent liste: pre početka se `get_task` ponovo čita i run se ne pokreće ako `taskListId` nije lista linije (Task 9).
- Worktree ili grana već postoje od ranijeg runa: koristi se postojeća grana, ne pada (Task 7).

---

### Task 1: Workspace, git i deljeni tipovi

**Files:**
- Create: `.gitignore` (`data/`, `node_modules/`, `dist/`, `.agent-worktrees/`), `CLAUDE.md`, `app/package.json`, `app/pnpm-workspace.yaml`, `app/tsconfig.base.json`, `app/.nvmrc` (`26`)
- Create: `app/packages/shared/src/types.ts`, `app/packages/shared/package.json`
- Test: `app/packages/shared/src/types.test.ts`

**Interfaces:**
- Produces:
  - `type Model = 'opus' | 'sonnet' | 'haiku'`; `type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'`
  - `type RunStatus = 'running' | 'succeeded' | 'failed' | 'canceled' | 'lost' | 'limited'`
  - `interface Project { pmProjectId: number; name: string; repoPath: string; baseBranch: string; checkCommand: string | null; inProgressListName: string; inReviewListName: string }`
  - `interface Lane { id: number; pmProjectId: number; pmTaskListId: number; name: string; model: Model; effort: Effort; enabled: boolean }`
  - `interface Run { id: number; laneId: number; pmTaskId: number; taskName: string; model: Model; effort: Effort; status: RunStatus; startedAt: string; finishedAt: string | null; error: string | null; branch: string; worktreePath: string; costUsd: number | null }`
  - `interface RunEvent { runId: number; seq: number; ts: string; kind: 'system' | 'assistant' | 'tool_use' | 'tool_result' | 'result' | 'rate_limit' | 'harness' | 'stderr'; text: string; raw: unknown }`
  - `const MODELS`, `const EFFORTS` kao nizovi; `isModel(x: unknown): x is Model`, `isEffort(x: unknown): x is Effort`

- [ ] **Step 1:** `git init` u `~/projects/agent-harness`, napravi fajlove workspace-a. `CLAUDE.md` kratko: šta je projekat, gde su spec, plan i istraživanja, komande iz Task 13.
- [ ] **Step 2: Test** `isModel('opus') === true`, `isModel('fable') === false`, `isEffort('xhigh') === true`, `isEffort('extreme') === false`.
- [ ] **Step 3:** `pnpm -C app vitest run packages/shared` → FAIL, pa implementacija, pa PASS.
- [ ] **Step 4:** Commit `feat: workspace and shared types`.

### Task 2: Config i SQLite skladište

**Files:**
- Create: `app/packages/harness/src/config.ts`, `app/packages/harness/src/db/schema.ts`, `app/packages/harness/src/db/store.ts`
- Test: `app/packages/harness/src/db/store.test.ts`, `app/packages/harness/src/config.test.ts`

**Interfaces:**
- Consumes: tipovi iz Task 1.
- Produces:
  - `interface HarnessConfig { pmUrl: string; pmToken: string; port: number; dataDir: string; claudeBin: string }`; `loadConfig(dataDir: string): HarnessConfig` čita `data/config.json`, podrazumevano `port 4780`, `claudeBin 'claude'`; baca grešku sa imenom polja ako `pmUrl` ili `pmToken` fali.
  - `openStore(path: string): Store` (`':memory:'` u testovima), migracije idempotentne.
  - `Store` metode: `upsertProject(p: Project)`, `listProjects(): Project[]`, `getProject(id): Project | null`, `saveLane(l: Omit<Lane,'id'> & {id?: number}): Lane`, `listLanes(): Lane[]`, `deleteLane(id)`, `createRun(r: Omit<Run,'id'|'finishedAt'|'error'|'costUsd'|'status'>): Run` (status `running`), `finishRun(id, status: RunStatus, error: string | null, costUsd: number | null)`, `getRun(id)`, `listRuns(limit: number): Run[]`, `runningRunForLane(laneId): Run | null`, `runningRuns(): Run[]`, `appendEvent(e: Omit<RunEvent,'seq'>): RunEvent` (seq raste po runu od 1), `eventsAfter(runId, seq): RunEvent[]`, `requestCancel(runId)`, `isCancelRequested(runId): boolean`, `block(pmTaskId, runId, reason)`, `unblock(pmTaskId)`, `blockedTaskIds(): Set<number>`, `listBlocks()`, `getSetting<T>(key, fallback: T): T`, `setSetting(key, value: unknown)`.
  - Ključevi podešavanja: `enabled` (boolean, podrazumevano `false`), `workingHours` (`{start:'HH:MM', end:'HH:MM'} | null`), `pausedUntil` (Unix sekunde ili `null`).

- [ ] **Step 1: Testovi:** run lifecycle (create, `runningRunForLane` vraća run, `finishRun` ga skida); `appendEvent` daje seq 1, 2, 3 i `eventsAfter(id, 1)` vraća 2 događaja; `block` pa `blockedTaskIds()` sadrži id, `unblock` ga skida; `getSetting('enabled', false) === false` pre upisa; `loadConfig` baca grešku koja sadrži `pmToken` kad ga nema.
- [ ] **Step 2:** FAIL, implementacija sa `DatabaseSync`, `PRAGMA journal_mode=WAL`, PASS.
- [ ] **Step 3:** Commit `feat: config and sqlite store`.

### Task 3: PM klijent

**Files:**
- Create: `app/packages/harness/src/pm/client.ts`, `app/packages/harness/src/pm/mcpClient.ts`, `app/packages/harness/src/pm/fakeClient.ts`
- Test: `app/packages/harness/src/pm/mcpClient.test.ts`

**Interfaces:**
- Produces:
  - `interface PmTaskList { id: number; name: string; finishedTask: boolean; tasks: { id: number; name: string; position: number }[] }`
  - `interface PmTask { id: number; name: string; description: string | null; taskListId: number; projectId: number; predecessorIds: number[]; isFinished: boolean }`
  - `interface PmComment { author: string; content: string; createdAt: string }`
  - `interface PmClient { listProjects(): Promise<{id: number; name: string}[]>; listTaskLists(projectId: number): Promise<PmTaskList[]>; getTask(id: number): Promise<PmTask>; listComments(taskId: number): Promise<PmComment[]>; moveTask(taskId: number, listId: number): Promise<void>; addComment(taskId: number, content: string): Promise<void> }`
  - `createMcpPmClient(url: string, token: string): PmClient` preko `StreamableHTTPClientTransport` sa headerom `Authorization: Bearer <token>`; MCP alati `list_projects`, `list_task_lists`, `get_task`, `list_comments`, `move_task` (argumenti `{id: listId, taskId}`), `add_comment` (`{taskId, content}`, sadržaj skraćen na 5000 znakova).
  - `FakePmClient implements PmClient` sa javnim nizom `calls` za proveru u testovima.

- [ ] **Step 1: Testovi** sa lažnim MCP transportom: `getTask` mapira JSON iz `get_task` (primer task 390 iz PM) u `PmTask`; `moveTask(5, 9)` šalje `{id: 9, taskId: 5}`; `addComment` sa 6000 znakova šalje tačno 5000; MCP greška (`isError: true`) postaje `Error` sa tekstom alata.
- [ ] **Step 2:** FAIL, implementacija, PASS.
- [ ] **Step 3: Ručna provera** (ne ulazi u CI): `pnpm -C app tsx packages/harness/src/pm/smoke.ts` ispisuje broj projekata sa pravog PM, samo čitanje. Očekivano: broj veći od 0.
- [ ] **Step 4:** Commit `feat: pm mcp client`.

### Task 4: Izbor sledećeg taska

**Files:**
- Create: `app/packages/harness/src/scheduler/pickTask.ts`
- Test: `app/packages/harness/src/scheduler/pickTask.test.ts`

**Interfaces:**
- Consumes: `PmClient`, `PmTaskList`, `PmTask`.
- Produces: `pickTask(pm: PmClient, lane: Lane, blocked: Set<number>, busyTaskIds: Set<number>): Promise<PmTask | null>`. Uzima taskove iz liste `lane.pmTaskListId` po `position`, preskače blokirane i one koje već radi neka linija, za svaki kandidat čita `getTask` i vraća prvi čiji su svi `predecessorIds` `isFinished`.

- [ ] **Step 1: Testovi:** vraća task sa najmanjim `position`; preskače blokiran; preskače task čiji prethodnik nije završen i vraća sledeći; vraća `null` za praznu listu; ne čita `getTask` za blokirane.
- [ ] **Step 2:** FAIL, implementacija, PASS, commit `feat: task picker with dependencies`.

### Task 5: Parsiranje stream-json izlaza

**Files:**
- Create: `app/packages/harness/src/runner/parseClaude.ts`
- Test: `app/packages/harness/src/runner/parseClaude.test.ts`, fixture `app/packages/harness/test/fixtures/claude-ok.jsonl` (iz živog testa: `system/init`, `rate_limit_event`, `assistant`, `result/success`)

**Interfaces:**
- Produces:
  - `parseLine(line: string): ParsedEvent | null` gde je `ParsedEvent = { kind: RunEvent['kind']; text: string; raw: unknown }`. Tekst: za `assistant` spojeni tekst blokova, za `tool_use` ime alata i skraćen input (300 znakova), za `result` polje `result` ili `errors`.
  - `interface Outcome { status: 'succeeded' | 'failed' | 'limited'; error: string | null; costUsd: number | null; resetsAt: number | null; sessionId: string | null }`
  - `class OutcomeTracker { push(raw: unknown): void; finish(exitCode: number | null, timedOut: boolean, canceled: boolean): Outcome }`. Pravila: `rate_limit_event` sa `rate_limit_info.status === 'rejected'` daje `limited` i `resetsAt`; uspeh samo ako exit 0, postoji `result` i `is_error !== true`; timeout daje `failed` sa `error 'timeout 45 min'`; `canceled` ima prednost nad svim.

- [ ] **Step 1: Testovi:** fixture daje `succeeded` i `costUsd` iz `total_cost_usd`; `result` sa `is_error: true` i exit 0 daje `failed`; exit 1 bez `result` daje `failed`; `rate_limit_event` sa `status: 'rejected', resetsAt: 1796786400` daje `limited` i `resetsAt 1796786400`; `status: 'allowed'` ne menja ishod; neispravan JSON red daje `null` bez izuzetka; `result` pa još jedan `system` red i dalje daje `succeeded`.
- [ ] **Step 2:** FAIL, implementacija, PASS, commit `feat: claude stream parser and outcome`.

### Task 6: Pokretanje `claude` procesa

**Files:**
- Create: `app/packages/harness/src/runner/claudeArgs.ts`, `app/packages/harness/src/runner/spawnClaude.ts`
- Test: `app/packages/harness/src/runner/spawnClaude.test.ts`, lažni CLI `app/packages/harness/test/fake-claude.mjs` (čita `FAKE_MODE`: `ok`, `error`, `hang`, `limit`, i ispisuje JSON redove)

**Interfaces:**
- Consumes: `parseLine`, `OutcomeTracker`.
- Produces:
  - `buildClaudeArgs(o: { model: Model; effort: Effort; prompt: string; mcpConfigPath: string; systemAppend: string }): string[]` vraća tačno: `['-p', '--output-format', 'stream-json', '--verbose', '--model', model, '--effort', effort, '--permission-mode', 'acceptEdits', '--allowedTools', 'Bash,Read,Edit,Write,Glob,Grep,mcp__pm__get_task,mcp__pm__list_comments,mcp__pm__read_project_document,mcp__pm__list_project_documents,mcp__pm__search_project_knowledge', '--disallowedTools', 'Bash(git commit:*),Bash(git push:*),Bash(ssh:*),Bash(scp:*),Bash(rsync:*)', '--mcp-config', mcpConfigPath, '--strict-mcp-config', '--append-system-prompt', systemAppend, '--', prompt]`.
  - `childEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv` bez `ANTHROPIC_API_KEY` i `ANTHROPIC_AUTH_TOKEN`.
  - `writeMcpConfig(dir: string, pmUrl: string, pmToken: string): string` piše `{"mcpServers":{"pm":{"type":"http","url":...,"headers":{"Authorization":"Bearer ..."}}}}` sa dozvolom `0600`, vraća putanju.
  - `runClaude(o: { bin: string; cwd: string; args: string[]; timeoutMs: number; onEvent: (e: ParsedEvent) => void; shouldCancel: () => boolean }): Promise<Outcome>`; `spawn` sa `detached: true`, stdout čitan po redovima, stderr ide kao `kind 'stderr'`; `shouldCancel` se proverava svakih 1000 ms; gašenje je `process.kill(-pid, 'SIGTERM')`, pa posle 5000 ms `SIGKILL`.

- [ ] **Step 1: Testovi:** `buildClaudeArgs` ne sadrži `--bare` i poslednji element je prompt; `childEnv({ANTHROPIC_API_KEY:'x', PATH:'/bin'})` ima samo `PATH`; `writeMcpConfig` fajl ima mode `0o600`; lažni CLI `ok` daje `succeeded` i bar jedan `onEvent`; `hang` sa `timeoutMs 500` daje `failed` sa `timeout` i proces više ne postoji (`process.kill(pid, 0)` baca); `shouldCancel` koji vrati `true` daje `canceled`; `limit` daje `limited`.
- [ ] **Step 2:** FAIL, implementacija, PASS, commit `feat: claude process runner`.

### Task 7: Git worktree, provera i commit

**Files:**
- Create: `app/packages/harness/src/git/workspace.ts`
- Test: `app/packages/harness/src/git/workspace.test.ts` (privremeni repo u `os.tmpdir()`)

**Interfaces:**
- Produces:
  - `prepareWorktree(repoPath: string, baseBranch: string, pmTaskId: number): Promise<{ path: string; branch: string }>`; ako grana postoji, worktree se pravi na njoj; ako worktree postoji, vraća ga; `.agent-worktrees/` se dodaje u `.git/info/exclude` repoa, ne u njegov `.gitignore`.
  - `hasChanges(path: string): Promise<boolean>` (`git status --porcelain`).
  - `runCheck(path: string, command: string | null, timeoutMs: number): Promise<{ ok: boolean; output: string }>`; `null` daje `{ ok: true, output: 'bez provere' }`; izlaz skraćen na poslednjih 4000 znakova.
  - `commitAll(path: string, message: string): Promise<string>` vraća hash; autor iz git configa repoa.

- [ ] **Step 1: Testovi:** novi task daje granu `agent/task-7` i putanju `<repo>/.agent-worktrees/task-7`; drugi poziv za isti task ne baca; `hasChanges` false pa true posle upisa fajla; `runCheck(p, 'exit 3', ...)` daje `ok false`; `commitAll` vraća hash i `hasChanges` je false posle.
- [ ] **Step 2:** FAIL, implementacija (`execFile('git', ...)`, provera kroz `bash -lc`), PASS, commit `feat: git worktree workspace`.

### Task 8: Prompt

**Files:**
- Create: `app/packages/harness/src/runner/prompt.ts`
- Test: `app/packages/harness/src/runner/prompt.test.ts`

**Interfaces:**
- Produces: `buildPrompt(task: PmTask, comments: PmComment[], project: Project): string` i `SYSTEM_APPEND: string`.
- Prompt sadrži: naslov, ID taska, projekat, ceo opis, komentare (najnoviji poslednji), granu i rečenicu da PM dokumenti mogu da se čitaju preko `pm` MCP alata.
- `SYSTEM_APPEND` sadrži tačno ova pravila: radiš bez nadzora i niko neće odgovoriti na pitanja; izaberi najrazumnije tumačenje i na kraju navedi pretpostavke; ne staj ranije i ne izmišljaj budžet vremena ili tokena; ne commituj, ne pushuj i ne koristi SSH, harness commituje; ne menjaj ništa van radnog direktorijuma; na kraju napiši kratak izveštaj šta je urađeno, kako je provereno i šta nije urađeno.

- [ ] **Step 1: Testovi:** prompt sadrži opis taska 390 doslovno; komentari su u hronološkom redu; `SYSTEM_APPEND` sadrži `ne commituj` i ne sadrži znakove U+2013 i U+2014.
- [ ] **Step 2:** FAIL, implementacija, PASS, commit `feat: agent prompt`.

### Task 9: Izvršavanje jednog runa na liniji

**Files:**
- Create: `app/packages/harness/src/orchestrator/runLane.ts`, `app/packages/harness/src/orchestrator/comments.ts`
- Test: `app/packages/harness/src/orchestrator/runLane.test.ts`

**Interfaces:**
- Consumes: `Store`, `PmClient`, `pickTask`, `prepareWorktree`, `hasChanges`, `runCheck`, `commitAll`, `buildPrompt`, `buildClaudeArgs`, `runClaude`.
- Produces:
  - `interface Deps { store: Store; pm: PmClient; runClaude: typeof runClaude; git: { prepareWorktree; hasChanges; runCheck; commitAll }; config: HarnessConfig; now: () => Date; onEvent: (e: RunEvent) => void }`
  - `runLaneOnce(deps: Deps, lane: Lane, busyTaskIds: Set<number>): Promise<Run | null>`
  - `resolveStatusLists(lists: PmTaskList[], project: Project): { inProgress: number; inReview: number }`, baca grešku sa imenom liste koja ne postoji.
  - `comments.ts`: `successComment(run, commitHash, checkOutput, agentReport)`, `failureComment(run, reason, checkOutput)`, `limitComment(resetsAt)`; svi na srpskom, bez crtica.

Redosled u `runLaneOnce`: `pickTask`; ponovo `getTask` i odustani ako `taskListId !== lane.pmTaskListId`; `resolveStatusLists`; `moveTask` u In Progress; `prepareWorktree`; `createRun`; `runClaude` (događaji idu u `appendEvent` i `onEvent`); zatim:
- `succeeded` i `hasChanges` i `runCheck.ok`: `commitAll` sa porukom `agent: <naslov taska> (#<id>)`, `moveTask` u In Review, `successComment`, `finishRun('succeeded')`.
- `succeeded` bez izmena: neuspeh sa razlogom `agent nije promenio nijedan fajl`.
- `succeeded` i provera pada: neuspeh sa izlazom provere; worktree ostaje.
- `failed`: `moveTask` nazad u `lane.pmTaskListId`, `failureComment`, `block`, `finishRun('failed')`.
- `limited`: `moveTask` nazad, `limitComment`, bez blokade, `setSetting('pausedUntil', resetsAt)`, `finishRun('limited')`.
- `canceled`: `moveTask` nazad, komentar "zaustavljeno ručno", `block`, `finishRun('canceled')`.
- Greška PM poziva posle završetka agenta: `finishRun` se ipak upisuje, greška ide u `error` i `appendEvent` sa `kind 'harness'`.

- [ ] **Step 1: Testovi** sa `FakePmClient`, lažnim `runClaude` i lažnim git: po jedan test za svaku granu iznad, sa proverom tačnih `calls` ka PM (npr. uspeh: `moveTask(task, inProgress)`, `moveTask(task, inReview)`, `addComment` jednom); task pomeren pre početka ne pravi run; lista "In Review" ne postoji daje grešku bez `moveTask`.
- [ ] **Step 2:** FAIL, implementacija, PASS, commit `feat: lane run orchestration`.

### Task 10: Scheduler, uključivanje i oporavak posle restarta

**Files:**
- Create: `app/packages/harness/src/orchestrator/scheduler.ts`
- Test: `app/packages/harness/src/orchestrator/scheduler.test.ts`

**Interfaces:**
- Consumes: `runLaneOnce`, `Store`.
- Produces:
  - `isActive(store: Store, now: Date): boolean`: `enabled`, unutar `workingHours` (lokalno vreme, `end` posle ponoći je dozvoljen) i `pausedUntil` prošao.
  - `recoverLostRuns(deps: Deps): Promise<number>`: svaki `running` run iz baze postaje `lost`, task ide nazad u agent listu sa komentarom i blokadom; vraća broj.
  - `class Scheduler { constructor(deps: Deps, intervalMs = 120000); start(): void; stop(): Promise<void>; tick(): Promise<void> }`; `tick` za svaku omogućenu liniju bez aktivnog runa pokreće `runLaneOnce` bez čekanja; jedna linija nikad dva runa; greška jedne linije ne zaustavlja druge.

- [ ] **Step 1: Testovi:** `enabled false` daje neaktivno; radno vreme `08:00` do `20:00` u 21:00 neaktivno; `22:00` do `06:00` u 23:00 aktivno; `pausedUntil` u budućnosti neaktivno; `tick` dva puta zaredom dok run traje pokreće samo jedan run; `recoverLostRuns` sa jednim `running` runom vraća 1 i blokira task.
- [ ] **Step 2:** FAIL, implementacija, PASS, commit `feat: scheduler and recovery`.

### Task 11: HTTP API i SSE

**Files:**
- Create: `app/packages/harness/src/server/app.ts`, `app/packages/harness/src/main.ts`
- Test: `app/packages/harness/src/server/app.test.ts` (Fastify `inject`)

**Interfaces:**
- Consumes: `Store`, `PmClient`, `Scheduler`, događaji iz `onEvent`.
- Produces: `buildServer(deps: { store; pm; scheduler; events: EventEmitter; staticDir: string | null }): FastifyInstance` sa rutama:
  - `GET /api/runs?limit=100`, `GET /api/runs/:id`, `POST /api/runs/:id/stop` (`requestCancel`)
  - `GET /api/runs/:id/events` SSE: šalje `eventsAfter(id, Last-Event-ID ili 0)`, zatim nove događaje; `id:` polje je `seq`; zatvara se kad run završi.
  - `GET/PUT /api/projects`, `GET/POST/PUT/DELETE /api/lanes` (validacija sa `isModel` i `isEffort`, 400 sa porukom)
  - `GET /api/pm/projects`, `GET /api/pm/projects/:id/lists` (prosleđuje PM, za izbor u GUI)
  - `GET/PUT /api/settings` (`enabled`, `workingHours`, `pausedUntil` samo za čitanje)
  - `GET /api/blocks`, `DELETE /api/blocks/:pmTaskId`
  - statički GUI iz `staticDir`.
- `main.ts`: `loadConfig('<repo>/data')`, `openStore('data/harness.db')`, `createMcpPmClient`, `recoverLostRuns`, `Scheduler.start`, `listen({ host: '127.0.0.1', port })`; SIGTERM zaustavlja scheduler i čeka aktivne runove najviše 10 s, pa ih gasi.

- [ ] **Step 1: Testovi:** `POST /api/lanes` sa `model 'fable'` daje 400; validna linija se vraća u `GET`; SSE sa `Last-Event-ID: 2` vraća prvo događaj seq 3; `POST stop` postavlja `isCancelRequested`; `DELETE /api/blocks/7` skida blokadu.
- [ ] **Step 2:** FAIL, implementacija, PASS, commit `feat: http api and sse`.

### Task 12: Monitor GUI

**Files:**
- Create: `app/packages/monitor/` (Vite, React, Tailwind, TanStack Query): `src/pages/RunsPage.tsx`, `src/pages/RunPage.tsx`, `src/pages/LanesPage.tsx`, `src/pages/ProjectsPage.tsx`, `src/pages/SettingsPage.tsx`, `src/lib/api.ts`, `src/lib/useRunEvents.ts`
- Test: `app/packages/monitor/src/lib/useRunEvents.test.ts`

**Interfaces:**
- Consumes: rute iz Task 11, tipovi iz `shared`.
- Produces: build u `app/packages/monitor/dist`, koji harness servira.
- Stranice:
  - **Runovi:** tabela (task sa linkom ka PM, linija, model i effort, start, trajanje uživo, status), osvežava se na 5 s, aktivni na vrhu.
  - **Run:** live log preko `EventSource`, boje po `kind`, dugme Stop dok je `running`, putanja worktree-a i grana.
  - **Linije:** izbor projekta i agent liste iz PM, model, effort, uključeno.
  - **Projekti:** putanja repoa, osnovna grana, komanda provere, imena lista In Progress i In Review.
  - **Podešavanja:** glavni prekidač, radno vreme, `pausedUntil` prikazan kao lokalno vreme, blokirani taskovi sa dugmetom "Pusti".
- Tekst u GUI na srpskom, bez crtica.

- [ ] **Step 1: Test** `useRunEvents` sa lažnim `EventSource`: događaji se dodaju po `seq` bez duplikata posle ponovnog povezivanja.
- [ ] **Step 2:** FAIL, implementacija, PASS.
- [ ] **Step 3: Ručna provera:** `pnpm -C app dev`, otvoriti `http://127.0.0.1:4780`, napraviti liniju i videti PM liste u izboru.
- [ ] **Step 4:** Commit `feat: monitor gui`.

### Task 13: Pokretanje kao servis i prvi pravi run

**Files:**
- Create: `scripts/app-manager.sh` (`start`, `stop`, `status`, `logs`, `build`), `scripts/agent-harness.service` (systemd user unit: `ExecStart` sa apsolutnom putanjom do Node 26 iz nvm, `WorkingDirectory=%h/projects/agent-harness`, `Restart=on-failure`, `KillMode=mixed`, `TimeoutStopSec=20`), `data/config.example.json` (bez tokena, van `data/` kao `config.example.json` u korenu)
- Modify: `CLAUDE.md` (komande)

- [ ] **Step 1:** `scripts/app-manager.sh build` pa `start`; očekivano: `systemctl --user is-active agent-harness` daje `active`, a `curl -s 127.0.0.1:4780/api/settings` vraća `{"enabled":false,...}`.
- [ ] **Step 2: Prvi pravi run, zajedno sa Human:** Human pravi u test projektu u PM listu "Agent: test" i jedan mali task (npr. dodaj fajl `HELLO.md`); u GUI podešava projekat i liniju `haiku`/`low`, uključuje harness. Očekivano: task prelazi u In Progress pa In Review, komentar u PM, commit na grani `agent/task-<id>`, run `succeeded` u GUI sa logom.
- [ ] **Step 3:** Commit `chore: service scripts`.
