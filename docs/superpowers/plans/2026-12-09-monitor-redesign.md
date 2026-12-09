# Novi monitor UI: plan implementacije

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Monitor koji sam objašnjava šta agent radi, zašto stoji i kako se podešava: početna sa statusom i karticama projekata, strana projekta sa tablom, čarobnjak u 3 koraka.

**Architecture:** Samo `app/packages/monitor`. Sva logika (status agenta, razvrstavanje taskova u kolone, projekat bloka) su čiste funkcije u `src/lib/` sa unit testovima; stranice ih samo prikazuju. Server se ne menja.

**Tech Stack:** React 19, React Router 7, React Query 5, Tailwind 4, Headless UI (`Select`), vitest.

**Spec:** `docs/superpowers/specs/2026-12-09-monitor-redesign-design.md`

## Global Constraints

- Sav tekst u UI-ju na srpskom (latinica). Reči "linija", "lane" i "harness" se ne pojavljuju u UI-ju; koristi "lista za agenta" i "agent".
- Nijedan dash kao interpunkcija u UI tekstu (U+2013, U+2014, razmaknuti crtica). Provera: `ugrep -rn -P '[\x{2013}\x{2014}]' app/packages/monitor/src` mora vratiti ništa.
- Svako polje forme ima rečenicu pomoći ispod (tekstovi iz spec-a, doslovno).
- Svaki prazan ekran ili kolona ima rečenicu šta uraditi.
- `pausedUntil` je u Unix sekundama.
- Bez komentara u kodu, osim jedne linije kad je neophodno.
- Bez novih npm zavisnosti.
- Posle svakog taska: `pnpm -C app test`, a kad je dirnut monitor i `pnpm -C app build`, pa `scripts/app-manager.sh restart` i `scripts/app-manager.sh status`.
- Commit na `master`, bez grana.

## Review Focus

1. PM nedostupan (`/api/pm/projects/:id/lists` vraća 502): tabla prikazuje grešku, ne prazne kolone sa tekstom "prebaci task". Test u Task 2 (`classifyBoard` se ne poziva bez lista; strana prikazuje `ErrorText`), provera ručno u Task 6.
2. Radno vreme preko ponoći (`22:00` do `06:00`) i `start == end`: status mora biti tačan. Testovi u Task 1.
3. Task koji je istovremeno blokiran i stoji u listi za agenta: samo u Blokirano. Test u Task 2.
4. Postoji lista za agenta ali je isključena: status kaže da nema uključene liste, ne "Spreman". Test u Task 1.
5. Blok čija je linija obrisana: ne nestaje, vidi se na Podešavanjima. Test u Task 2 (`projectOfBlock` vraća `null`).

---

### Task 1: Status agenta

**Files:**
- Create: `app/packages/monitor/src/lib/agentStatus.ts`
- Test: `app/packages/monitor/src/lib/agentStatus.test.ts`

**Interfaces:**
- Consumes: `Settings` iz `src/lib/api.ts`, `Lane`, `Run` iz `@harness/shared`.
- Produces:
  ```ts
  export type AgentStatus =
    | { kind: 'disabled' }
    | { kind: 'noLanes' }
    | { kind: 'paused'; until: Date }
    | { kind: 'offHours'; start: string; end: string; resumesAt: string }
    | { kind: 'working'; runs: Run[] }
    | { kind: 'ready' };
  export function agentStatus(settings: Settings, lanes: Lane[], runs: Run[], now: Date): AgentStatus;
  export function inWorkingHours(hours: { start: string; end: string } | null, now: Date): boolean;
  ```
  Redosled provere tačno kao tabela u spec-u: disabled, noLanes (nema `lane.enabled`), paused (`pausedUntil * 1000 > now`), offHours (`resumesAt = start`), working (runovi sa `status === 'running'`), ready. `inWorkingHours` ponavlja `isActive` iz `harness/src/orchestrator/scheduler.ts:18-24`.

- [ ] **Step 1: Write the failing tests** u `agentStatus.test.ts`:
  - `disabled wins over everything`: `enabled:false` sa lanes i running runom daje `{kind:'disabled'}`.
  - `noLanes when only disabled lanes`: jedna lane `enabled:false` daje `noLanes`.
  - `paused uses seconds`: `pausedUntil = now/1000 + 60` daje `paused` sa `until.getTime() === pausedUntil*1000`; `pausedUntil = now/1000 - 1` ne daje `paused`.
  - `offHours across midnight`: hours `22:00`..`06:00`, now 12:00 daje `offHours` sa `resumesAt:'22:00'`; now 23:00 i 05:59 nisu `offHours`.
  - `start equal end means always`: `09:00`..`09:00` nikad `offHours`.
  - `working lists running runs`; `ready otherwise`.
