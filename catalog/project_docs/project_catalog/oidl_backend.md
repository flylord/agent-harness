---
last_commit: 2026-11-22
---
# oidl_backend
<!-- auto:start -->
**Putanja:** `/home/flylord/projects/OIDL/oidl_backend`

**Stack:** php >=8.4, doctrine/orm ^3.6, symfony/framework-bundle 8.0.*, twig/twig ^2.12|^3.0, tailwindcss ^3.4.11, axllent/mailpit, ghcr.io/n8n-io/n8n-sandbox-service-api:1.15.0, ghcr.io/n8n-io/n8n-sandbox-service-runner-dind:1.15.0, mysql:8.0.45-debian, n8nio/n8n, phpmyadmin, postgres:16-alpine

| Servis | Image | Port (host:kontejner) | Lokalno | Fajl |
|---|---|---|---|---|
| backend | build: ./Config/Dockerfile-symfony | 8080:80 | http://localhost:8080 | `Dockers/docker-compose.yml` |
| frontend | build: ./Config/Dockerfile-frontend | 8090:80 | http://localhost:8090 | `Dockers/docker-compose.yml` |
| mailer | axllent/mailpit | ?:1025, 8026:8025 | http://localhost:8026 | `Dockers/docker-compose.yml` |
| db | mysql:8.0.45-debian | 6010:3306 | http://localhost:6010 | `Dockers/docker-compose.yml` |
| phpmyadmin | phpmyadmin | 8011:80 | http://localhost:8011 | `Dockers/docker-compose.yml` |
| solr | build: ./Config/Dockerfile-solr | 8984:8983 | http://localhost:8984 | `Dockers/docker-compose.yml` |
| sandbox-certs | ghcr.io/n8n-io/n8n-sandbox-service-api:1.15.0 | nema | nema | `Dockers/docker-compose.yml` |
| sandbox-api | ghcr.io/n8n-io/n8n-sandbox-service-api:1.15.0 | nema | nema | `Dockers/docker-compose.yml` |
| sandbox-runner-1 | ghcr.io/n8n-io/n8n-sandbox-service-runner-dind:1.15.0 | nema | nema | `Dockers/docker-compose.yml` |
| n8n | n8nio/n8n | 5678:5678 | http://localhost:5678 | `Dockers/docker-compose.yml` |
| database | build: None | ?:5432 | nema | `backend/compose.override.yaml` |
| mailer | axllent/mailpit | ?:1025, ?:8025 | nema | `backend/compose.override.yaml` |
| database | postgres:16-alpine | nema | nema | `backend/compose.yaml` |

| Dev servis | Port | Lokalno | Fajl |
|---|---|---|---|
| backend (SOLR_PORT) | 8983 | http://localhost:8983 | `backend/.env` |
| backend (SOLR_PORT) | 8983 | http://localhost:8983 | `backend/.env.dev` |
| backend (SOLR_PORT) | 8983 | http://localhost:8983 | `backend/.env.prod` |
| frontend (SOLR_PORT) | 8983 | http://localhost:8983 | `frontend/.env` |
| frontend (SOLR_PORT) | 8983 | http://localhost:8983 | `frontend/.env.dev` |
| frontend (SOLR_PORT) | 8983 | http://localhost:8983 | `frontend/.env.prod` |
<!-- auto:end -->

## Kratak pregled

OIDL je e-commerce platforma (Odigledolokomotive i Alati i mašine) u migraciji sa starog Symfony 4.4 sistema. Monorepo ima Symfony 8 admin backend pod `/berkut` i Symfony 8 prodavnicu koja iz jednog koda služi dva sajta, OIDL i AIM, nad zajedničkom MySQL bazom i Solr core-om `oidl`.

## Šta je urađeno

- **Admin backend** (`backend/`): proizvodi, slike, kategorije, brendovi, cene i akcije, mega popusti, kupci i ocene, sadržajne stranice, porudžbine, statistika.
- **Dobavljači i crawleri**: feedovi i crawleri pune lager tabele, izmene idu kroz red za ažuriranje proizvoda (`proizvodi` se ne piše direktno), zatim audit i Solr sinhronizacija.
- **Solr pretraga**: indeksiranje iz backenda, sinonimi, analizator pretraga, pretraga u prodavnici.
- **AI opisi proizvoda** preko DeepSeek API-ja.
- **Prodavnica** (`frontend/`): katalog, korpa, checkout, plaćanje karticom (Asseco), članovi, newsletter, dva sajta preko `IS_AIM` i `fl_alat`.
- **AI chat asistent**: n8n Agent zove MCP server u prodavnici (`symfony/mcp-bundle`, putanja `/mcp`); postoji i MCP za backend.
- **Exporti i feedovi**, cron komande, analitika (Commerce Intelligence), Playwright E2E testovi za admin.

## Pokretanje

```bash
docker network create sharednet   # jednom, mreža je external
cd Dockers && docker compose up -d
docker exec oidlback php bin/console <komanda>
docker exec oidlfront php bin/console <komanda>
cd frontend/assets && npm run build
```

Admin na `http://localhost:8080/berkut`, prodavnica na `http://localhost:8090`. Sve PHP komande samo u kontejnerima (host ima PHP 8.1).

## Adrese

- Test: stage backend u direktorijumu `berkut.odigledolokomotive.rs` na deljenom hostu, deploy preko `Scripts/deploy-backend-stage.sh` (izvor: `.project_docs/deployment.md`). `dev.alatiimasine.com` je na listi dozvoljenih MCP hostova (izvor: `.project_docs/modules/storefront-chat-mcp.md`).
- Produkcija: OIDL `https://www.odigledolokomotive.rs`, AIM `https://alatiimasine.com`, cPanel deljeni host sa `ea-php84`; frontend deploy preko `Scripts/deploy-oidl.sh` (u `public_html`) i `Scripts/deploy-frontend-aim.sh`; n8n na `n8n.odigledolokomotive.rs` (izvor: `frontend/.env.prod`, `.project_docs/deployment.md`). Trenutnu produkciju još uvek drži legacy aplikacija, van ovog repoa.

## Posebno

- Samo backend menja šemu (migracije u `backend/migrations/`) i samo backend indeksira Solr; frontend samo čita.
- Upis u `proizvodi` iz crona ili crawlera ide kroz red za ažuriranje, videti `.project_docs/modules/product-update-queue.md`.
- Lokalne vrednosti kredencijala idu u `backend/.env.dev`, nikad `.env.local`. Promena `IS_AIM` traži brisanje keša.
- Deploy skripte su dry run bez `--go` i otvaraju udaljenu vezu: pokreće ih samo Human.
- `Dockers/README.md` je zastareo (pogrešni portovi); `backend/compose*.yaml` (Postgres) se ne koristi.
- MySQL general query log (`Dockers/logs/mysql-query-log.log`) brzo raste.
- Mejlovi na `@odigle.rs` adrese se ne šalju.
