---
last_commit: 2026-11-23
---
# klime_marketplace
<!-- auto:start -->
**Putanja:** `/home/flylord/projects/klime_marketplace`

**Stack:** @tanstack/react-query ^5.90.21, react ^19.3.1, react-dom ^19.3.1, tailwindcss ^4.2.1, typescript ~5.9.3, vite ^7.3.1, @nestjs/core ^12.0.0, typeorm ^0.3.28, typescript ^6.0.0, vite ^8.0.0, @tanstack/react-query ^5.101.4, expo ~57.0.25, react 19.2.3, react-native 0.86.3, tailwindcss ^3.4.17, typescript ~6.0.3, @tanstack/react-query ^5.80.7, axllent/mailpit, mariadb:10.11, phpmyadmin:latest, solr:9

| Servis | Image | Port (host:kontejner) | Lokalno | Fajl |
|---|---|---|---|---|
| db | mariadb:10.11 | 3307:3306 | http://localhost:3307 | `Dockers/docker-compose.yml` |
| phpmyadmin | phpmyadmin:latest | 7072:80 | http://localhost:7072 | `Dockers/docker-compose.yml` |
| mailer | axllent/mailpit | 1026:1025, 8025:8025 | http://localhost:1026, http://localhost:8025 | `Dockers/docker-compose.yml` |
| solr | solr:9 | 8985:8983 | http://localhost:8985 | `Dockers/docker-compose.yml` |

| Dev servis | Port | Lokalno | Fajl |
|---|---|---|---|
| Dockers (WEB_PORT) | 7070 | http://localhost:7070 | `Dockers/.env` |
| Dockers (WEB_PORT) | 7070 | http://localhost:7070 | `Dockers/.env.example` |
| app/admin-dashboard (vite) | 3001 | http://localhost:3001 | `app/admin-dashboard/vite.config.ts` |
| app/backend (PORT) | 3000 | http://localhost:3000 | `app/backend/.env` |
| app/backend (PORT) | 3000 | http://localhost:3000 | `app/backend/.env.development` |
| app/backend (PORT) | 3000 | http://localhost:3000 | `app/backend/.env.example` |
| app/backend (PORT) | 3000 | http://localhost:3000 | `app/backend/.env.production` |
| app/backend (PORT) | 0 | http://localhost:0 | `app/backend/.env.test` |
| app/customer-dashboard (vite) | 3004 | http://localhost:3004 | `app/customer-dashboard/vite.config.ts` |
| app/installer-dashboard (npm dev:isolated) | 3103 | http://localhost:3103 | `app/installer-dashboard/package.json` |
| app/installer-dashboard (vite) | 3003 | http://localhost:3003 | `app/installer-dashboard/vite.config.ts` |
| app/supplier-dashboard (vite) | 3002 | http://localhost:3002 | `app/supplier-dashboard/vite.config.ts` |
<!-- auto:end -->

## Kratak pregled

Klimateka: marketplace po uzoru na Uber koji povezuje kupce sa dobavljačima i monterima za uređaje koji se ugrađuju, prvo klima uređaje. Jedan NestJS API sa MariaDB servira četiri React dashboarda (admin, dobavljač, monter, kupac) i Expo aplikaciju za montere.

## Šta je urađeno

- **Porudžbine sa uparivanjem montera**: kupac poručuje, sistem bira montera po dostupnosti, plaćanje (fake mod), praćenje do završetka; podela novca između montera, dobavljača i platforme.
- **AI asistent** (`/assistant/*`): čet preko OpenRoutera za montere, kupce i anonimne posetioce, sa alatima i odobravanjem svake izmene; admin pregled razgovora i preuzimanje razgovora od strane operatera.
- **Monterski deo**: poslovi, kalendar dostupnosti, direktna prodaja ("novi posao"), Promet (promet, trošak, zarada), fakture i troškovi, CRM, recenzije.
- **Mobilna aplikacija za montere** (`app/installer-mobile`, Expo), Android na Google Play (alpha track).
- **Servisni zahtevi** posle kupovine, sa dogovorom termina i eskalacijom; uređaji kupca i garancija.
- **Pretraga preko Solr-a**, geokodiranje preko Nominatima, sinhronizacija kataloga iz ERP-a klijenta.
- Help centar i tiketi, Socket.io notifikacije, email preko SMTP-a; generisani OpenAPI klijent `@klime/api-client`.
- Javni sajt `klimateka_www` (politika privatnosti i brisanje naloga za Google Play).

## Pokretanje

```bash
bash scripts/app-manager.sh start      # docker, backend, svi dashboardi
bash scripts/app-manager.sh status
bash scripts/build-all-apps.sh         # build backenda i četiri dashboarda
```

Promenljive za Docker su opisane u `ENVIRONMENT_VARIABLES.md`.

## Adrese

- Test: nije nađeno.
- Produkcija: API `https://backend.mybench.net` (izvor: `.project_docs/architecture.md`, `app/*-dashboard/.env.production`); dashboardi `admin.mybench.net`, `dobavljaci.mybench.net`, `majstor.mybench.net`, `kupac.mybench.net` (izvor: `app/backend/.env.production`); javni sajt `klimateka.mybench.net` (izvor: `.project_docs/decisions.md`). Backend radi pod pm2 kao `klime-api`, na Node 24 preko nvm (izvor: `.project_docs/deployment.md`).

## Posebno

- Deploy radi samo Human (`scripts/deploy.py`); Claude ga ne pokreće i ne povezuje se na server.
- Node procese nikad tražiti sa `pgrep node`; aplikacije se dodaju u `APP_DIRS`, `APP_PORTS`, `APP_COMMANDS` u `scripts/app-manager.sh`.
- `pm2 restart` zadržava stari interpreter; posle promene Node verzije treba `pm2 kill` i ponovni start iz `ecosystem.config.js`.
- Plaćanja su u fake modu; push, SMS i S3 nisu implementirani.
- `klime.rs` je i dalje upisan u email šablonima, a javni sajt koristi `klimateka.mybench.net`.
- Poslovni obim je u `.kiro/steering/` (gitignored), to je izvor istine vlasnika.
