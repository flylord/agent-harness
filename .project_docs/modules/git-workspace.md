# Git radni prostor

## Odgovornost

Čita stanje root-a projekta, pokreće proveru projekta, komituje, dopisuje `.gitignore` i traži izmene zaštićene Claude konfiguracije. Agent radi direktno u root-u projekta (`repoPath`), na grani koja je tamo checkout-ovana. Worktree se ne pravi.

## Ključni fajl

`app/packages/harness/src/git/workspace.ts`: `currentBranch`, `headCommit`, `hasChanges`, `ensureGitignoreLine`, `protectedSnapshot`, `protectedChanges`, `runCheck`, `commitAll`.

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
