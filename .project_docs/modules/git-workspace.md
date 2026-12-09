# Git radni prostor

## Odgovornost

Pravi ili ponovo koristi worktree za task, pokreće proveru projekta, komituje i traži izmene zaštićene Claude konfiguracije.

## Ključni fajl

`app/packages/harness/src/git/workspace.ts`: `prepareWorktree`, `hasChanges`, `protectedChanges`, `runCheck`, `commitAll`.

## `prepareWorktree(repoPath, baseBranch, pmTaskId)`

- Serijalizovano po stvarnoj putanji repoa (`withRepoLock`).
- `repoPath` mora biti koren repoa ili worktree-a.
- Grana `agent/task-<id>`, putanja `<repoPath>/.agent-worktrees/task-<id>`.
- Dodaje `.agent-worktrees/` u `info/exclude` zajedničkog git direktorijuma.
- Ako je worktree već registrovan, vraća ga bez izmena (nekomitovane izmene ostaju).
- Inače `git worktree add` na postojeću granu ili nova grana od `baseBranch`; na grešku jednom `git worktree prune` i ponovni pokušaj.

## `runCheck(path, command, timeoutMs)`

- `null` komanda: uspeh, izlaz "bez provere".
- `bash -lc <command>` u worktree-u, sopstvena grupa, okruženje bez `GIT_*`.
- Izlaz stdout+stderr, poslednjih 4000 znakova. Timeout ubija grupu sa `SIGKILL` i daje neuspeh.

## `commitAll(path, message)`

`git add -A`, `git commit -m`, vraća `HEAD`. Poruka je `agent: <naziv taska> (#<id>)`. Git hookovi se ne izvršavaju (`core.hooksPath=/dev/null`).

## `protectedChanges(path, baseBranch)`

Opisano u [../security.md](../security.md#zaštita-claude-konfiguracije).

## Testovi

`git/workspace.test.ts` radi na pravim privremenim git repoima.
