# Pregled

## Svrha

Harness automatski radi taskove iz project managera (PM) uz pomoć Claude Code CLI, bez nadzora. Human piše taskove u PM, harness ih radi u izolovanom git worktree-u i ostavlja commit na grani `agent/task-<id>`, a task premešta u listu za pregled. Merge radi Human.

## Pojmovi

- **Projekat**: PM projekat povezan sa lokalnim repoom (`repoPath`), osnovnom granom, opcionom komandom provere i dve statusne liste (u radu, u pregledu), čuvanim po ID-ju i imenu.
- **Linija (lane)**: jedna PM lista taskova iz koje harness uzima posao, sa izabranim modelom (`opus`, `sonnet`, `haiku`) i effortom (`low` do `max`). Jedna lista može imati najviše jednu liniju.
- **Run**: jedan pokušaj rada na jednom tasku. Statusi: `running`, `succeeded`, `failed`, `canceled`, `lost`, `limited`.
- **Blok**: task koji harness ne uzima dok ga Human ne pusti iz GUI (posle neuspeha ili restarta).

## Mogućnosti

- Periodično uzimanje taskova po linijama, najviše jedan aktivan run po liniji, linije rade paralelno.
- Poštovanje zavisnosti: task se uzima tek kad su svi prethodnici završeni.
- Glavni prekidač, radno vreme i automatska pauza do resetovanja limita.
- Uživo praćenje runa u GUI preko SSE, ručno zaustavljanje runa.
- Komentari u PM sa ishodom runa.
- Zaštita od izmena `.mcp.json` i `.claude/` u worktree-u.

## Granice

- Nema merge-a, push-a ni pull requesta.
- Nema autentifikacije: server sluša samo na `127.0.0.1` i proverava `Host` i `Origin`.
- Jedan korisnik, jedna mašina, jedan proces.
