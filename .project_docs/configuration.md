# Konfiguracija

## `data/config.json`

Čita ga `loadConfig` u `app/packages/harness/src/config.ts`. Fajl nije u gitu; pravi se sa `cp config.example.json data/config.json`.

| Polje | Obavezno | Podrazumevano | Namena |
| --- | --- | --- | --- |
| `pmUrl` | da | | URL PM MCP servera |
| `pmToken` | da | | Bearer token za PM; ide i u MCP config agenta |
| `port` | ne | `4780` | Port servera na `127.0.0.1` |
| `claudeBin` | ne | `claude` | Ime ili putanja Claude CLI binarija |

Prazan ili nestring `pmUrl`/`pmToken` zaustavlja pokretanje sa greškom.

`dataDir` nije polje fajla: `main.ts` ga postavlja na `<repo>/data`.

## Podešavanja u bazi

Menjaju se iz GUI stranice Podešavanja preko `PUT /api/settings`, čuvaju se u tabeli `settings`:

- `enabled`: glavni prekidač, podrazumevano isključen
- `workingHours`: `{ start, end }` u `HH:MM` lokalnog vremena ili `null` (uvek); prozor može preći ponoć; `start == end` znači uvek
- `pausedUntil`: postavlja ga harness posle limita, samo za čitanje

## Projekti i linije

Podešavaju se iz GUI-ja (čarobnjak projekta i strana projekta), čuvaju u bazi. Vidi [api.md](api.md).

## Konstante u kodu

| Konstanta | Vrednost | Fajl |
| --- | --- | --- |
| Interval tick-a | 120 s | `orchestrator/scheduler.ts` |
| Timeout runa | 45 min | `orchestrator/runLane.ts` (`RUN_TIMEOUT_MS`) |
| Timeout provere | 10 min | `orchestrator/runLane.ts` (`CHECK_TIMEOUT_MS`) |
| Pauza ako limit nema `resetsAt` | 1 h | `orchestrator/runLane.ts` |
| Gašenje: čekanje schedulera / otkazivanja / tvrdi izlaz | 8 s / 6 s / 17 s | `main.ts` |
