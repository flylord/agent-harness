# agent-harness: projektna dokumentacija

Lokalni Node/TypeScript servis. Na svaka 2 minuta prolazi kroz uključene linije, uzima prvi slobodan task iz zadate liste u project manageru (PM, preko MCP), pokreće Claude Code CLI u root-u projekta na grani taska kroz workflow projekta (podrazumevani je planiranje, pa do tri ciklusa razvoja i reviewa), pokreće proveru projekta, komituje posle svakog razvoja, pushuje granu, otvara pull request i premešta task u listu za pregled. Cron okidači pokreću workflow bez taska i otvaraju draft pull request. Uz servis ide React monitor GUI koji isti proces servira na `127.0.0.1`.

Poslednja provera prema kodu: 2026-12-10, posle uvođenja agenata i workflowa.

## Delovi sistema

| Deo | Putanja | Uloga |
| --- | --- | --- |
| harness | `app/packages/harness` | Scheduler, orkestracija runa, git, PM klijent, HTTP API, SQLite |
| monitor | `app/packages/monitor` | React SPA: runovi, uživo log, agenti, workflowi i okidači, projekti, podešavanja |
| shared | `app/packages/shared` | Zajednički tipovi (`Project`, `Lane`, `Agent`, `Workflow`, `Run`, `RunEvent`) |

## Sadržaj

- [overview.md](overview.md): svrha, pojmovi, granice
- [architecture.md](architecture.md): komponente, tok podataka, dijagram
- [tech-stack.md](tech-stack.md): jezici, biblioteke, verzije
- [directory-structure.md](directory-structure.md): mapa direktorijuma
- [database.md](database.md): SQLite šema i životni ciklus podataka
- [api.md](api.md): HTTP i SSE rute
- [integrations.md](integrations.md): PM preko MCP, Claude Code CLI, git
- [configuration.md](configuration.md): `data/config.json` i podešavanja u bazi
- [deployment.md](deployment.md): build, systemd servis, gašenje
- [security.md](security.md): zaštitne mere i granice
- [testing.md](testing.md): testovi i kako se pokreću
- [known-issues.md](known-issues.md): uočena ograničenja
- Moduli:
  - [modules/scheduler.md](modules/scheduler.md): tick, aktivnost, izbor taska, oporavak
  - [modules/run-lifecycle.md](modules/run-lifecycle.md): `runLaneOnce`, presuda, komentari
  - [modules/claude-runner.md](modules/claude-runner.md): argumenti, proces, parsiranje stream-json
  - [modules/git-workspace.md](modules/git-workspace.md): root projekta, provera, commit, zaštita `.claude`
  - [modules/pm-client.md](modules/pm-client.md): MCP klijent za PM
  - [modules/server.md](modules/server.md): Fastify server i SSE
  - [modules/monitor.md](modules/monitor.md): GUI
- Tokovi:
  - [workflows/task-to-review.md](workflows/task-to-review.md): od taska u listi do pregleda

## Gde čitati pre izmene

- Agenti, workflowi i okidači: `modules/run-lifecycle.md`, `modules/scheduler.md`, `modules/claude-runner.md`, `modules/monitor.md`
- Logika runa ili statusi: `modules/run-lifecycle.md`, pa `workflows/task-to-review.md`
- Kada se šta pokreće: `modules/scheduler.md`
- Argumenti ili dozvole za Claude: `modules/claude-runner.md`, `security.md`
- Git i root projekta: `modules/git-workspace.md`
- API ili GUI: `api.md`, `modules/server.md`, `modules/monitor.md`
- Šema baze: `database.md` (jedna migracija `migrateV2`, vidi tamo)
- Servis i pokretanje: `deployment.md`, `configuration.md`

## Ostali dokumenti

- Spec i plan (autor Human, nisu deo ove dokumentacije): `docs/superpowers/specs/2026-12-09-agent-harness-design.md`, `docs/superpowers/plans/2026-12-09-agent-harness.md`
- Istraživanja: `reports/` i `research_notes/`

## Neprovereno

- Stvarni oblik odgovora PM MCP alata proveren je samo kroz parser i testove sa lažnim odgovorima, ne protiv živog servera.
- Ponašanje Claude CLI zastavica (`--effort`, `rate_limit_event`) provereno je kroz kod i lažni CLI (`app/packages/harness/test/fake-claude.mjs`); vidi `reports/Provera CLI pretpostavki.md`.
