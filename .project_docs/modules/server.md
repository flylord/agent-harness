# Server

## Odgovornost

Fastify server za API, SSE tok događaja i statički monitor.

## Ključni fajl

`app/packages/harness/src/server/app.ts`: `buildServer(ServerDeps)`.

## Zavisnosti (`ServerDeps`)

`store`, `pm`, `scheduler` (samo `tick` i `runNow`), `events` (`EventEmitter` sa događajem `run-event`), `staticDir`, `port`, opciono `extraHosts` (dodatni dozvoljeni `Host`).

## Ponašanje

- Rute, validacija i kodovi grešaka: [../api.md](../api.md).
- Provera `Host` i `Origin`: [../security.md](../security.md).
- `forceCloseConnections: true`, pa `server.close()` pri gašenju prekida otvorene SSE tokove.
- Port 0 je podržan za testove: stvarni port se čita iz adrese servera.

## Agenti, workflowi i okidači

`parseAgent`, `parseWorkflow` i `validateLane` u `app.ts` validiraju telo; workflow prolazi `validateWorkflow`, cron linija `isValidCron`. Dva koraka sa istom pozicijom daju 400. `parseLane` za cron liniju postavlja `pmTaskListId` na null, a za `pm_list` liniju `cron` i `cronInstructions` na null. Brisanje agenta koji koristi korak ili workflowa koji koristi linija daje 409. `POST /api/lanes/:id/run` zove `scheduler.runNow`.

## SSE (`streamRun`)

Preuzima odgovor (`reply.hijack()`), registruje slušaoca pre čitanja istorije i bafuje žive događaje dok istorija ne bude poslata, pa šalje bez duplikata (`seq <= last` se preskače). Tok se zatvara posle `event: end` kad run više nije `running`.

## Testovi

`server/app.test.ts`.
