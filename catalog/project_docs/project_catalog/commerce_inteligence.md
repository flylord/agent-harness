---
last_commit: 2026-11-18
---
# commerce_inteligence
<!-- auto:start -->
**Putanja:** `/home/flylord/projects/commerce_inteligence`

**Stack:** php >=7.4, typescript ^7.0.2, typescript ^4.3.5, express ^4.18.2, typescript ^4.7.0, typescript ^6.0.2, typescript catalog:, typescript 6.0.3, @prisma/client ^7.10.0, @tanstack/react-query ^5.102.8, next 16.4.2, prisma ^7.10.0, react ^19.3.1, react-dom ^19.3.1, typescript ^6.0.3, clickhouse/clickhouse-server:24.8, clickhouse/clickhouse-server:25.8, ghcr.io/caioricciuti/ch-ui:latest, ghcr.io/umami-software/umami:latest, nats:2.10-alpine, nginx:1.27-alpine, postgres:15-alpine, umami-test:local

| Servis | Image | Port (host:kontejner) | Lokalno | Fajl |
|---|---|---|---|---|
| nats | nats:2.10-alpine | 11400:4222, 11401:8222 | http://localhost:11400, http://localhost:11401 | `Dockers/docker-compose.yml` |
| clickhouse | clickhouse/clickhouse-server:24.8 | 11402:8123, 11403:9000 | http://localhost:11402, http://localhost:11403 | `Dockers/docker-compose.yml` |
| collector | build: ../../Dockers/Config/Dockerfile-pipeline | 11405:8080 | http://localhost:11405 | `Dockers/docker-compose.yml` |
| consumer | build: ../../Dockers/Config/Dockerfile-pipeline | nema | nema | `Dockers/docker-compose.yml` |
| nginx | nginx:1.27-alpine | 11404:80 | http://localhost:11404 | `Dockers/docker-compose.yml` |
| ch-ui | ghcr.io/caioricciuti/ch-ui:latest | 11406:3488 | http://localhost:11406 | `Dockers/docker-compose.yml` |
| db | postgres:15-alpine | nema | nema | `research/trackers/umami/docker-compose.test.yml` |
| umami | umami-test:local | 3100:3000 | http://localhost:3100 | `research/trackers/umami/docker-compose.test.yml` |
| clickhouse | clickhouse/clickhouse-server:25.8 | nema | nema | `research/trackers/umami/docker-compose.test.yml` |
| umami-clickhouse | umami-test:local | 3100:3000 | http://localhost:3100 | `research/trackers/umami/docker-compose.test.yml` |
| umami | ghcr.io/umami-software/umami:latest | 3000:3000 | http://localhost:3000 | `research/trackers/umami/docker-compose.yml` |
| db | postgres:15-alpine | nema | nema | `research/trackers/umami/docker-compose.yml` |
<!-- auto:end -->

## Kratak pregled

Commerce Intelligence: platforma za analizu ponašanja kupaca u online prodavnicama. Za sada postoji samo sloj prikupljanja događaja: browser i serverski događaji idu kroz NATS JetStream u ClickHouse. Preporuke, detekcija namere i dashboardi su planirani, nisu urađeni.

## Šta je urađeno

- **Collector** (Go, `app/pipeline/cmd/collector`): HTTP servis koji validira događaje, određuje `site_id` iz javnog ključa ili serverskog key id (`sites.json`) i objavljuje ih u JetStream.
- **Consumer** (Go, `app/pipeline/cmd/consumer`): čita JetStream i upisuje događaje u ClickHouse tabelu `events` u paketima.
- **Browser tracker** `t.v1.js` (TypeScript, esbuild): pregledi proizvoda, pretrage, akcije u korpi, sa ponovnim pokušajima i budžetom veličine.
- **PHP SDK** `djia/php-analytic-tracker`: serverski događaji (porudžbine, plaćanja, refundacije, prijave) potpisani HMAC.
- **WooCommerce plugin** `ci-woocommerce`: omotač oko SDK, outbox tabela `ci_outbox`, sinhronizacija kataloga, instalacija site koda.
- Lokalni docker stack: nginx servira tracker i test stranicu i prosleđuje `/v1/` na collector; CH-UI kao admin za ClickHouse.

## Pokretanje

```bash
docker network create sharednet
cp Dockers/Config/sites.example.json Dockers/Config/sites.json
(cd app/tracker && npm install && npm run build)
cd Dockers && docker compose up -d
```

`Dockers/.env` mora postojati ručno (nema `.env.example`). Posle izmena u Go kodu: `docker compose up -d --build collector consumer` iz `Dockers/`.

## Adrese

- Test: nije nađeno.
- Produkcija: nije nađeno (produkcioni deploy nije opisan u repou, izvor: `.project_docs/deployment.md`).

## Posebno

- Svaki spoljni servis mora biti open source i self hosted (bez SaaS, Elastic, BSL, SSPL, RSAL licenci), izvor: `Docs/05-decisions-log.md`.
- `app/php-sdk` i `app/woocommerce-plugin/ci-woocommerce` se ogledaju u zasebne GitHub repoe preko `git subtree push`; svaki push `master` gura i oba mirrora. U mirror repoima se nikad ne commituje.
- Collector je i na eksternoj mreži `sharednet`, da kontejneri prodavnica dođu do `http://ci-collector:8080`.
- JetStream dedup prozor je 2 minuta; ClickHouse upiti traže `FINAL` za tačne brojeve dok se merge ne završi.
- `research/trackers/` su tuđi repoi samo za istraživanje; njihovi `CLAUDE.md` se ignorišu, a docker compose fajlovi u njima nisu deo projekta.
