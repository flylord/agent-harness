# Claude runner

## Odgovornost

Sastavlja prompt i argumente, pokreće Claude Code CLI, prevodi stream-json izlaz u `RunEvent` događaje i određuje ishod.

## Ključni fajlovi

- `app/packages/harness/src/runner/prompt.ts`: `buildPrompt`, `buildFixPrompt`, `buildReviewPrompt`, `PLAN_SYSTEM_APPEND`, `IMPLEMENT_SYSTEM_APPEND`, `REVIEW_SYSTEM_APPEND`, `parseQuestions`, `parsePlan`, `parseReview`
- `app/packages/harness/src/runner/claudeArgs.ts`: `buildClaudeArgs`, `childEnv`, `writeMcpConfig`
- `app/packages/harness/src/runner/spawnClaude.ts`: `runClaude`
- `app/packages/harness/src/runner/parseClaude.ts`: `parseLine`, `OutcomeTracker`

## Prompt

`buildPrompt` sadrži naslov, ID taska, projekat, root projekta i granu, napomenu da su putanje iz taska relativne u odnosu na root, da su dokumenti projekta dostupni preko `pm` MCP alata, opis taska, komentare od najstarijeg i, za implementaciju, odobren plan.

System prompt (preko `--append-system-prompt`) zavisi od faze. Sve faze kažu da run ide bez nadzora, bez pusha, bez pravljenja, menjanja i brisanja grana, bez prepisivanja istorije i bez SSH, i bez izmena van radnog direktorijuma, `.mcp.json` i `.claude/`. Planiranje i review ne commituju.

- `PLAN_SYSTEM_APPEND`: bez izmena fajlova; skill `superpowers:brainstorming` prilagođen radu bez nadzora; sva pitanja odjednom, numerisana, sa predloženim odgovorom, samo za ono što se ne vidi iz taska, komentara, dokumenata ni koda; izlaz je blok `<questions>` ili blok `<plan>`.
- `IMPLEMENT_SYSTEM_APPEND`: radi po planu ili ispravlja nalaze reviewa; za ono što task, komentari ni plan ne pokrivaju ne pogađa nego vraća `<questions>`; uvek commituje svoj rad na trenutnoj grani pre kraja, i kad staje sa pitanjima; na kraju izveštaj.

`buildFixPrompt` (ciklusi 2 i 3) je `buildPrompt` sa planom plus presuda, putanja izveštaja i blokovi Must fix i Should improve prethodnog reviewa, sa zadatkom da ispravi sve nalaze, a za pogrešan nalaz da objasni zašto u izveštaju.
- `REVIEW_SYSTEM_APPEND`: bez izmena osim izveštaja; nikad ne pita korisnika; završna poruka ima `<verdict>`, `<must_fix>` i `<should_improve>`.

`buildReviewPrompt` počinje sa `/attack-review implementation`, jer skill ima `disable-model-invocation: true` i radi samo na eksplicitan poziv. Dodaje task kao zahteve, commite grane od bazne grane kao predmet reviewa, redni broj reviewa, plan i putanju izveštaja. Provereno 2026-12-09: `claude -p` pokreće korisnički skill tim pozivom.

## Argumenti

`-p --output-format stream-json --verbose --model --effort --permission-mode acceptEdits --allowedTools --disallowedTools --mcp-config --strict-mcp-config --append-system-prompt -- <prompt>`. Liste alata su u [../security.md](../security.md).

## Proces (`runClaude`)

- `spawn` sa `detached: true` (sopstvena grupa), stdin zatvoren, okruženje bez `ANTHROPIC_API_KEY` i `ANTHROPIC_AUTH_TOKEN`.
- Svake sekunde zove `shouldCancel`; na otkazivanje ili timeout: `SIGTERM` grupi, posle 5 s `SIGKILL`.
- Posle izlaza glavnog procesa grupa dobija `SIGKILL`, a rezultat se određuje posle 500 ms ili na `close`.
- Izuzetak u `onEvent` ili `shouldCancel` gasi proces i daje `failed`.
- Svaki neprazan red stderr-a je događaj `stderr`.

## Parsiranje

| `type` u JSON redu | `RunEvent.kind` |
| --- | --- |
| `system` | `system` (tekst je `subtype`) |
| `assistant` | `tool_use` ako ima `tool_use` blok, inače `assistant`; ulaz alata se seče na 300 znakova |
| `user` sa `tool_result` | `tool_result` |
| `result` | `result` |
| `rate_limit_event` | `rate_limit` |

Red koji nije JSON objekat se odbacuje.

## Ishod (`OutcomeTracker.finish`)

Redom: otkazan daje `canceled`; timeout daje `failed` ("timeout 45 min"); izlaz 0 sa `result` koji nije `is_error` daje `succeeded`; ako je viđen `rate_limit_event` sa `status: rejected`, ishod je `limited` sa `resetsAt`; inače `failed` sa tekstom rezultata ili kodom izlaza.

## Testovi

`runner/prompt.test.ts`, `runner/parseClaude.test.ts`, `runner/spawnClaude.test.ts` (lažni CLI `test/fake-claude.mjs`).
