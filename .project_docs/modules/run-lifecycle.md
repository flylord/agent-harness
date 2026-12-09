# Životni ciklus runa

## Odgovornost

`runLaneOnce` radi jedan run za jednu liniju: od izbora taska do konačnog statusa u bazi i komentara u PM.

## Ključni fajlovi

- `app/packages/harness/src/orchestrator/runLane.ts`: `runLaneOnce`, `finalize`, `afterPlan`, `afterImplement`, `afterReview`, `resolveStatusLists`, `Deps`
- `app/packages/harness/src/orchestrator/comments.ts`: tekstovi PM komentara

## Tok

Jedno preuzimanje taska ima do tri runa, svaki sa svojim redom u `runs` (`phase`): planiranje, implementacija, review. Svi rade u root-u projekta.

1. Projekat linije mora postojati u bazi, inače izuzetak.
2. `pickTask`; ako nema taska, kraj bez runa. Task se ponovo čita i mora i dalje biti u listi linije.
3. `resolveStatusLists` nalazi liste "u radu" i "u pregledu" po sačuvanom ID-ju, a po imenu samo kad ID nije sačuvan; nepostojeća lista je izuzetak pre bilo kakvog upisa.
4. Čitaju se komentari taska, task se premešta u "u radu".
5. Čita se root: `currentBranch`, `hasChanges`, `protectedSnapshot`. Greška ili root sa nekomitovanim izmenama: run planiranja se pravi i odmah završava kao neuspeh, agent se ne pokreće.
6. **Planiranje** (`plan`): agent bez `Edit` i `Write` alata, prompt `PLAN_SYSTEM_APPEND`. Posle runa: izmene zaštićenih fajlova ili bilo koja izmena u root-u su neuspeh. Blok `<questions>` blokira task. Bez pitanja se traži blok `<plan>`; bez njega neuspeh. Plan ide u komentar (`planComment`), run je `succeeded`.
7. **Implementacija** (`implement`): prompt sadrži odobren plan. Posle runa: pitanja, ishod Claude-a, zaštićeni fajlovi, postojanje izmena, provera projekta, ponovo zaštićeni fajlovi. Run je `succeeded` ako sve prođe.
8. **Review** (`review`): `ensureGitignoreLine(root, 'docs/reviews/')`, pa prompt koji počinje sa `/attack-review implementation` i zadaje izveštaj `docs/reviews/task-<id>-run-<runId>.md`. Presuda se čita iz bloka `<verdict>` (`parseReview`). Bez presude ili `NOT READY`: neuspeh bez commita, komentar sa `<must_fix>` nalazima i putanjom izveštaja. Inače `commitAll` na trenutnu granu, pa provera zaštićenih fajlova u commitu.

Svaki run se pravi sa `status = running` i piše MCP config u `data/mcp/run-<id>`. Timeout je 45 min po runu (vidi [claude-runner.md](claude-runner.md)).

## Presuda

| Uslov | Presuda | Status runa |
| --- | --- | --- |
| `canceled`, razlog `shutdown` | shutdown | `canceled` |
| `canceled`, ručno | neuspeh | `canceled` |
| `limited` | limit, `resetsAt` ili sada + 1 h | `limited` |
| neprazan `<questions>` posle planiranja ili implementacije | pitanja | `blocked` |
| `failed` (uklj. timeout) | neuspeh | `failed` |
| root nije čist pre planiranja | neuspeh | `failed` |
| planiranje promenilo fajlove ili nema `<plan>` | neuspeh | `failed` |
| zaštićeni fajlovi promenjeni u bilo kojoj fazi | neuspeh | `failed` |
| implementacija bez izmena | neuspeh | `failed` |
| provera pala (10 min timeout) | neuspeh sa izlazom provere | `failed` |
| review bez presude ili `NOT READY` | neuspeh | `failed` |
| zaštićeni fajlovi u novom commitu | neuspeh | `failed` |
| sve prošlo | uspeh sa hashom commita i presudom reviewa | `succeeded` |

## Posledice

| Presuda | Blok | PM lista | Ostalo |
| --- | --- | --- | --- |
| uspeh | ne | "u pregledu" | komentar sa commitom, presudom i putanjom reviewa, "Should improve" nalazima, izveštajem implementacije i izlazom provere |
| pitanja | da | lista za blokirane ili lista linije | komentar sa pitanjima |
| limit | ne | lista linije | `pausedUntil = resetsAt`, sve linije staju |
| shutdown | ne | lista linije | komentar |
| neuspeh | da | lista za blokirane ili lista linije | komentar sa razlogom |

Greške PM upisa ne prekidaju završetak: beleže se kao harness događaji i dodaju u `runs.error`. `finishRun` se zove jednom po runu (`finally` u `finalize`) sa troškom iz `total_cost_usd`.

## Komentari

`comments.ts` skraćuje svaki deo na 1800 znakova (izlaz provere se seče s početka, zadržava se kraj) i ceo komentar na 4900.

## Testovi

`orchestrator/runLane.test.ts`.