- [ ] **Step 2:** `pnpm -C app test agentStatus` → FAIL (modul ne postoji).
- [ ] **Step 3:** Implementirati `agentStatus` i `inWorkingHours`.
- [ ] **Step 4:** `pnpm -C app test agentStatus` → PASS.
- [ ] **Step 5:** `git add app/packages/monitor/src/lib/agentStatus*.ts && git commit -m "feat(monitor): compute agent status"`

### Task 2: Tabla i projekat bloka

**Files:**
- Modify: `app/packages/monitor/src/lib/api.ts` (`PmTaskList` dobija `tasks: { id: number; name: string; position: number }[]`; nova `usePmLists(projectId: number | undefined)` sa `enabled: projectId !== undefined`, `refetchInterval: 10000`; `useSettings`, `useLanes`, `useBlocks` dobijaju `refetchInterval: 10000`)
- Create: `app/packages/monitor/src/lib/board.ts`
- Test: `app/packages/monitor/src/lib/board.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface BoardTask { id: number; name: string; listId: number; listName: string; next: boolean; run?: Run; block?: Block }
  export interface Board { waiting: BoardTask[]; working: BoardTask[]; review: BoardTask[]; blocked: BoardTask[] }
  export function projectOfBlock(block: Block, runs: Run[], lanes: Lane[]): number | null;
  export function classifyBoard(project: Project, lists: PmTaskList[], lanes: Lane[], runs: Run[], blocks: Block[]): Board;
  export function boardCounts(board: Board): { waiting: number; working: number; review: number; blocked: number };
  ```
  Pravila iz spec-a: lanes filtrirane na `project.pmProjectId`; task u tačno jednoj koloni, prednost working (postoji `running` run na lane ovog projekta, `run.pmTaskId === task.id`), pa blocked (blok sa `projectOfBlock === project.pmProjectId`), pa review (task u listi `project.inReviewListId`, `run` = najnoviji run tog taska), pa waiting (task u listi neke lane projekta). Waiting sortiran po listi pa `position`; `next: true` za prvi u svakoj listi. Taskovi u `inProgressListId` bez running runa se ne prikazuju. Blokirani task kog nema ni u jednoj listi ipak ide u blocked sa `name` iz `run.taskName`. Working task koji PM još ne vraća u listi ide u working sa `name` iz `run.taskName`.

- [ ] **Step 1: Write the failing tests** u `board.test.ts`, sa fiksturom: projekat 28 (inProgress 122, inReview 123), lane `{id:1, pmProjectId:28, pmTaskListId:200}`, lane `{id:2, pmProjectId:28, pmTaskListId:201}`, lane `{id:9, pmProjectId:99, pmTaskListId:300}`:
  - `waiting sorted by position with next per list`: lista 200 taskovi pos 1 i 0, lista 201 jedan; `waiting.map(t=>t.id)` u redu, `next` true tačno za prvi iz 200 i jedini iz 201.
  - `running task only in working`: task u listi 200 sa running runom na lane 1 je samo u `working`.
  - `blocked wins over list`: task u 200 sa blokom čiji run je na lane 1 je samo u `blocked`.
  - `manual in progress hidden`: task u 122 bez runa nije ni u jednoj koloni.
  - `review carries latest run`: task u 123 sa dva runa, `run.id` je veći.
  - `other project ignored`: task u listi 300 i blok sa runom na lane 9 nisu na tabli projekta 28.
  - `projectOfBlock returns null when lane deleted`: run sa `laneId: 77` koji ne postoji daje `null`.
- [ ] **Step 2:** `pnpm -C app test board` → FAIL.
- [ ] **Step 3:** Implementirati `board.ts` i izmene u `api.ts`.
- [ ] **Step 4:** `pnpm -C app test` → PASS (i stari testovi).
- [ ] **Step 5:** `git add app/packages/monitor/src/lib && git commit -m "feat(monitor): classify project tasks into board columns"`

### Task 3: Polje sa pomoći i čarobnjak projekta

