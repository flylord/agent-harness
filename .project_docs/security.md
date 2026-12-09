# Bezbednost

Ovo je opis mera koje postoje u kodu, ne rezultat bezbednosne provere.

## HTTP server

- Sluša samo na `127.0.0.1` (`main.ts`).
- `onRequest` hook odbija (403) svaki zahtev čiji `Host` nije `127.0.0.1:<port>` ili `localhost:<port>` (zaštita od DNS rebindinga).
- Za metode osim GET/HEAD, prisutan `Origin` mora biti `http://127.0.0.1:<port>` ili `http://localhost:<port>`.
- Nema autentifikacije ni korisnika.

## Claude agent

- `--permission-mode acceptEdits` uz listu dozvoljenih alata: `Bash`, `Read`, `Edit`, `Write`, `Glob`, `Grep` i pet PM alata za čitanje.
- Zabranjeno: `git commit`, `git push`, `ssh`, `scp`, `rsync` kroz `Bash(...)` pravila.
- `--strict-mcp-config`: agent vidi samo `pm` server iz harness konfiguracije.
- System prompt traži rad samo u radnom direktorijumu i zabranjuje commit, push i SSH. To je uputstvo, ne tehnička izolacija.
- `ANTHROPIC_API_KEY` i `ANTHROPIC_AUTH_TOKEN` se ne prosleđuju detetu.
- Proces se pokreće u zasebnoj grupi; na timeout ili otkazivanje grupa dobija `SIGTERM`, posle 5 s `SIGKILL`.

## Zaštita Claude konfiguracije

Hooks i MCP serveri iz `.claude/` i `.mcp.json` izvršavaju se bez trust prompta, pa `protectedChanges` (`git/workspace.ts`) traži zaštićene putanje u worktree-u:

- izmenjeni, nepraćeni i ignorisani fajlovi (`git status --ignored --untracked-files=all`), uključujući obe strane preimenovanja
- fajlovi sa `skip-worktree` ili `assume-unchanged` zastavicom (`git ls-files -v`)
- fajlovi promenjeni u commitima od `merge-base` sa osnovnom granom
- ugnežđeni git repoi (direktorijum sa `.git`)

Zaštićeno je sve čije je ime `.mcp.json` ili što ima segment `.claude`. Provera se radi pre pokretanja agenta, posle agenta, pre commita i posle commita. Svaki nalaz blokira task; harness ništa ne čisti sam.

Zaštita pokriva samo worktree, ne `~/.claude` ni `.claude` glavnog repoa.

## git

- `core.hooksPath=/dev/null` i prazan `core.fsmonitor` za svaku git komandu, bez `GIT_*` promenljivih.
- `--end-of-options` ispred putanja i grana; bazna grana koja počinje sa `-` se odbija.

## Tajne

- `pmToken` je u `data/config.json` (nije u gitu) i u `data/mcp/run-<id>/mcp-config.json` (mod 0600). Vidi [known-issues.md](known-issues.md).
