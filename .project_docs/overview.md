# Pregled

## Svrha

Harness automatski radi taskove iz project managera (PM) uz pomoć Claude Code CLI, bez nadzora. Human piše taskove u PM, harness za svaki task prvo planira (nejasan task blokira pitanjima), pa na posebnoj grani taska u root-u projekta radi do tri ciklusa razvoja i reviewa skillom `attack-review` (svaki razvoj se commituje, svaki sledeći ispravlja nalaze prethodnog reviewa), pa pushuje granu, otvara pull request i task premešta u listu za pregled.

## Pojmovi

- **Projekat**: PM projekat povezan sa lokalnim repoom (`repoPath`), osnovnom granom, opcionom komandom provere i dve statusne liste (u radu, u pregledu), čuvanim po ID-ju i imenu.
- **Linija (lane)**: jedna PM lista taskova iz koje harness uzima posao, sa izabranim modelom (`opus`, `sonnet`, `haiku`) i effortom (`low` do `max`). Jedna lista može imati najviše jednu liniju.
- **Run**: jedna faza rada na jednom tasku (`plan`, `implement`, `review`). Statusi: `running`, `succeeded`, `failed`, `canceled`, `lost`, `limited`.
- **Blok**: task koji harness ne uzima dok ga Human ne pusti iz GUI (posle neuspeha ili restarta).

## Mogućnosti

- Periodično uzimanje taskova po linijama, najviše jedan aktivan run po projektu, linije različitih projekata rade paralelno.
- Poštovanje zavisnosti: task se uzima tek kad su svi prethodnici završeni.
- Glavni prekidač, radno vreme i automatska pauza do resetovanja limita.
- Uživo praćenje runa u GUI preko SSE, ručno zaustavljanje runa.
- Komentari u PM sa ishodom runa.
- Zaštita od izmena `.mcp.json` i `.claude/` u root-u projekta.

## Granice

- Harness pushuje samo granu taska i otvara pull request; merge radi Human.
- Nema autentifikacije: server sluša samo na `127.0.0.1` i proverava `Host` i `Origin`.
- Jedan korisnik, jedna mašina, jedan proces.
