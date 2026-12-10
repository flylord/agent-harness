# Arhitektura

Jedan Node proces (`app/packages/harness/src/main.ts`) sadrži sve: scheduler, orkestraciju, SQLite skladište, PM klijent i Fastify server koji servira i API i izgrađeni monitor.

## Komponente

```mermaid
flowchart LR
  GUI[Monitor SPA] -- HTTP / SSE --> S[Fastify server]
  S --> DB[(SQLite data/harness.db)]
  S -- validacija linija, liste --> PM[PM MCP server]
  SCH[Scheduler, tick 120 s] --> RL[runLaneOnce i runScheduleOnce]
  RL --> WF[runWorkflow, koraci agenata]
  RL --> DB
  RL -- MCP --> PM
  RL --> GIT[git root, provera, commit]
  RL --> CL[claude -p, stream-json]
  CL -- pm MCP, samo čitanje --> PM
  RL -- RunEvent --> EV[EventEmitter]
  EV --> S
```

## Sklapanje u `main.ts`

1. Pravi `data/`, učitava `data/config.json` (`loadConfig`), otvara `data/harness.db` (`openStore`).
2. Pravi PM klijent (`createMcpPmClient`) i `EventEmitter` za događaje runa.
3. Sastavlja `Deps` (store, pm, `runClaude`, git funkcije, config, `now`, `onEvent`).
4. `recoverLostRuns`: runovi koji su ostali `running` postaju `lost`, task se blokira i vraća u listu linije.
5. Pokreće `Scheduler` i server na `127.0.0.1:<port>`.
6. Na `SIGTERM`/`SIGINT` gasi uredno, vidi [deployment.md](deployment.md).

## Tok podataka

- Scheduler za svaki uključen okidač (liniju) čiji projekat nema aktivan run zove `runLaneOnce` (PM lista) ili `runScheduleOnce` (cron, kad je termin dospeo); vidi [modules/scheduler.md](modules/scheduler.md).
- `runLaneOnce` bira task, premešta ga u listu "u radu", čita root projekta, pokreće korake workflowa linije (svaki je Claude run agenta), sudi o ishodu i piše u PM i bazu (vidi [modules/run-lifecycle.md](modules/run-lifecycle.md)).
- Svaki događaj runa ide u tabelu `run_events` i na `EventEmitter`; SSE ruta ih šalje GUI-ju (vidi [modules/server.md](modules/server.md)).
- Otkazivanje ide preko baze: API postavlja `cancel_requested`, runner ga proverava svake sekunde.

## Konkurentnost

- Scheduler drži mapu `inFlight` po liniji i preskače liniju čiji projekat ima liniju u `inFlight` ili aktivan run u bazi (`runningRunForProject`), jer svi runovi projekta dele root.
- Taskovi koji su već u nekom aktivnom runu prosleđuju se kao zauzeti (`busyTaskIds`).
