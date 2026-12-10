# Claude runner

## Odgovornost

Sastavlja prompt i argumente, pokreće Claude Code CLI, prevodi stream-json izlaz u `RunEvent` događaje i određuje ishod.

## Ključni fajlovi

- `app/packages/harness/src/runner/prompt.ts`: `buildStepPrompt`, `agentSystemAppend`, `parseQuestions`, `parsePlan`, `parseReview`, `parseNoWork`
- `app/packages/harness/src/runner/defaultAgents.ts`: uputstva podrazumevanih agenata
- `app/packages/harness/src/runner/claudeArgs.ts`: `buildClaudeArgs`, `childEnv`, `writeMcpConfig`
- `app/packages/harness/src/runner/spawnClaude.ts`: `runClaude`
- `app/packages/harness/src/runner/parseClaude.ts`: `parseLine`, `OutcomeTracker`

## Prompt

`buildStepPrompt` pravi prompt koraka workflowa: `/<skill>` kao prvi red kad agent ima skill, projekat, root i granu, task (naslov, ID, opis, komentari od najstarijeg) ili kod crona uputstvo i ledger, za write agenta i za svaki korak posle prvog write koraka commite grane od bazne grane (`git diff <base>...HEAD`), krug petlje, izlaz prvog koraka, izlaz prethodnog koraka (sa putanjom izveštaja kad je sačuvan) i izlaz provere kad je pala.

System prompt (`agentSystemAppend`, preko `--append-system-prompt`) su zajednička pravila (rad bez nadzora, bez pusha, grana, prepisivanja istorije, SSH i izmena van radnog direktorijuma, `.mcp.json` i `.claude/`), uputstvo agenta, a za read agenta i pravilo da ne menja fajlove i da je završna poruka njegov izlaz.

Podrazumevani agenti (`defaultAgents.ts`): Planer (pitanja ili `<plan>`), Developer (radi po planu ili ispravlja nalaze, uvek commituje, `<questions>` umesto pogađanja) i Attack reviewer (skill `attack-review`, "Review the implementation.", ne menja fajlove, završna poruka ima `<verdict>`, `<must_fix>` i `<should_improve>`; izveštaj u `docs/reviews/` piše harness). Skill ima `disable-model-invocation: true` i radi samo na eksplicitan poziv `/attack-review`; provereno 2026-12-09.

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
