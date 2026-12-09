# Životni ciklus runa

## Odgovornost

`runLaneOnce` radi jedan run za jednu liniju: od izbora taska do konačnog statusa u bazi i komentara u PM.

## Ključni fajlovi

- `app/packages/harness/src/orchestrator/runLane.ts`: `runLaneOnce`, `finalize`, `publish`, `afterPlan`, `afterDevelop`, `afterReview`, `resolveStatusLists`, `Deps`, `MAX_CYCLES`
- `app/packages/harness/src/orchestrator/comments.ts`: tekstovi PM komentara

## Tok

Jedno preuzimanje taska ima planiranje i do tri ciklusa razvoj/review (`MAX_CYCLES = 3`), svaki run sa svojim redom u `runs` (`phase`: `plan`, `implement`, `review`). Svi rade u root-u projekta, na grani taska.

1. Projekat linije mora postojati u bazi, inače izuzetak.
2. `pickTask`; ako nema taska, kraj bez runa. Task se ponovo čita i mora i dalje biti u listi linije.
3. `resolveStatusLists` nalazi liste "u radu" i "u pregledu" po sačuvanom ID-ju, a po imenu samo kad ID nije sačuvan; nepostojeća lista je izuzetak pre bilo kakvog upisa.
4. Čitaju se komentari taska, task se premešta u "u radu".
5. Čita se root: `currentBranch`, `hasChanges`. Greška ili root sa nekomitovanim izmenama: run planiranja se pravi i odmah završava kao neuspeh, agent se ne pokreće.
6. **Grana taska**: `startTaskBranch(root, baseBranch, agent/task-<id>-<slug>)` pravi granu od bazne grane projekta, a ako grana već postoji (ponovljeno preuzimanje) prelazi na nju. Zatim `protectedSnapshot` i `ensureGitignoreLine(root, 'docs/reviews/')`; kad je linija dodata, harness je odmah commituje na grani (`chore: ignore docs/reviews/ (#<id>)`), jer planiranje traži čist root.
7. **Planiranje** (`plan`): agent bez `Edit`, `Write` i `git commit`, prompt `PLAN_SYSTEM_APPEND`. Posle runa: izmene zaštićenih fajlova ili bilo koja izmena u root-u su neuspeh. Blok `<questions>` blokira task. Bez pitanja se traži blok `<plan>`; bez njega neuspeh. Plan ide u komentar (`planComment`), run je `succeeded`.
8. **Razvoj** (`implement`, ciklus N): u ciklusu 1 prompt sadrži odobren plan, u ciklusima 2 i 3 i putanju i nalaze prethodnog reviewa (`buildFixPrompt`), sa zadatkom da ispravi sve Must fix i Should improve nalaze. Agent sam commituje na grani taska. Posle runa (`afterDevelop`): zaštićeni fajlovi (i u commitima od snimka), agent mora biti i dalje na grani taska, pa, ako nema pitanja i ishod nije neuspeh, provera projekta i ponovo zaštićeni fajlovi. Zatim `commitIfChanged` commituje sve što je agent ostavio necommitovano (`agent: <naziv> (#<id>)`, odnosno `agent: fixes after review N, <naziv> (#<id>)`), i kad run završava pitanjima, prekidom ili neuspehom. U ciklusu 1 `HEAD` mora da se pomeri, inače neuspeh "did not change any file".
9. **Review** (`review`, ciklus N): prompt počinje sa `/attack-review implementation`, opisuje izmene kao commite na grani od bazne grane (`git diff <base>...HEAD`) i zadaje izveštaj `docs/reviews/task-<id>-cycle-<N>-run-<runId>.md`. Posle runa: zaštićeni fajlovi i bilo koja izmena u root-u su neuspeh. Presuda se čita iz bloka `<verdict>` (`parseReview`); bez presude neuspeh.
10. `READY` završava cikluse odmah. `NOT READY` i `READY WITH MINOR IMPROVEMENTS` vode u sledeći ciklus razvoja dok ciklusa ima. Posle trećeg reviewa: `NOT READY` je neuspeh bez pusha i PR-a (rad ostaje commitovan na grani), a `READY WITH MINOR IMPROVEMENTS` je uspeh.
11. **Predaja** (`publish`): `pushBranch` (`git push -u origin <grana>`), pa `openPullRequest` (`gh pr create --base <bazna grana>`, ili postojeći otvoren PR te grane). Neuspeh pusha ili PR-a ne ruši task: task ide u "u pregledu", a komentar kaže zašto PR nije napravljen.
12. Na kraju svakog ishoda (`end`) root se vraća na baznu granu ako je čist; ako nije, ostaje na grani taska i to se beleži kao harness događaj.

Svaki run se pravi sa `status = running` i piše MCP config u `data/mcp/run-<id>`. Timeout je 45 min po runu (vidi [claude-runner.md](claude-runner.md)).

## Presuda

| Uslov | Presuda | Status runa |
| --- | --- | --- |
| `canceled`, razlog `shutdown` | shutdown | `canceled` |
| `canceled`, ručno | neuspeh | `canceled` |
| `limited` | limit, `resetsAt` ili sada + 1 h | `limited` |
| neprazan `<questions>` posle planiranja ili razvoja | pitanja | `blocked` |
| `failed` (uklj. timeout) | neuspeh | `failed` |
| root nije čist pre planiranja ili grana taska ne može da se napravi | neuspeh | `failed` |
| planiranje promenilo fajlove ili nema `<plan>` | neuspeh | `failed` |
| zaštićeni fajlovi promenjeni u bilo kojoj fazi | neuspeh | `failed` |
| prvi razvoj bez novog commita | neuspeh | `failed` |
| agent napustio granu taska | neuspeh | `failed` |
| review promenio fajlove | neuspeh | `failed` |
| provera pala (10 min timeout) | neuspeh sa izlazom provere | `failed` |
| review bez presude | neuspeh | `failed` |
| `NOT READY` posle trećeg reviewa | neuspeh, grana ostaje bez PR-a | `failed` |
| `READY`, ili `READY WITH MINOR IMPROVEMENTS` posle trećeg reviewa | uspeh sa `HEAD` grane, presudom i PR-om | `succeeded` |

## Posledice

| Presuda | Blok | PM lista | Ostalo |
| --- | --- | --- | --- |
| uspeh | ne | "u pregledu" | push grane, PR, komentar sa commitom, linkom PR-a (ili razlogom zašto ga nema), presudom, brojem ciklusa i putanjom reviewa, "Should improve" nalazima, izveštajem razvoja i izlazom provere |
| pitanja | da | lista za blokirane ili lista linije | komentar sa pitanjima |
| limit | ne | lista linije | `pausedUntil = resetsAt`, sve linije staju |
| shutdown | ne | lista linije | komentar |
| neuspeh | da | lista za blokirane ili lista linije | komentar sa razlogom |

Greške PM upisa ne prekidaju završetak: beleže se kao harness događaji i dodaju u `runs.error`. `finishRun` se zove jednom po runu (`finally` u `finalize`) sa troškom iz `total_cost_usd`.

## Komentari

`comments.ts` skraćuje svaki deo na 1800 znakova (izlaz provere se seče s početka, zadržava se kraj) i ceo komentar na 4900.

## Testovi

`orchestrator/runLane.test.ts`.