**Files:**
- Modify: `app/packages/monitor/src/lib/ui.tsx` (`Field` dobija opcioni `hint?: ReactNode`, prikazan ispod kontrole u `muted text-xs`)
- Create: `app/packages/monitor/src/components/ProjectWizard.tsx`
- Create: `app/packages/monitor/src/components/AgentListForm.tsx`
- Create: `app/packages/monitor/src/lib/wizard.ts`
- Test: `app/packages/monitor/src/lib/wizard.test.ts`

**Interfaces:**
- Consumes: `api.saveProject`, `api.createLane`, `api.updateLane`, `usePmLists`, `api.pmProjects` (Task 2), `Select` iz `src/components/Select.tsx`, `Modal`.
- Produces:
  ```ts
  // wizard.ts
  export interface WizardValues { pmProjectId?: number; repoPath: string; baseBranch: string; checkCommand: string;
    agentListId?: number; inProgressListId?: number; inReviewListId?: number; model: Model; effort: Effort; enabled: boolean }
  export function stepErrors(step: 1 | 2 | 3, v: WizardValues, lists: PmTaskList[]): string[];
  // ProjectWizard.tsx
  export function ProjectWizard(props: { project?: Project; lane?: Lane; onClose: () => void }): JSX.Element;
  // AgentListForm.tsx
  export function AgentListForm(props: { project: Project; lane?: Lane; onClose: () => void }): JSX.Element;
  ```
  `stepErrors` vraća poruke na srpskom: korak 1 traži PM projekat, apsolutnu putanju (`startsWith('/')`), granu; korak 2 traži tri liste, sve različite, nijedna sa `finishedTask`. Čarobnjak je `Modal` sa "Korak N od 3", dugmad Nazad/Dalje, "Sačuvaj" na koraku 3: `saveProject` pa `createLane` (ili `updateLane` kad `lane` postoji), naziv linije = ime izabrane PM liste. Greška linije ostavlja modal na koraku 3 sa `ErrorText`. Posle uspeha: sažetak "Kad staviš task u listu {ime}, agent ga uzima u roku od 2 minuta." i dugme "Uključi agenta" ako je `enabled` false. Tekstovi pomoći doslovno iz spec-a. `AgentListForm` je `Modal` sa listom za agenta (bez statusnih listi i završnih), model, effort, uključena; isti hintovi. U `Select` za liste opcije bez `finishedTask`.

- [ ] **Step 1: Write the failing tests** u `wizard.test.ts`: `step1 requires absolute path` (`'b2b'` daje grešku, `'/home/x'` ne), `step2 rejects duplicate lists`, `step2 rejects finished list`, `step3 has no errors with defaults`.
- [ ] **Step 2:** `pnpm -C app test wizard` → FAIL.
- [ ] **Step 3:** Implementirati `wizard.ts`, `Field` hint, `ProjectWizard`, `AgentListForm`.
- [ ] **Step 4:** `pnpm -C app test && pnpm -C app build` → PASS, build bez TS grešaka.
- [ ] **Step 5:** `git commit -m "feat(monitor): project setup wizard"`

### Task 4: Početna strana i navigacija

**Files:**
- Create: `app/packages/monitor/src/pages/HomePage.tsx`
- Create: `app/packages/monitor/src/components/AgentStatusBanner.tsx`
- Modify: `app/packages/monitor/src/App.tsx`

**Interfaces:**
- Consumes: `agentStatus` (Task 1), `classifyBoard`, `boardCounts` (Task 2), `ProjectWizard`, `AgentListForm` (Task 3).
- Produces: `export function AgentStatusBanner(): JSX.Element` (koristi ga i Task 6).

Navigacija: Početna `/`, Istorija rada `/runs`, Podešavanja `/settings`. Rute: `/` HomePage, `/runs` RunsPage, `/runs/:id` RunPage, `/projects/:id` ProjectPage (Task 5), `/settings`, `/lanes` i `/projects` → `<Navigate to="/" replace />`. Početna: rečenica o proizvodu doslovno iz spec-a, `AgentStatusBanner` (tekstovi i dugmad doslovno iz tabele u spec-u; "Uključi agenta" šalje `saveSettings({enabled:true})` i invalidira `settings`; "Podesi projekat" otvara čarobnjak; "Promeni radno vreme" vodi na `/settings`), naslov "Projekti" sa "+ Dodaj projekat", kartice. Kartica projekta bez lane: "Nema liste za agenta. Agent ovde ništa ne uzima." + "Nastavi" (otvara `AgentListForm`); inače brojevi iz `boardCounts` i link "Otvori" na `/projects/:id`. Prazno: "Dodaj prvi projekat: poveži PM projekat sa lokalnim git repoom." + dugme.

