---
last_commit: 2026-11-29
---
# ponude
<!-- auto:start -->
**Putanja:** `/home/flylord/projects/ponude`

**Stack:** @nestjs/core 12.5.0, typeorm 1.1.3, typescript 7.0.2, @tanstack/react-query 5.107.1, react 19.3.1, react-dom 19.3.1, tailwindcss 4.3.5, vite 8.3.8, axllent/mailpit:v1.33.1, mariadb:10.11.14, qdrant/qdrant:v1.18.0

| Servis | Image | Port (host:kontejner) | Lokalno | Fajl |
|---|---|---|---|---|
| db | mariadb:10.11.14 | 3306:3306 | http://localhost:3306 | `Dockers/docker-compose.yml` |
| qdrant | qdrant/qdrant:v1.18.0 | 6343:6333, 6344:6334 | http://localhost:6343, http://localhost:6344 | `Dockers/docker-compose.yml` |
| mailpit | axllent/mailpit:v1.33.1 | 1025:1025, 2001:8025 | http://localhost:1025, http://localhost:2001 | `Dockers/docker-compose.yml` |

| Dev servis | Port | Lokalno | Fajl |
|---|---|---|---|
| app/api (PORT) | 4200 | http://localhost:4200 | `app/api/.env` |
| app/api (PORT) | 4200 | http://localhost:4200 | `app/api/.env.example` |
<!-- auto:end -->
## Kratak pregled

GTM web aplikacija za prodaju AI pretrage za e-commerce, AI shopping agenata i automatizacije web shopovima u HR, RS, BA, MK, XK, SI i ME. Interni alat za pronalaženje prospekata, vođenje leadova i ponuda. Planovi su u `Docs/`, istraživanja u `reports/` i `research_notes/`.

## Šta je urađeno

- **Faza 1** (jezgro aplikacije): NestJS REST API sa TypeORM migracijama, React web (Vite, TanStack Router i Query, i18next, srpska latinica), pnpm workspace `@gtm/*`.
- **Prijava** sesijom i korisnici (`user:create`).
- **Prospekti**: segmenti, signali, hibridna (Qdrant i embeddings) i SQL pretraga, uvoz iz stare baze `web_shops`, reindeks.
- **Firme i kontakti** sa poreklom podataka.
- **Leadovi** sa mašinom statusa i kontaktima (touches), ponude.
- **ICP profili**: pravila, skorovanje i ponovno skorovanje.
- **Usklađenost**: suppression lista, pravila po zemljama, provera kontakta.
- OpenAPI eksport i generisani klijent, Playwright e2e test.

## Pokretanje

```bash
cd Dockers && docker compose up -d     # Qdrant; MariaDB i Mailpit iz deljenog devdb
cd app && pnpm install
pnpm --filter @gtm/api migration:run
pnpm --filter @gtm/api user:create
```

Aplikacije preko `scripts/app-manager.sh start|stop|restart|status docker|api|web|all`; e2e sa `scripts/app-manager.sh e2e`. Posle izmene kontrolera ili DTO: `scripts/api-codegen.sh`.

## Adrese

- Test: nije nađeno
- Produkcija: nije nađeno (PM2 proces `gtm-api` iz `app/ecosystem.config.cjs`, web kao statički build) (izvor: `.project_docs/local-environment.md`)

## Posebno

- MariaDB i Mailpit rade u deljenom `devdb` kontejneru iz `projects/system/Dockers`; lokalni compose podiže samo Qdrant, ostalo je pod profilom `standalone`.
- Iza TLS proxy-ja mora `TRUST_PROXY=1`, inače sesijski cookie ne prolazi i prijava ne ostaje.
- Bez Qdrant i OpenRouter podešavanja pretraga radi samo nad MariaDB.
- Provere usklađenosti i budžeta su u servisnom sloju, nikad samo u REST ili MCP adapterima. Pravila po zemljama su konfiguracija, ne kod.
- Workeri nikad ne pristupaju bazi direktno, samo preko API.
- Šema se menja samo novim migracijama. Dve migracije su menjane u mestu, pa staru dev bazu treba obrisati i napraviti ponovo.
- `workers/legacy-scrapers/` su stari skreperi, nisu deo aplikacije.
