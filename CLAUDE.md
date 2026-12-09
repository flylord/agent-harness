# agent-harness

Lokalni Node/TypeScript servis koji uzima taskove iz project managera, pokreće Claude Code CLI u zasebnom git worktree-u i premešta task u pregled. Server sluša samo na 127.0.0.1.

## Dokumenta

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
- Ponovo korišćen worktree posle odblokiranja taska zadržava nekomitovane izmene prethodnog runa.
- Claude agent ne sme da menja `.mcp.json` ni išta pod `.claude/` (hooks i MCP serveri se izvršavaju bez trust prompta): harness ne pokreće run nad worktree-om sa takvim izmenama i ne komituje ih, task se blokira dok Human ručno ne očisti worktree.
- Zaštita pokriva samo worktree, ne `~/.claude` ni `.claude` glavnog repoa: izolacija od njih traži poseban OS nalog ili sandbox, a to Human odlučuje.
- Podaci žive samo u `data/` i nisu u gitu.
