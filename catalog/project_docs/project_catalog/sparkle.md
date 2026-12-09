---
last_commit: 2026-10-22
---
# sparkle
<!-- auto:start -->
**Putanja:** `/home/flylord/projects/sparkle`

**Stack:** @tanstack/react-query ^5.90.21, react ^19.2.0, react-dom ^19.2.0, tailwindcss ^4.2.1, typescript ~5.9.3, vite ^7.3.1, react-dom ^19.2.8, @nestjs/core ^11.0.1, typeorm ^0.3.28, typescript ^5.7.3, @tanstack/react-query ^5.102.3, react ^19, axllent/mailpit, mariadb:11.4, phpmyadmin/phpmyadmin

| Servis | Image | Port (host:kontejner) | Lokalno | Fajl |
|---|---|---|---|---|
| db | mariadb:11.4 | 3040:3306 | http://localhost:3040 | `Dockers/docker-compose.yml` |
| phpmyadmin | phpmyadmin/phpmyadmin | 8040:80 | http://localhost:8040 | `Dockers/docker-compose.yml` |
| mailer | axllent/mailpit | 1040:1025, 8041:8025 | http://localhost:1040, http://localhost:8041 | `Dockers/docker-compose.yml` |

| Dev servis | Port | Lokalno | Fajl |
|---|---|---|---|
| app/admin-dashboard (vite) | 4003 | http://localhost:4003 | `app/admin-dashboard/vite.config.ts` |
| app/backend (PORT) | 4000 | http://localhost:4000 | `app/backend/.env` |
| app/backend (PORT) | 4000 | http://localhost:4000 | `app/backend/.env.example` |
| app/guest-form (vite) | 4001 | http://localhost:4001 | `app/guest-form/vite.config.ts` |
| app/hotel-dashboard (vite) | 4002 | http://localhost:4002 | `app/hotel-dashboard/vite.config.ts` |
| app/ui-shared (vite) | 4004 | http://localhost:4004 | `app/ui-shared/vite.config.ts` |
<!-- auto:end -->

## Kratak pregled

Sparkle: multi-tenant platforma za naručivanje pranja veša u hotelima. Jedan NestJS API i tri React aplikacije: gostinska forma bez logina do koje se stiže QR kodom, panel za hotelsko osoblje i Sparkle admin panel.

## Šta je urađeno

- **Gostinska forma** (`app/guest-form`): narudžba preko QR koda, bez prijave.
- **Hotel panel** (`app/hotel-dashboard`) i **Sparkle admin** (`app/admin-dashboard`): narudžbine, katalog usluga, podešavanja, centar notifikacija.
- **Backend** (`app/backend`): NestJS 11, TypeORM nad MariaDB, REST pod `/api/v1`, Swagger na `/api/docs`. Moduli: auth, tenants, orders, catalogue, qr, queue, realtime, notifications, mail, settings, legal.
- **Realtime**: `/api/v1/stream` za oba panela, sa povratkom na polling na 60 sekundi.
- **Telegram** poruka za preuzimanje veša, sa ponavljanjem i prikazom greške u admin centru notifikacija.
- Zajedničke komponente u `app/ui-shared`, Orval klijenti generisani iz OpenAPI specifikacije u `app/api-client` (`npm run contract`).
- Testovi: unit i Testcontainers integracioni, plus Playwright u `app/e2e`.

## Pokretanje

```bash
cp Dockers/.env.example Dockers/.env
cp app/backend/.env.example app/backend/.env
cd Dockers && docker compose up -d && cd ..
cd app
npm install
npm run migration:run --workspace backend
npm run create-admin --workspace backend -- admin@example.com 'a-long-password'
npm run dev
```

`scripts/app-manager.sh start` radi isto i podiže kontejnere. Sve `npm run` komande idu iz `app/`, ne iz korena repoa.

## Adrese

- Test: nije nađeno.
- Produkcija: četiri vhosta. `https://backend.sparkle.mybench.net` (Node pod PM2, jedini host koji proksira), `https://guest.sparkle.mybench.net`, `https://hotel.sparkle.mybench.net`, `https://admin.sparkle.mybench.net` (statički bundle-ovi) (izvor: `README.md`).

## Posebno

- Deploy radi samo Human (`scripts/deploy.py`, kredencijali van repoa preko `--env`); Claude ga nikad ne pokreće.
- `CLAUDE.md` je zastareo: kaže da aplikacije još nema, a kod postoji u `app/`.
- Prototip `docs/sparkle_design.html` je izvor istine za ekrane, tekstove i obim funkcija; specifikacije modula su u `TODO/`, plan rada u `Tasks/`.
- `VITE_API_ORIGIN` se upisuje u bundle pri buildu: promena traži novi build i deploy frontenda.
- Frontendi su cross-origin prema API-ju: `CORS_ORIGIN`, CSP `connect-src` i `img-src` na frontend hostovima, i `proxy_buffering off` na API hostu, inače stream visi.
- Vite serveri koriste `strictPort`: zauzet port puca odmah umesto da pomeri port i pokvari CORS.
- `TZ=UTC` za proces, poslovna zona `APP_TIMEZONE=Pacific/Auckland`, a `hotels.timezone` ima prednost.
- Migracije pre `create-admin`, jer komanda traži seedovanu `super_admin` ulogu. Na produkciji se pokreće kompajlirani `dist/cli/create-admin.js`.
