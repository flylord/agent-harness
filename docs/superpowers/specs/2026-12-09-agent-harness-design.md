# Agent harness: dizajn

Datum: 2026-12-09. Odluke iz razgovora 2026-12-08 i 2026-12-09; istraživanja u `reports/` i `research_notes/`.

## Svrha

Lokalni servis na katastrofi koji izvršava razvojne taskove iz produkcijskog project managera (PM) pomoću Claude Code CLI na Max pretplati. Planiranje ostaje kod Human: harness ne pravi taskove.

## Izvor taskova

- PM MCP: `https://pm.mybench.net/mcp`, statičan token iz config fajla.
- Alati koje harness koristi: `list_task_lists`, `get_task`, `list_comments`, `move_task`, `add_comment`.
- PM nema tagove. Task liste su statusi (kanban kolone). Zavisnosti su `predecessorIds`.
- Human u projektu pravi agent liste (npr. "Agent: razvoj"). Premeštanje taska u agent listu je odobrenje za agenta.
- Upis nazad u PM: samo premeštanje taska i jedan komentar po runu.

## Linije rada

- Linija = jedna agent lista u jednom projektu, sa modelom (`opus`, `sonnet`, `haiku`) i effortom (`low`, `medium`, `high`, `xhigh`, `max`) koje Human bira u GUI po vrsti posla. Fable se ne koristi.
- Linija radi jedan task u isto vreme, po redosledu u listi, preskačući taskove čiji prethodnici nisu završeni.
- Više linija radi paralelno. Nema globalnog limita.
- Polling na 120 s.

## Tok taska

1. Harness uzima task iz agent liste i premešta ga u "In Progress".
2. Radi u root-u projekta, na grani koja je tamo checkout-ovana (zamenjeno specom `2026-12-09-planning-phase-design.md`, koji uvodi i planiranje i review).
3. Pokreće `claude -p` sa modelom i effortom linije.
4. Uspeh agenta, pa provera projekta (komanda iz GUI) prolazi, pa harness commituje i premešta task u "In Review" sa komentarom.
5. Neuspeh, timeout od 45 min ili pad provere: task se vraća u agent listu sa komentarom, a SQLite ga pamti kao blokiran dok ga Human ne pusti iz GUI.
6. Potrošen limit (`rate_limit_event` sa `status: "rejected"`): task se vraća u agent listu bez blokade, sve linije pauziraju do `resetsAt`.
- Imena "In Progress" i "In Review" se traže po imenu liste, a GUI ih može pregaziti po projektu.
- Done postavlja Human.

## Pokretanje agenta

- `claude -p --output-format stream-json --verbose`, bez `--bare`.
- Iz okruženja deteta se brišu `ANTHROPIC_API_KEY` i `ANTHROPIC_AUTH_TOKEN`.
- Neuspeh: exit različit od 0 ili `result.is_error`; `result` se traži po tipu.
- `rateLimit.resetsAt` je Unix vreme u sekundama (živi test 2026-12-08).
- Zaustavljanje: proces u sopstvenoj grupi, SIGTERM pa SIGKILL posle 5 s.
- Agent ne commituje i ne pushuje; nikad SSH. (Zamenjeno specom `2026-12-09-branch-review-cycles-design.md`.)
- Prompt nosi pravila za rad bez nadzora: ne staje se ranije, niko ne odgovara na pitanja, bira se najrazumnije tumačenje i navode se pretpostavke.

## Rad

- Radi samo kad je uključen u GUI i, ako je zadato, u radnom vremenu.
- Systemd user servis.

## GUI

- Samo na `127.0.0.1`.
- Runovi (task, linija, model, start, trajanje, status), live log preko SSE sa `Last-Event-ID`, istorija, stop.
- Podešavanja: projekti (putanja repoa, osnovna grana, komanda provere, imena statusnih lista), linije, uključivanje, radno vreme, puštanje blokiranih taskova.

## Struktura

- `app/` pnpm workspace: `packages/shared`, `packages/harness`, `packages/monitor`.
- `data/` (gitignored): `harness.db`, `config.json`, `mcp/`.
- `scripts/`: `app-manager.sh`, `agent-harness.service`.
- Bez `Dockers/`.
