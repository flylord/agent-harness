# Struktura direktorijuma

```text
agent-harness/
├── app/                         pnpm workspace
│   ├── package.json             skripte test, build, dev:monitor
│   └── packages/
│       ├── harness/
│       │   ├── src/
│       │   │   ├── main.ts      ulazna tačka, sklapanje i gašenje
│       │   │   ├── config.ts    učitavanje data/config.json
│       │   │   ├── db/          schema.ts, store.ts (SQLite)
│       │   │   ├── pm/          client.ts (interfejs), mcpClient.ts, fakeClient.ts (za testove)
│       │   │   ├── scheduler/   pickTask.ts
│       │   │   ├── orchestrator/ scheduler.ts, runLane.ts, comments.ts
│       │   │   ├── runner/      claudeArgs.ts, prompt.ts, spawnClaude.ts, parseClaude.ts
│       │   │   ├── git/         workspace.ts
│       │   │   ├── catalog/     findPage.ts (stranica kataloga po repoPath)
│       │   │   └── server/      app.ts (Fastify)
│       │   └── test/fake-claude.mjs  lažni Claude CLI za testove
│       ├── monitor/
│       │   ├── src/App.tsx, main.tsx
│       │   ├── src/pages/       DashboardPage, ProjectsPage, ProjectPage, RunsPage, RunPage, ProjectCatalog, SettingsPage
│       │   ├── src/lib/         api.ts, useRunEvents.ts, format.ts, ui.tsx, useNow.ts
│       │   └── dist/            build izlaz (nije u gitu)
│       └── shared/src/types.ts  zajednički tipovi
├── catalog/                     katalog lokalnih projekata: project_docs/, tools/ (Python collect.py, render.py), docs/
├── scripts/                     app-manager.sh, agent-harness.service
├── config.example.json          primer konfiguracije
├── data/                        config.json, harness.db, mcp/ (nije u gitu)
├── docs/superpowers/            spec i plan
├── reports/, research_notes/    istraživanja
└── .project_docs/               ova dokumentacija
```

## Granice zavisnosti

- `shared` ne zavisi ni od čega. `harness` i `monitor` ga uvoze kao `@harness/shared`.
- `orchestrator/runLane.ts` dobija sve spoljne efekte kroz `Deps`, pa se testira sa lažnim PM, git i Claude funkcijama.
- `server/app.ts` zavisi samo od `Store`, `PmClient`, `Scheduler.tick` i `EventEmitter`.
- Putanje `data/` i `monitor/dist` računaju se u `main.ts` relativno od samog fajla (četiri nivoa gore je koren repoa).
