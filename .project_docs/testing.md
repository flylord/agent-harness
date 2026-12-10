# Testovi

Komanda: `pnpm -C app test` (`vitest run` iz `app/`, bez posebnog vitest config fajla). Nema CI konfiguracije u repou.

## Fajlovi

| Test | Pokriva |
| --- | --- |
| `harness/src/config.test.ts` | obavezna polja i podrazumevane vrednosti |
| `harness/src/db/store.test.ts` | CRUD, `seq` događaja, otkazivanje, blokovi, podešavanja |
| `harness/src/pm/mcpClient.test.ts` | parsiranje MCP odgovora, ponovno povezivanje |
| `harness/src/scheduler/pickTask.test.ts` | redosled, blokirani i zauzeti taskovi, prethodnici |
| `harness/src/orchestrator/scheduler.test.ts` | `isActive`, tick, oporavak izgubljenih runova |
| `harness/src/orchestrator/runLane.test.ts` | ishodi runa sa lažnim PM, git i Claude |
| `harness/src/orchestrator/workflow.test.ts` | koraci, petlja, kapija, izveštaji |
| `harness/src/orchestrator/runSchedule.test.ts` | cron run, ledger, draft PR |
| `harness/src/db/migrateV2.test.ts` | migracija baze na agente i workflowe |
| `harness/src/workflow/validate.test.ts` | validacija workflowa |
| `harness/src/scheduler/cronDue.test.ts` | dospeli cron termini |
| `harness/src/runner/claudeArgs.test.ts` | argumenti po režimu i skillu |
| `harness/src/runner/questions.test.ts` | blok `<questions>` |
| `harness/src/catalog/sync.test.ts`, `findPage.test.ts` | osvežavanje i pronalaženje stranice kataloga |
| `monitor/src/lib/workflowEdit.test.ts` | izmene koraka workflowa |
| `harness/src/runner/prompt.test.ts` | sadržaj prompta |
| `harness/src/runner/parseClaude.test.ts` | parsiranje stream-json i `OutcomeTracker` |
| `harness/src/runner/spawnClaude.test.ts` | proces, timeout, otkazivanje, preko `test/fake-claude.mjs` |
| `harness/src/git/workspace.test.ts` | root projekta, `.gitignore`, provera, commit, zaštićene putanje, na pravim privremenim repoima |
| `harness/src/server/app.test.ts` | rute, validacija, Host/Origin, SSE |
| `shared/src/types.test.ts` | `isModel`, `isEffort` |
| `monitor/src/lib/useRunEvents.test.ts` | spajanje događaja, jsdom |

## Pomoćni alati

- `harness/test/fake-claude.mjs`: lažni CLI, režim bira `FAKE_MODE`.
- `harness/src/pm/fakeClient.ts`: PM klijent u memoriji.

## Praznine

- Nema testova React stranica osim `useRunEvents`.
- Nema testa protiv pravog PM servera ni pravog Claude CLI.
- `main.ts` (sklapanje, gašenje) nema test.
