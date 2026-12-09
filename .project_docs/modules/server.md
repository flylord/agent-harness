# Server

## Odgovornost

Fastify server za API, SSE tok događaja i statički monitor.

## Ključni fajl

`app/packages/harness/src/server/app.ts`: `buildServer(ServerDeps)`.

## Zavisnosti (`ServerDeps`)

`store`, `pm`, `scheduler` (samo `tick`), `events` (`EventEmitter` sa događajem `run-event`), `staticDir`, `port`, opciono `extraHosts` (dodatni dozvoljeni `Host`).

## Ponašanje

- Rute, validacija i kodovi grešaka: [../api.md](../api.md).
- Provera `Host` i `Origin`: [../security.md](../security.md).
- `forceCloseConnections: true`, pa `server.close()` pri gašenju prekida otvorene SSE tokove.
- Port 0 je podržan za testove: stvarni port se čita iz adrese servera.

## SSE (`streamRun`)

Preuzima odgovor (`reply.hijack()`), registruje slušaoca pre čitanja istorije i bafuje žive događaje dok istorija ne bude poslata, pa šalje bez duplikata (`seq <= last` se preskače). Tok se zatvara posle `event: end` kad run više nije `running`.

## Testovi

`server/app.test.ts`.
