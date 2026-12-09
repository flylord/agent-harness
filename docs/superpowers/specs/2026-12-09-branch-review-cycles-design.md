# Grana po tasku, tri ciklusa razvoj i review, pull request

Zamenjuje pravila o grani i commitu iz `2026-12-09-agent-harness-design.md` i `2026-12-09-planning-phase-design.md`. Uzor je rad u projektu kasa (`/home/flylord/projects/kasa/vet_apoteka/kasa`): grana po zadatku, `feat` commit, pa `fix` commit posle svakog pregleda, izveštaji `attack-review` po krugu, PR na GitHub-u, merge radi Human.

## Tok

1. Root projekta mora biti čist. Harness pravi granu `agent/task-<id>-<slug>` od bazne grane projekta, ili nastavlja postojeću granu tog taska.
2. Planiranje kao do sada.
3. Ciklus N (najviše 3): razvoj, pa review skillom `attack-review` nad commitima grane od bazne grane.
   - Ciklus 1 radi po planu, ciklusi 2 i 3 ispravljaju sve Must fix i Should improve nalaze prethodnog izveštaja.
   - Agent commituje posle svakog razvoja. Harness commituje ono što ostane necommitovano, i kad razvoj stane pitanjima, prekidom ili neuspehom.
   - `READY` prekida cikluse.
4. Posle poslednjeg reviewa: `READY` ili `READY WITH MINOR IMPROVEMENTS` znači push grane, `gh pr create` prema baznoj grani i task u "u pregledu" sa linkom PR-a. `NOT READY` znači blokiran task bez pusha i PR-a, a rad ostaje commitovan na grani.
5. Na kraju svakog ishoda root se vraća na baznu granu ako je čist.

## Pravila

- Agent ne pushuje, ne pravi i ne menja grane, ne prepisuje istoriju i ne koristi SSH. Planiranje i review ne commituju.
- Harness pushuje samo granu taska, nikad baznu granu.
- Neuspeh pusha ili PR-a ne blokira task: task ide u pregled, a komentar kaže zašto PR nije napravljen.
- Provera `.mcp.json` i `.claude/` važi i za commite agenta (`protectedChanges` gleda commite od snimka na početku).
