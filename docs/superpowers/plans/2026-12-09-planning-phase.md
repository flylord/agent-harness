# Faza planiranja i rad u root-u: plan implementacije

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Agent radi u root-u projekta i pre implementacije planira, a nejasan task blokira pitanjima.

**Spec:** `docs/superpowers/specs/2026-12-09-planning-phase-design.md`

## Global Constraints

- Bez komentara u kodu, bez crta kao interpunkcije u tekstu i commit porukama.
- TDD: test pre implementacije za svaki task.
- Posle izmene: `pnpm -C app test`, `pnpm -C app build` ako je dirnut monitor, `scripts/app-manager.sh restart` i `status`.
- Commit na `master`, bez grana.

## Review Focus

- Root nije čist pre runa: task blokiran, agent se ne pokreće.
- Run planiranja ostavi izmene u root-u: task blokiran, nema implementacije.
- Plan bez pitanja: komentar sa planom, pa implementacija u istom preuzimanju.
- Dve linije istog projekta: nikad dva runa u isto vreme.
- Stari commit sa `.claude/` u istoriji projekta: ne blokira run.
- Review `NOT READY`: nema commita, task blokiran.
- Izveštaj reviewa nikad ne ulazi u commit.

---

### Task 0: Provera da `claude -p` pokreće `/attack-review`

- [x] U privremenom git repou sa jednom nekomitovanom izmenom pokreni `claude -p --allowedTools Agent,Read,Grep,Glob,Bash,Write -- "/attack-review implementation"` i proveri da skill radi i piše izveštaj u `docs/reviews/`.
- [x] Ne radi: stani i javi Human-u.

### Task 1: Git funkcije za root

**Files:** `app/packages/harness/src/git/workspace.ts`, `workspace.test.ts`

- [x] Test i implementacija `currentBranch(path)` i `headCommit(path)`.
- [x] Test i implementacija `isClean(path)` (prazan `git status --porcelain --untracked-files=all`).
- [x] `protectedChanges(path, sinceCommit)`: poređenje `sinceCommit..HEAD` umesto `merge-base`; testovi prilagođeni.
- [x] `ensureGitignoreLine(path, 'docs/reviews/')`: pravi `.gitignore` ako ne postoji, dodaje liniju ako je nema.
- [x] `prepareWorktree` i njegovi testovi se brišu.
- [x] Commit.

### Task 2: Baza

**Files:** `db/schema.ts`, `db/store.ts`, `store.test.ts`, `@harness/shared` tip `Run`

- [x] Migracija `runs.phase TEXT NOT NULL DEFAULT 'implement'`, `createRun` prima `phase`.
- [x] `runningRunForProject(pmProjectId)`.
- [x] Commit.

### Task 3: Prompt i argumenti

**Files:** `runner/prompt.ts`, `runner/claudeArgs.ts`, testovi

- [x] `PLAN_SYSTEM_APPEND`: brainstorming bez nadzora, sva pitanja odjednom sa predloženim odgovorom, zabrana izmena fajlova, izlaz `<questions>` ili `<plan>`.
- [x] `IMPLEMENT_SYSTEM_APPEND`: radi po planu, ono što plan ne pokriva ide u `<questions>`; uklonjeno "pick the most reasonable reading".
- [x] `buildPrompt(task, comments, project, cwd, branch, plan | null)`: navodi root, granu i da se putanje iz taska računaju od root-a.
- [x] `parsePlan(report)`.
- [x] `buildReviewPrompt`: počinje sa `/attack-review implementation`, run je bez nadzora, izveštaj u `docs/reviews/`, bez pitanja Human-u.
- [x] `parseReviewVerdict(markdown)`: `READY`, `READY WITH MINOR IMPROVEMENTS`, `NOT READY` ili `null`.
- [x] `buildClaudeArgs` dobija `phase`: `plan` bez `Edit`/`Write` (oni u `disallowedTools`), `review` sa `Agent` i `Write`, `implement` kao danas.
- [x] Commit.

### Task 4: Orkestracija

**Files:** `orchestrator/runLane.ts`, `orchestrator/comments.ts`, `orchestrator/scheduler.ts`, testovi

- [x] `scheduler.tick` preskače liniju kad projekat ima run u toku.
- [x] `runLaneOnce`: provera čistog root-a, run planiranja, provera čistog root-a posle, grananje na pitanja ili plan, run implementacije u `repo_path`, provera projekta, `.gitignore`, run reviewa, presuda, pa commit ili blokada.
- [x] `NOT READY` ili presude nema: blokada, komentar sa 🔴 nalazima i putanjom izveštaja, bez commita.
- [x] `planComment`, zaglavlje komentara sa fazom, direktorijumom i granom.
- [x] Testovi za svaku stavku iz Review Focus.
- [x] Commit.

### Task 5: Monitor i dokumentacija

**Files:** monitor prikaz runa, `.project_docs/modules/git-workspace.md`, `.project_docs/security.md`, ostale stranice koje pominju worktree, spec `2026-12-09-agent-harness-design.md`, `CLAUDE.md`

- [x] Monitor prikazuje fazu runa.
- [x] Dokumentacija i `CLAUDE.md` pravilo o worktree-u prepravljeni.
- [x] Test, build, restart, status, commit.
