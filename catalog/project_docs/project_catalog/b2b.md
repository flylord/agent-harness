---
last_commit: 2026-11-21
---
# b2b
<!-- auto:start -->
**Putanja:** `/home/flylord/projects/b2b`

**Stack:** @tanstack/react-query 5.107.1, react 19.3.1, react-dom 19.3.1, tailwindcss 4.3.5, typescript 7.0.2, vite 8.3.8, @nestjs/core 12.5.0, typeorm 1.1.3, axllent/mailpit:v1.33.1, dpage/pgadmin4:9.19.0, postgres:18.7, solr:9.10.0

| Servis | Image | Port (host:kontejner) | Lokalno | Fajl |
|---|---|---|---|---|
| db | postgres:18.7 | 5442:5432 | http://localhost:5442 | `Dockers/docker-compose.yml` |
| pgadmin | dpage/pgadmin4:9.19.0 | 7082:80 | http://localhost:7082 | `Dockers/docker-compose.yml` |
| mailpit | axllent/mailpit:v1.33.1 | 1027:1025, 8027:8025 | http://localhost:1027, http://localhost:8027 | `Dockers/docker-compose.yml` |
| solr | solr:9.10.0 | 8993:8983 | http://localhost:8993 | `Dockers/docker-compose.yml` |

| Dev servis | Port | Lokalno | Fajl |
|---|---|---|---|
| app/api (PORT) | 4100 | http://localhost:4100 | `app/api/.env` |
| app/api (SMTP_PORT) | 1025 | http://localhost:1025 | `app/api/.env` |
| app/api (PORT) | 4100 | http://localhost:4100 | `app/api/.env.example` |
| app/api (SMTP_PORT) | 1025 | http://localhost:1025 | `app/api/.env.example` |
<!-- auto:end -->

## Kratak pregled

B2B portal za naručivanje namenjen distributerima. Svaki klijent dobija sopstveni deployment: server, PostgreSQL bazu, Solr, domen i brending.

## Šta je urađeno

- **NestJS API** (`app/api`): REST sa OpenAPI specom podeljenim po aplikaciji (`app:b2b`, `app:admin`), Orval generiše klijente `@b2b/api-client-b2b` i `@b2b/api-client-admin`.
- **Auth**: sesije u PostgreSQL (connect-pg-simple), Argon2id lozinke, odvojeni login za kupce i osoblje; API razlikuje aplikacije po hostu (`B2B_HOST`, `ADMIN_HOST`).
- **Osoblje i kupci**: korisnici, uloge i dozvole za osoblje; kupci (firme) sa svojim korisnicima i ulogama.
- **Katalog**: stablo kategorija, atributi kategorija, proizvodi, uvoz.
- **Pretraga na Solru**: šema definisana u kodu, srpska analiza teksta, sinonimi i stop reči, outbox red za indeksiranje sa ponovnim pokušajima.
- **Cene**: podešavanja deploymenta, cenovnici, cenovne kategorije i pravila popusta.
- **Admin aplikacija** (`app/admin`) i **B2B portal za kupce** (`app/b2b`, mobile first, srpski): React, Vite, Tailwind, TanStack Router i Query.
- Testovi: Testcontainers sa PostgreSQL i Playwright E2E.

## Pokretanje

```bash
cd Dockers && cp .env.example .env && cd ..
bash scripts/app-manager.sh start all     # Docker, API, b2b, admin
bash scripts/api-codegen.sh               # OpenAPI export i Orval klijenti
```

Otvoriti `http://b2b.localhost:4101` i `http://admin.localhost:4102`; Vite prosleđuje `/api` na API. pnpm komande se pokreću iz `app/`.

## Adrese

- Test: nije nađeno.
- Produkcija: nije nađeno. Plan je PM2, jedan deployment po klijentu (izvor: `CLAUDE.md`).

## Posebno

- Deploy i rad na serveru radi samo Human; Claude samo gradi lokalno.
- API vraća 404 za svaki host osim `B2B_HOST` i `ADMIN_HOST`; aplikacije se otvaraju na `*.localhost` hostovima.
- `SOLR_CORE` u `Dockers/.env` i `SOLR_COLLECTION` u `app/api/.env` moraju imenovati isto jezgro; `b2b_e2e` je jezgro za Playwright.
- Dve PostgreSQL uloge: `b2b_owner` za migracije, `b2b_app` za rad aplikacije bez prava na pravljenje tabela.
- Generisani API klijenti se nikad ne menjaju ručno.
- Jezgro nema logiku vezanu za zemlju (SEF, F-gas, IPS QR, fiskalizacija su moduli po deploymentu); ERP samo kroz `ErpConnector` interfejs.
- Svaka promena oblika modula zahteva ažuriranje `.project_docs/` u istom zadatku.
