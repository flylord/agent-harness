# Git radni prostor

## Odgovornost

Čita stanje root-a projekta, pravi i menja granu taska, pokreće proveru projekta, komituje, pushuje granu, otvara pull request, dopisuje `.gitignore` i traži izmene zaštićene Claude konfiguracije. Agent radi direktno u root-u projekta (`repoPath`), na grani taska. Worktree se ne pravi.

## Ključni fajl

`app/packages/harness/src/git/workspace.ts`: `currentBranch`, `headCommit`, `hasChanges`, `ensureGitignoreLine`, `protectedSnapshot`, `protectedChanges`, `runCheck`, `commitAll`, `commitIfChanged`, `taskBranchName`, `cronBranchName`, `startTaskBranch`, `switchBranch`, `pushBranch`, `openPullRequest`, `pullRequestState`.

Sve funkcije traže da putanja bude koren repoa (`assertToplevel`) i pokreću git bez `GIT_*` promenljivih, sa `core.hooksPath=/dev/null` i praznim `core.fsmonitor`.

## `currentBranch(path)` i `headCommit(path)`

Ime checkout-ovane grane (`symbolic-ref`), greška na detached HEAD. `headCommit` vraća `HEAD`.

## `hasChanges(path)`

`true` kad `git status` (sa nepraćenim fajlovima, bez ignorisanih) ima bar jednu putanju koja nije zaštićena. Harness je zove pre runa (root mora biti čist), posle planiranja (root mora ostati čist) i posle implementacije (mora postojati izmena).

## `ensureGitignoreLine(path, line)`

Pravi `.gitignore` ako ne postoji i dodaje liniju ako je nema. Vraća `true` kad je nešto upisano. Harness tako dodaje `docs/reviews/` pre reviewa.

## `runCheck(path, command, timeoutMs)`

- `null` komanda: uspeh, izlaz "no check".
- `bash -lc <command>` u root-u, sopstvena grupa, okruženje bez `GIT_*`.
- Izlaz stdout+stderr, poslednjih 4000 znakova. Timeout ubija grupu sa `SIGKILL` i daje neuspeh.

## `commitAll(path, message)`

`git add -A` bez zaštićenih putanja (`.claude/` i `.mcp.json` na bilo kojoj dubini), `git commit -m`, vraća `HEAD`. Poruka je `agent: <naziv taska> (#<id>)`.

## `protectedSnapshot` i `protectedChanges`

Opisano u [../security.md](../security.md#zaštita-claude-konfiguracije).

## Testovi

`git/workspace.test.ts` radi na pravim privremenim git repoima.

## `taskBranchName(taskId, taskName)`

`agent/task-<id>-<slug>`: slug je naziv taska bez dijakritike (`đ` postaje `dj`), malim slovima, sve ostalo osim slova i cifara postaje `-`, najviše 40 znakova. Prazan slug daje `agent/task-<id>`.

## `startTaskBranch(path, baseBranch, branch)` i `switchBranch(path, branch)`

Postojeća grana: `git switch <grana>`. Nova: `git switch -c <grana> <bazna grana>`. `switchBranch` vraća root na baznu granu na kraju runa.

## `commitIfChanged(path, message)`

`commitAll` samo kad `hasChanges` vidi izmene van zaštićenih putanja, inače `null`.

## `cronBranchName(workflowName, at)`

`agent/<slug>-<YYYYMMDD-HHmm>` po lokalnom vremenu termina, slug kao kod `taskBranchName`; prazan slug daje `agent/cron-<datum>`.

## `pushBranch(path, branch)` i `openPullRequest(path, baseBranch, branch, title, body, draft = false)`

`git push -u origin refs/heads/<grana>:refs/heads/<grana>`. Bazna grana se nikad ne pushuje. `openPullRequest` preko `gh` vraća URL otvorenog PR-a te grane ako postoji, inače radi `gh pr create --base --head --title --body`, uz `--draft` kad je `draft` true (cron runovi). `pullRequestState(path, url)` vraća `OPEN`, `MERGED` ili `CLOSED` preko `gh pr view <url> --json state`. `gh` mora biti na `PATH`-u servisa i prijavljen (`gh auth status`).
