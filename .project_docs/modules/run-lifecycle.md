# Životni ciklus runa

## Odgovornost

`runLaneOnce` radi jedan run za jednu liniju: od izbora taska do konačnog statusa u bazi i komentara u PM.

## Ključni fajlovi

- `app/packages/harness/src/orchestrator/runLane.ts`: `runLaneOnce`, `finalize`, `publish`, `resolveStatusLists`, `Deps`, `Verdict`
- `app/packages/harness/src/orchestrator/workflow.ts`: `runWorkflow`, `afterRead`, `afterWrite`, `judgeOutcome`, `newStepRun`
- `app/packages/harness/src/orchestrator/comments.ts`: tekstovi PM komentara

## Tok

Jedno preuzimanje taska prolazi kroz workflow linije (`lanes.workflow_id`). Svaki korak je jedan run u `runs` sa `phase` = režim agenta (`read` ili `write`), `step_id`, `step_name` = ime agenta i modelom i effortom agenta. Svi rade u root-u projekta, na grani taska.

1. Projekat linije mora postojati u bazi, inače izuzetak.
2. `pickTask`; ako nema taska, kraj bez runa. Task se ponovo čita i mora i dalje biti u listi linije.
3. `resolveStatusLists` nalazi liste "u radu" i "u pregledu" po sačuvanom ID-ju, a po imenu samo kad ID nije sačuvan; nepostojeća lista je izuzetak pre bilo kakvog upisa.
4. Čitaju se komentari taska, task se premešta u "u radu".
5. Čita se root: `currentBranch`, `hasChanges`. Greška ili root sa nekomitovanim izmenama: run planiranja se pravi i odmah završava kao neuspeh, agent se ne pokreće.
6. **Grana taska**: `startTaskBranch(root, baseBranch, agent/task-<id>-<slug>)` pravi granu od bazne grane projekta, a ako grana već postoji (ponovljeno preuzimanje) prelazi na nju. Zatim `protectedSnapshot` i `ensureGitignoreLine(root, 'docs/reviews/')`; kad je linija dodata, harness je odmah commituje na grani (`chore: ignore docs/reviews/ (#<id>)`), jer read korak traži čist root.
7. **Koraci** (`runWorkflow`) idu po `position`. Prvi run je napravljen u koraku 5 i pripada prvom koraku. Prompt pravi `buildStepPrompt` (vidi [claude-runner.md](claude-runner.md)); posle prvog write koraka svaki prompt navodi granu taska, baznu granu i `git diff <base>...HEAD`. Zaglavlje PM komentara je `Run #<id> (<ime agenta>)`.
8. **Read korak**: izmene zaštićenih fajlova ili bilo koja izmena u root-u su neuspeh ("the planning run changed files" pre prvog write koraka, "the review changed files" posle). Neuspeh je i kad se posle koraka promene HEAD ili trenutna grana ("committed or switched branch"). Blok `<questions>` blokira task. Izlaz koraka je sadržaj bloka `<plan>` ako postoji, inače cela završna poruka; prazan izlaz je neuspeh. `post_comment` objavljuje izlaz preko `planComment`.
9. **Write korak**: zaštićeni fajlovi (i u commitima od snimka), agent mora biti i dalje na grani taska, pa, ako nema pitanja i ishod nije neuspeh, provera projekta i ponovo zaštićeni fajlovi. `commitIfChanged` commituje ostatak (`agent: <naziv> (#<id>)` u prvom krugu, `agent: fixes after review <k-1>, ...` u krugu k). Pad provere ne prekida workflow: izlaz provere ide sledećim koracima dok sledeći write korak ne pusti proveru ponovo. Prvi write korak bez novog commita je neuspeh "did not change any file" (kod crona `no_work`).
10. **Petlja i kapija**: blok koraka sa `in_loop` ponavlja se najviše `max_loops` puta. Kapija mora vratiti `<verdict>` (`parseReview`), inače neuspeh. `READY` izlazi iz petlje odmah. `NOT READY` i `READY WITH MINOR IMPROVEMENTS` vode u sledeći krug dok krugova ima. Posle poslednjeg kruga `NOT READY` je neuspeh bez pusha i PR-a, a `READY WITH MINOR IMPROVEMENTS` je uspeh. `save_report` upisuje izlaz koraka u `docs/reviews/run-<prviRunId>-step-<position>-loop-<krug>.md` (harness piše fajl, ne agent), a sledeći korak dobija izlaz i putanju. Posle poslednjeg koraka provera mora biti prošla, inače neuspeh "the project check failed".
11. **Predaja** (`publish`): `pushBranch` (`git push -u origin <grana>`), pa `openPullRequest` (`gh pr create --base <bazna grana>`, ili postojeći otvoren PR te grane). Neuspeh pusha ili PR-a ne ruši task: task ide u "u pregledu", a komentar kaže zašto PR nije napravljen.
12. Na kraju svakog ishoda (`end`) root se vraća na baznu granu ako je čist; ako nije, ostaje na grani taska i to se beleži kao harness događaj.

Svaki run se pravi sa `status = running` i piše MCP config u `data/mcp/run-<id>`. Timeout je 45 min po runu (vidi [claude-runner.md](claude-runner.md)).

## Presuda

| Uslov | Presuda | Status runa |
| --- | --- | --- |
| `canceled`, razlog `shutdown` | shutdown | `canceled` |
| `canceled`, ručno | neuspeh | `canceled` |
| `limited` | limit, `resetsAt` ili sada + 1 h | `limited` |
| neprazan `<questions>` posle bilo kog koraka | pitanja | `blocked` |
| `failed` (uklj. timeout) | neuspeh | `failed` |
| root nije čist pre planiranja ili grana taska ne može da se napravi | neuspeh | `failed` |
| read korak promenio fajlove | neuspeh | `failed` |
| read korak commitovao ili promenio granu | neuspeh | `failed` |
| zaštićeni fajlovi promenjeni u bilo kojoj fazi | neuspeh | `failed` |
| prvi razvoj bez novog commita | neuspeh | `failed` |
| agent napustio granu taska | neuspeh | `failed` |
| kapija bez presude | neuspeh | `failed` |
| `NOT READY` posle poslednjeg kruga petlje | neuspeh, grana ostaje bez PR-a | `failed` |
| poslednja provera pala posle svih koraka | neuspeh sa izlazom provere | `failed` |
| read korak sa praznim izlazom | neuspeh | `failed` |
| svi koraci prošli, kapija (ako postoji) `READY`, ili `READY WITH MINOR IMPROVEMENTS` posle poslednjeg kruga | uspeh sa `HEAD` grane, presudom i PR-om | `succeeded` |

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
