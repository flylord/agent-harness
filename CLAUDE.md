# agent-harness

Lokalni Node/TypeScript servis koji uzima taskove iz project managera, pokreće Claude Code CLI u zasebnom git worktree-u i premešta task u pregled. Server sluša samo na 127.0.0.1.

## Dokumenta

- Spec: `docs/superpowers/specs/2026-12-09-agent-harness-design.md`
- Plan: `docs/superpowers/plans/2026-12-09-agent-harness.md`
- Istraživanja: `reports/` i `research_notes/`

## Komande

- `pnpm -C app install`
- `pnpm -C app test`

## Pravila

- Human piše, Claude implementira prema planu, task po task.
- Claude ne pravi grane i ne pushuje. Commit ide na master.
- Bez komentara u kodu osim kad je neophodan, jedna linija.
- Podaci žive samo u `data/` i nisu u gitu.
