# Životni ciklus runa

## Odgovornost

`runLaneOnce` radi jedan run za jednu liniju: od izbora taska do konačnog statusa u bazi i komentara u PM.

## Ključni fajlovi

- `app/packages/harness/src/orchestrator/runLane.ts`: `runLaneOnce`, `judge`, `resolveStatusLists`, `Deps`
- `app/packages/harness/src/orchestrator/comments.ts`: tekstovi PM komentara

## Tok

1. Projekat linije mora postojati u bazi, inače izuzetak.
2. `pickTask`; ako nema taska, kraj bez runa. Task se ponovo čita i mora i dalje biti u listi linije.
3. `resolveStatusLists` nalazi liste "u radu" i "u pregledu" po sačuvanom ID-ju, a po imenu samo kad ID nije sačuvan; nepostojeća lista je izuzetak pre bilo kakvog upisa.
4. Čitaju se komentari taska, task se premešta u "u radu".
5. `prepareWorktree`. Ako ne uspe: pravi se run, task se blokira, vraća u listu linije, ide komentar, run je `failed`.
6. Pravi se run (`running`), emituju se harness događaji.
7. `protectedChanges` pre starta; nalaz je neuspeh bez pokretanja agenta.
8. Piše se MCP config, pokreće se Claude sa timeoutom od 45 min (vidi [claude-runner.md](claude-runner.md)). Tekst `result` događaja je izveštaj agenta.
9. Ako je Claude završio sa `succeeded` ili `failed`, a izveštaj ima neprazan blok `<questions>...</questions>` (`parseQuestions` u `runner/prompt.ts`, uzima poslednji), presuda je "pitanja" i `judge` se ne zove: nema provere ni commita, izmene ostaju u worktree-u. Inače `judge` daje presudu. Zatim se upisuju PM i baza.

Pitanja: run dobija status `blocked` sa greškom "the agent has questions", task se blokira, ide u listu za blokirane (ili listu linije) i dobija komentar `questionsComment` sa pitanjima.

## Presuda (`judge`)

| Ishod Claude-a / uslov | Presuda | Status runa |
| --- | --- | --- |
| `canceled`, razlog `shutdown` | shutdown | `canceled` |
| `canceled`, ručno | neuspeh | `canceled` |
| `limited` | limit, `resetsAt` ili sada + 1 h | `limited` |
| `failed` (uklj. timeout) | neuspeh | `failed` |
| zaštićeni fajlovi posle agenta | neuspeh | `failed` |
| nema izmena (`git status` prazan) | neuspeh | `failed` |
| provera pala (10 min timeout) | neuspeh sa izlazom provere | `failed` |
| zaštićeni fajlovi pre commita | neuspeh | `failed` |
| `commitAll`, pa zaštićeni fajlovi u commitu | neuspeh | `failed` |
| sve prošlo | uspeh sa hashom commita | `succeeded` |

## Posledice

| Presuda | Blok | PM lista | Ostalo |
| --- | --- | --- | --- |
| uspeh | ne | "u pregledu" | komentar sa commitom, izveštajem i izlazom provere |
| limit | ne | lista linije | `pausedUntil = resetsAt`, sve linije staju |
| shutdown | ne | lista linije | komentar |
| neuspeh | da | lista linije | komentar sa razlogom |

Greške PM upisa ne prekidaju završetak: beleže se kao harness događaji i dodaju u `runs.error`. `finishRun` se uvek zove (`finally`) sa troškom iz `total_cost_usd`.

## Komentari

`comments.ts` skraćuje svaki deo na 1800 znakova (izlaz provere se seče s početka, zadržava se kraj) i ceo komentar na 4900.

## Testovi

`orchestrator/runLane.test.ts`.
