# Pregled

## Svrha

Harness automatski radi taskove iz project managera (PM) uz pomoć Claude Code CLI, bez nadzora. Human piše taskove u PM, harness za svaki task vodi kroz workflow projekta: podrazumevani prvo planira (nejasan task blokira pitanjima), pa na posebnoj grani taska u root-u projekta radi do tri ciklusa razvoja i reviewa skillom `attack-review` (svaki razvoj se commituje, svaki sledeći ispravlja nalaze prethodnog reviewa), pa pushuje granu, otvara pull request i task premešta u listu za pregled.

## Pojmovi

- **Projekat**: PM projekat povezan sa lokalnim repoom (`repoPath`), osnovnom granom, opcionom komandom provere i dve statusne liste (u radu, u pregledu), čuvanim po ID-ju i imenu.
- **Agent**: globalni zapis sa uputstvom, modelom (`opus`, `sonnet`, `haiku`), effortom (`low` do `max`), opcionim skillom i režimom (`read` ili `write`). Podrazumevana tri su Planer, Developer i Attack reviewer.
- **Workflow**: niz koraka projekta, svaki korak je jedan agent; koraci u petlji se ponavljaju do `maxLoops` puta, a jedan korak petlje je kapija sa `<verdict>`.
- **Linija (lane), okidač**: povezuje workflow sa izvorom posla: PM listom taskova (`pm_list`, jedna lista najviše jedna linija) ili cron izrazom (`cron`, bez taska, ishod ide u ledger i draft PR).
- **Run**: jedan korak workflowa za jedan task ili cron termin; `phase` je režim agenta (`read` ili `write`). Statusi: `running`, `succeeded`, `failed`, `canceled`, `lost`, `limited`.
- **Blok**: task koji harness ne uzima dok ga Human ne pusti iz GUI (posle neuspeha ili restarta).

## Mogućnosti

- Periodično uzimanje taskova po linijama, najviše jedan aktivan run po projektu, linije različitih projekata rade paralelno.
- Poštovanje zavisnosti: task se uzima tek kad su svi prethodnici završeni.
- Prekidač po projektu, radno vreme i automatska pauza do resetovanja limita.
- Uživo praćenje runa u GUI preko SSE, ručno zaustavljanje runa.
- Komentari u PM sa ishodom runa.
- Zaštita od izmena `.mcp.json` i `.claude/` u root-u projekta.

## Granice

- Harness pushuje samo granu taska i otvara pull request; merge radi Human.
- Nema autentifikacije: server sluša samo na `127.0.0.1` i proverava `Host` i `Origin`.
- Jedan korisnik, jedna mašina, jedan proces.
