---
last_commit: 2026-11-22
---
# project_manager
<!-- auto:start -->
**Putanja:** `/home/flylord/projects/project_manager`

**Stack:** @modelcontextprotocol/sdk ^1.32.2, @nestjs/core ^12.0.0, typeorm ^0.3.28, typescript ^6.0.0, @tanstack/react-query ^5.101.2, react ^19.2.6, react-dom ^19.2.6, tailwindcss ^4.3.0, typescript ~6.0.2, vite ^8.0.12, pytest >=8.0, axllent/mailpit, mariadb:10.11, phpmyadmin/phpmyadmin, qdrant/qdrant

| Servis | Image | Port (host:kontejner) | Lokalno | Fajl |
|---|---|---|---|---|
| db | mariadb:10.11 | 3020:3306 | http://localhost:3020 | `Dockers/docker-compose.yml` |
| mailer | axllent/mailpit | 1025:1025, 8025:8025 | http://localhost:1025, http://localhost:8025 | `Dockers/docker-compose.yml` |
| phpmyadmin | phpmyadmin/phpmyadmin | 8021:80 | http://localhost:8021 | `Dockers/docker-compose.yml` |
| qdrant | qdrant/qdrant | 6020:6333 | http://localhost:6020 | `Dockers/docker-compose.yml` |

| Dev servis | Port | Lokalno | Fajl |
|---|---|---|---|
| app_nest/backend (PORT) | 3030 | http://localhost:3030 | `app_nest/backend/.env.development` |
| app_nest/backend (PORT) | 3030 | http://localhost:3030 | `app_nest/backend/.env.example` |
| app_nest/frontend (vite) | 5173 | http://localhost:5173 | `app_nest/frontend/vite.config.ts` |
<!-- auto:end -->

## Kratak pregled

Techoli Project Manager: aplikacija za upravljanje projektima, sa task listama, taskovima, komentarima, fajlovima, evidencijom vremena i Telegram botom. NestJS REST API i React SPA koje servira isti proces.

## Šta je urađeno

- **AI Chat asistent** (`/assistant/*`): panel u SPA i u Telegram botu. Na prirodnom jeziku čita i menja projekte, taskove, komentare, fajlove i vreme, kroz iste alate kao `/mcp`. Model preko OpenRoutera (ZDR), dnevni limit poruka, istorija razgovora u bazi.
- **RAG nad dokumentacijom projekata** (project knowledge): Markdown dokumenti po projektu, sečeni na delove, embedovani preko OpenRoutera i čuvani u Qdrantu (kolekcija `project_docs_hybrid`). Hibridna pretraga: dense vektori plus BM25, spojeni sa RRF. Dokumenti stižu samo preko MCP alata, nema UI.
- **Remote MCP server** na `/mcp` (streamable HTTP, bearer token po korisniku), 30+ alata.
- **Telegram bot**: notifikacije i asistent u četu.
- **Insights**: pregled rada tima za 7, 30 ili 90 dana (samo Team_Lead).
- Uloge Team_Lead, Team_Member, Client; Python CLI klijent (`CLI/pm-cli.py`, HMAC API ključ); OpenAPI spec u `api/` generiše TypeScript klijent.

## Pokretanje

```bash
cd Dockers && cp .env.example .env && docker compose up -d
bash scripts/app-manager.sh start      # docker, NestJS 3030, Vite 5173
```

Otvoriti `http://localhost:5173/`; Vite prosleđuje API pozive na 3030.

## Adrese

- Test: nije nađeno.
- Produkcija: https://pm.mybench.net. NestJS pod pm2 (proces `project-manager`, port 3003) iza MyVesta nginx proxyja (izvor: `.project_docs/deployment.md`).

## Posebno

- Deploy je samo ručan i radi ga Human (`scripts/deploy.py`); Claude ga nikad ne pokreće.
- Produkcioni podaci samo preko `project-manager` MCP alata, nikad preko direktnih API poziva.
- React Router koristi HashRouter; ne prelaziti na BrowserRouter.
- `app_nest/frontend/src/api/generated/` je generisan; posle izmene `api/definitions/*.yaml`: `npm run api:nest`.
- Format datuma svuda d/m/Y.
- MariaDB loguje svaki upit u `Dockers/logs/mysql-query-log.log`, fajl brzo raste.
