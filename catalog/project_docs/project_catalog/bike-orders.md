---
last_commit: 2026-11-23
---
# bike-orders
<!-- auto:start -->
**Putanja:** `/home/flylord/projects/bike-orders`

**Stack:** php >=8.4, doctrine/orm ^3.7, symfony/framework-bundle 8.1.*, twig/twig ^2.12|^3.0, phpmyadmin/phpmyadmin

| Servis | Image | Port (host:kontejner) | Lokalno | Fajl |
|---|---|---|---|---|
| db | build: ./Config/Dockerfile-mariadb | 31500:3306 | http://localhost:31500 | `Dockers/docker-compose.yml` |
| symfony | build: ./Config/Dockerfile-symfony | 11500:80 | http://localhost:11500 | `Dockers/docker-compose.yml` |
| phpmyadmin | phpmyadmin/phpmyadmin | 11501:80 | http://localhost:11501 | `Dockers/docker-compose.yml` |
<!-- auto:end -->

## Kratak pregled

Aplikacija za zajedničke porudžbine bicikl delova sa sajtova kao što su bike24, bike-components i bike-discount. Vodi porudžbine, naručioce, stavke, pakete i uplate, i računa ko koliko duguje. Symfony 8 sa Twig prikazom i MariaDB bazom.

## Šta je urađeno

- **Porudžbine i obračun**: porudžbine sa stavkama, paketima po sajtu, naručiocima i uplatama; `OrderCalculator` računa zbirove po porudžbini i po osobi, vrednost porudžbine prikazana u EUR.
- **Scraperi sajtova**: iz URL stavke popunjavaju naziv, cenu, stanje i varijacije (boja, veličina) za bike24, bike-components i bike-discount. Stranice se dohvataju kroz Lightpanda headless browser, parsira se JSON-LD.
- **MCP server** na `/mcp` iza bearer tokena: čitanje porudžbina, naručilaca i sajtova, dodavanje stavke (`add_order_item`) i izmena samo zadatih polja stavke (`update_order_item`).
- **Javni pregled** porudžbine preko UUID linka (`/pregled/{uuid}`), bez logina.
- Status stavke (naručeno), masovna korekcija, korisnici sa loginom i komanda za kreiranje admina.

## Pokretanje

```bash
cd Dockers && docker compose up -d
docker compose exec symfony bin/console doctrine:migrations:migrate
docker compose exec symfony bin/console app:create-admin
```

Aplikacija na web portu iz `Dockers/.env`, phpMyAdmin na posebnom portu (vidi auto blok).

## Adrese

- Test: nije nađeno.
- Produkcija: orders.mybench.net. Fajlovi idu u `public_html` tog domena na MyVesta serveru, PHP 8.4, nginx servira statiku iz `public_html` (izvor: `scripts/.env`, `scripts/deploy.sh`).

## Posebno

- Deploy je samo ručan i radi ga Human (`scripts/deploy.sh --go`); Claude ga nikad ne pokreće.
- Na serveru se posle rsync radi `composer dump-env prod`, `tailwind:build` i `asset-map:compile`; `.env*` fajlovi se ne šalju.
- Scraperi zavise od Lightpanda binarnog fajla montiranog iz `Dockers/lightpanda`.
- Šema baze samo kroz Doctrine migracije.