- [ ] **Step 1:** Implementirati `AgentStatusBanner`, `HomePage`, izmene `App.tsx`.
- [ ] **Step 2:** `pnpm -C app build` → bez grešaka; `scripts/app-manager.sh restart && scripts/app-manager.sh status` → active.
- [ ] **Step 3:** Otvoriti `http://127.0.0.1:4780/` preko Playwright MCP: vidi se rečenica, "Agent je isključen." sa dugmetom, kartica B2B sa "Nema liste za agenta"; `/lanes` preusmerava na `/`. Snimak ekrana.
- [ ] **Step 4:** `git commit -m "feat(monitor): home page with agent status and project cards"`

### Task 5: Strana projekta sa tablom

**Files:**
- Create: `app/packages/monitor/src/pages/ProjectPage.tsx`
- Create: `app/packages/monitor/src/components/BoardColumn.tsx`

**Interfaces:**
- Consumes: `classifyBoard` (Task 2), `ProjectWizard`, `AgentListForm` (Task 3), `ProjectCatalog` iz `src/pages/ProjectCatalog.tsx`, `api.unblock`.

Zaglavlje (ime, repo, grana, "Podešavanja projekta" otvara `ProjectWizard` sa `project` i prvom lane), tabovi "Tabla" i "Katalog". Četiri `BoardColumn` sa naslovima Čeka agenta, Radi, Za pregled, Blokirano i tekstovima iz spec-a (iznad Čeka: "Agent uzima odozgo, jedan po jedan po listi."; prazna Čeka: "Prebaci task u listu {ime liste za agenta} u PM-u da bi ga agent uzeo."). Kartica taska: ime, `#id`, oznaka "sledeći"; Radi i Za pregled linkuju na `/runs/:id`, Za pregled prikazuje `run.branch`; Blokirano prikazuje `block.reason` i "Odblokiraj" sa hintom "Agent će ga ponovo uzeti, u istom folderu i grani.". Greška `usePmLists` → `ErrorText` umesto kolona. Ispod table: liste za agenta (ime, model, effort, uključena prekidač preko `updateLane`, izmeni otvara `AgentListForm`) i "Dodaj još jednu listu". Nepostojeći projekat: "Projekat ne postoji." i link na početnu.

- [ ] **Step 1:** Implementirati `BoardColumn`, `ProjectPage`.
- [ ] **Step 2:** `pnpm -C app build`, restart, status.
- [ ] **Step 3:** Playwright: `/projects/28` prikazuje četiri kolone sa praznim tekstovima i tab Katalog radi. Snimak.
- [ ] **Step 4:** `git commit -m "feat(monitor): project page with task board"`

### Task 6: Podešavanja, istorija, čišćenje, dokumentacija

**Files:**
- Modify: `app/packages/monitor/src/pages/SettingsPage.tsx` (opis prekidača; hint radnog vremena doslovno iz spec-a; blokovi samo oni sa `projectOfBlock === null`, naslov "Blokirani taskovi bez projekta", prazno se ne prikazuje)
- Modify: `app/packages/monitor/src/pages/RunsPage.tsx` (naslov "Istorija rada", opis "Svaki pokušaj agenta da uradi task. Klik otvara log.", kolona Projekat preko lane)
- Delete: `app/packages/monitor/src/pages/LanesPage.tsx`, `app/packages/monitor/src/pages/ProjectsPage.tsx`
- Modify: `.project_docs/modules/monitor.md`, `.project_docs/README.md` (datum provere), `CLAUDE.md` samo ako pominje stare tabove

- [ ] **Step 1:** Izmene stranica, brisanje starih; `ugrep -rn -i -w 'linij[aeu]|lane|harness' app/packages/monitor/src --include=*.tsx` ne sme naći UI tekst (identifikatori u kodu su dozvoljeni).
- [ ] **Step 2:** `ugrep -rn -P '[\x{2013}\x{2014}]' app/packages/monitor/src .project_docs` → ništa.
- [ ] **Step 3:** `pnpm -C app test && pnpm -C app build`, restart, status.
- [ ] **Step 4:** Playwright prolaz: `/`, `/projects/28`, `/runs`, `/settings`; nijedna greška u konzoli.
- [ ] **Step 5:** `git commit -m "feat(monitor): settings and history copy, remove old pages, update docs"`
