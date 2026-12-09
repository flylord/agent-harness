# Claude runner

## Odgovornost

Sastavlja prompt i argumente, pokreće Claude Code CLI, prevodi stream-json izlaz u `RunEvent` događaje i određuje ishod.

## Ključni fajlovi

- `app/packages/harness/src/runner/prompt.ts`: `buildPrompt`, `SYSTEM_APPEND`
- `app/packages/harness/src/runner/claudeArgs.ts`: `buildClaudeArgs`, `childEnv`, `writeMcpConfig`
- `app/packages/harness/src/runner/spawnClaude.ts`: `runClaude`
- `app/packages/harness/src/runner/parseClaude.ts`: `parseLine`, `OutcomeTracker`

## Prompt

`buildPrompt` sadrži naslov, ID taska, projekat, granu `agent/task-<id>`, osnovnu granu, napomenu da su dokumenti projekta dostupni preko `pm` MCP alata, opis taska i komentare od najstarijeg. `SYSTEM_APPEND` (preko `--append-system-prompt`) kaže agentu da radi bez nadzora, ne staje ranije, ne komituje, ne pushuje, ne koristi SSH, ne menja ništa van radnog direktorijuma i na kraju piše izveštaj.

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
