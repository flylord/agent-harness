# Bezbednost

Ovo je opis mera koje postoje u kodu, ne rezultat bezbednosne provere.

## HTTP server

- Sluša samo na `127.0.0.1` (`main.ts`).
- `onRequest` hook odbija (403) svaki zahtev čiji `Host` nije `127.0.0.1:<port>` ili `localhost:<port>` (zaštita od DNS rebindinga).
- Za metode osim GET/HEAD, prisutan `Origin` mora biti `http://127.0.0.1:<port>` ili `http://localhost:<port>`.
- Nema autentifikacije ni korisnika.

## Claude agent

- `--permission-mode acceptEdits` uz listu dozvoljenih alata po fazi (`runner/claudeArgs.ts`):
  - planiranje: `Bash`, `Read`, `Glob`, `Grep`, `Skill` i pet PM alata za čitanje; `Edit`, `Write` i `NotebookEdit` su zabranjeni
  - implementacija: isto plus `Edit` i `Write`
  - review: isto kao planiranje plus `Write` (za izveštaj) i `Agent` (revieweri skilla `attack-review`); `Edit` i `NotebookEdit` su zabranjeni
- Zabranjeno u svim fazama: `git push`, `git switch`, `git branch`, `git rebase`, `git reset`, `ssh`, `scp`, `rsync` kroz `Bash(...)` pravila. `git commit` je zabranjen u planiranju i reviewu, a dozvoljen u razvoju.
- Push i pull request radi samo harness, i to samo za granu taska (`agent/task-...`), nikad za baznu granu.
- `--strict-mcp-config`: agent vidi samo `pm` server iz harness konfiguracije.
- System prompt traži rad samo u radnom direktorijumu i zabranjuje push, rad sa granama i SSH. To je uputstvo, ne tehnička izolacija. Harness posle razvoja proverava da je root i dalje na grani taska.
- `ANTHROPIC_API_KEY` i `ANTHROPIC_AUTH_TOKEN` se ne prosleđuju detetu.
- Proces se pokreće u zasebnoj grupi; na timeout ili otkazivanje grupa dobija `SIGTERM`, posle 5 s `SIGKILL`.

## Zaštita Claude konfiguracije

Hooks i MCP serveri iz `.claude/` i `.mcp.json` izvršavaju se bez trust prompta. Agent radi u root-u projekta, gde ti fajlovi mogu već postojati, pa se ne traži da ih nema, nego da se ne promene tokom runa:

- `protectedSnapshot` (`git/workspace.ts`) pre planiranja beleži `HEAD` i sadržaj (SHA-256, za direktorijume rekurzivno) svake zaštićene putanje: izmenjene, nepraćene i ignorisane (`git status --ignored --untracked-files=all`, obe strane preimenovanja), sve praćene zaštićene fajlove (`git ls-files`, pa i one sa `skip-worktree` ili `assume-unchanged`) i ugnežđene git repoe (direktorijum sa `.git`).
- `protectedChanges` ponovo pravi isti spisak i javlja svaku putanju čiji se sadržaj promenio, koja je nastala ili nestala, plus zaštićene fajlove u commitima od zabeleženog `HEAD`.

Zaštićeno je sve čije je ime `.mcp.json` ili što ima segment `.claude`. Provera ide posle planiranja, posle implementacije, posle provere projekta, posle reviewa i posle commita. Svaki nalaz blokira task; harness ništa ne čisti sam. `commitAll` nikad ne dodaje zaštićene putanje u commit.

Zaštita pokriva samo root projekta, ne `~/.claude`.

## git

- `core.hooksPath=/dev/null` i prazan `core.fsmonitor` za svaku git komandu, bez `GIT_*` promenljivih.
- `--end-of-options` ispred putanja i grana; bazna grana koja počinje sa `-` se odbija.

## Tajne

- `pmToken` je u `data/config.json` (nije u gitu) i u `data/mcp/run-<id>/mcp-config.json` (mod 0600). Vidi [known-issues.md](known-issues.md).
