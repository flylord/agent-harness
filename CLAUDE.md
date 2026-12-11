# agent-harness

Lokalni Node/TypeScript servis koji uzima taskove iz project managera, pokreće Claude Code CLI u root-u projekta (planiranje, implementacija, review skillom `attack-review`) i premešta task u pregled. Server sluša samo na 127.0.0.1.

## Dokumenta

- Projekt u PM-u: https://pm.mybench.net/#/projects/41

- Tehnička dokumentacija: `.project_docs/README.md`. Pre izmene Claude čita odgovarajuće stranice u `.project_docs/modules/` i proverava ih prema kodu, a posle značajne izmene ažurira pogođene stranice.
- Spec: `docs/superpowers/specs/2026-12-09-agent-harness-design.md`
- Plan: `docs/superpowers/plans/2026-12-09-agent-harness.md`
- Istraživanja: `reports/` i `research_notes/`

## Komande

- `pnpm -C app install`
- `pnpm -C app test`
- `pnpm -C app build` gradi monitor GUI u `app/packages/monitor/dist`
- Harness se u produkciji pokreće preko `tsx`, bez kompajliranja: `node --import tsx src/main.ts` iz `app/packages/harness`
- `cp config.example.json data/config.json` pa Human upisuje `pmToken` (config nije u gitu)
- `scripts/app-manager.sh install` kopira systemd user unit i radi `daemon-reload`, odbija ako nema `data/config.json`
- `scripts/app-manager.sh start|stop|restart|status` upravlja servisom `agent-harness`
- `scripts/app-manager.sh logs` prati `journalctl --user -u agent-harness -f`
- `scripts/app-manager.sh build` radi `pnpm install` pa `pnpm -C app build`
- Katalog projekata je u `catalog/project_docs/project_catalog/`, osvežava ga skill `project-catalog` (`catalog/tools/catalog/collect.py` i `render.py`), a monitor ga prikazuje u tabu "Katalog" projekta
- Unit ima apsolutnu putanju do Node 26 iz nvm, pa je pri promeni verzije Node-a menja Human

## Pravila

- Human piše, Claude implementira prema planu, task po task.
- Posle svake izmene koda Claude sam radi `pnpm -C app build` (kad je dirnut monitor) i `scripts/app-manager.sh restart`, pa proverava `scripts/app-manager.sh status`. Ne prepušta to Human-u.
- Claude ne pravi grane i ne pushuje. Commit ide na master.
- Bez komentara u kodu osim kad je neophodan, jedna linija.
- Agent radi u root-u projekta, na grani taska `agent/task-<id>-<slug>` koju harness pravi od bazne grane projekta. Root mora biti čist pre runa, a u jednom projektu radi najviše jedan run.
- Tok taska je workflow projekta (agenti, koraci, petlja i kapija se podešavaju u monitoru), a podrazumevani je planiranje, pa do 3 ciklusa razvoja i review skillom `attack-review`. Svaki sledeći razvoj ispravlja sve nalaze prethodnog reviewa. `READY` prekida cikluse ranije.
- Agent uvek commituje svoj rad posle svakog razvoja, na grani taska. Harness commituje ono što agent ostavi necommitovano, pa posao nikad ne ostaje necommitovan u root-u.
- Kad task ide u pregled, harness pushuje granu taska i otvara pull request prema baznoj grani (`gh`). Bazna grana se nikad ne pushuje, a merge radi Human. `NOT READY` posle trećeg reviewa blokira task bez PR-a.
- Claude agent ne sme da menja `.mcp.json` ni išta pod `.claude/` (hooks i MCP serveri se izvršavaju bez trust prompta): harness poredi te fajlove sa stanjem na početku runa, ne komituje ih i blokira task dok Human ručno ne očisti root projekta.
- Zaštita pokriva samo root projekta, ne `~/.claude`: izolacija od njih traži poseban OS nalog ili sandbox, a to Human odlučuje.
- Podaci žive samo u `data/` i nisu u gitu.
