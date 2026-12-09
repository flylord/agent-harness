---
last_commit: 2026-11-29
---
# gateway_www
<!-- auto:start -->
**Putanja:** `/run/media/flylord/external1/projects/alteo/gateway_www`

**Stack:** php >=8.2, doctrine/orm ^3.7, symfony/framework-bundle 7.4.*

| Servis | Image | Port (host:kontejner) | Lokalno | Fajl |
|---|---|---|---|---|
| db | build: ./Config/Dockerfile-mariadb | 5071:3306, 9011:8080 | http://localhost:5071, http://localhost:9011 | `Dockers/docker-compose.yml` |
| symfony | build: ./Config/Dockerfile-symfony | 9012:80 | http://localhost:9012 | `Dockers/docker-compose.yml` |

| Dev servis | Port | Lokalno | Fajl |
|---|---|---|---|
| Dockers (WEB_PORT) | 9010 | http://localhost:9010 | `Dockers/.env` |
<!-- auto:end -->
## Kratak pregled

Alteo Gateway: Symfony aplikacija (u `app/`) koja preuzima cenovnike dobavljača, normalizuje ih i obračunava cene, pa ih šalje u WooCommerce prodavnicu. Koristi je administrator Alteo prodavnice preko admin web interfejsa.

## Šta je urađeno

- **Uvoz cenovnika** od partnera (XML API, XML sa prijavom, SOAP, posebni adapteri za Kimtec, EWE i Comtrade) u `partner_product`.
- **Katalog i cene**: mapiranje kategorija, marže po proizvodu i kategoriji, PDV, označavanje aktivnih proizvoda.
- **Izvoz u WooCommerce** preko REST API-ja: proizvodi i slike, uz `wp_products` kao ogledalo žive prodavnice.
- Sinhronizacija opisa i mera (težina, dimenzije), čišćenje i ponovno povezivanje proizvoda u prodavnici.
- Admin UI sa korisnicima i ulogama, `event_log` za logovanje.
- Testovi (PHPUnit), PHPStan, Rector i Deptrac.

## Pokretanje

```bash
cd Dockers && docker compose up -d          # samo symfony; baza je deljeni devdb
docker compose exec symfony composer install
docker compose exec symfony php bin/console <komanda>
docker compose exec symfony php bin/phpunit
```

Stara lokalna baza samo uz profil: `docker compose --profile localdb up -d db`.

## Adrese

- Test: nije nađeno
- Produkcija: nije nađeno (postoji `scripts/deploy.py` sa rsync preko SSH, adresa servera dolazi iz spoljnog auth fajla; izvor: `scripts/deploy.py`)

## Posebno

- PHP, MySQL i Composer nisu na hostu; sve ide kroz Docker iz `Dockers/`. Portovi su u `Dockers/.env`, ne verovati brojevima u dokumentaciji.
- Baza je na deljenom `devdb` serveru (mreža `sharednet`); prodavnica je poseban Docker stack.
- Pre svakog izvoza proveriti `wc_endpoint` u lokalnoj bazi: dev gateway je viđen kako gađa produkcionu prodavnicu.
- Komande koje pišu su podrazumevano dry run (`--go` ili `--apply`).
- Stara Yii aplikacija je uklonjena iz `master`, živi na grani `project_with_yii`; ne vraća se.
- Migracije ne smeju da obrišu tabele koje skriva `schema_filter` (`customer`, `customer_order`, `invoice` i slične). Nikad `doctrine:schema:update --force` na pravoj bazi.
- `product_price` je netto; zaokruživanje ide kroz `Php81Math`; `null` mera znači nepoznato, ne 0.
- Izvoz bira id listu unapred, bez `LIMIT`/`OFFSET`.
- `Dockers/README.md` je zastareo (opisuje Yii). Tehnička dokumentacija je u `.project/`.
