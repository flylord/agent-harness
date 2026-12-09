---
last_commit: 2026-11-14
---
# offer_manager
<!-- auto:start -->
**Putanja:** `/home/flylord/projects/offer_manager`

**Stack:** php >=8.4, doctrine/orm ^3.8, symfony/framework-bundle 8.1.*, phpmyadmin/phpmyadmin

| Servis | Image | Port (host:kontejner) | Lokalno | Fajl |
|---|---|---|---|---|
| db | build: ./Config/Dockerfile-mariadb | 30500:3306 | http://localhost:30500 | `Dockers/docker-compose.yml` |
| symfony | build: ./Config/Dockerfile-symfony | 10500:80 | http://localhost:10500 | `Dockers/docker-compose.yml` |
| phpmyadmin | phpmyadmin/phpmyadmin | 10501:80 | http://localhost:10501 | `Dockers/docker-compose.yml` |
<!-- auto:end -->

## Kratak pregled

Offer Manager: mala Symfony aplikacija u kojoj tim objavljuje prodajne ponude kao samostalne HTML stranice. Svaka ponuda dobija privatan URL pod `/offers/` i lozinku, pa je otvara samo klijent kome je poslata.

## Šta je urađeno

- **Ponude sa verzijama** (`/admin/offers`): ime, slug (može da sadrži `/`, npr. `klijent/website`), lozinka i ZIP ili HTML. Svaki upload je nova verzija; stare verzije se čuvaju, mogu da se preuzmu i vrate kao trenutne.
- **Bezbedan upload** (`OfferArchive`): odbija `..`, apsolutne putanje i symlinkove, preskače `.php`, `.phtml`, `.phar`, `.htaccess`, limiti raspakivanja, čišćenje posle greške.
- **Javne stranice pod lozinkom** (`/offers/{slug}/`): forma za lozinku, otključavanje u sesiji, rate limit po IP i slugu, `X-Robots-Tag: noindex`, fajlovi se služe tek posle otključavanja.
- **Korisnici**: form login, upravljanje korisnicima (samo `ROLE_ADMIN`), promena lozinke, komanda `app:user:create`.
- Twig plus Tailwind (`symfonycasts/tailwind-bundle`), bez Node builda; PHPStan, Rector, Deptrac slojevi, PHPUnit testovi.

## Pokretanje

```bash
cd Dockers && docker compose up -d            # db i symfony
docker compose --profile admin up -d          # plus phpMyAdmin
docker compose exec symfony php bin/console app:user:create <email> --admin
```

## Adrese

- Test: nije nađeno.
- Produkcija: nije nađeno. Apache na serveru, PHP 8.4 (izvor: `docs/superpowers/specs/2026-11-14-offer-manager-design.md`).

## Posebno

- Deploy je samo ručan i radi ga Human (`scripts/deploy.py`, dry run bez `--go`); Claude ga nikad ne pokreće.
- `uploads/` je van `public/`: fajlovi ponuda idu samo kroz kontroler. Folderi po id ponude (`uploads/offers/<id>/v<n>/`), ne po slugu.
- Slug ne sme biti prefiks drugog sluga; stari slug posle promene vraća 404.
- Lozinka ponude se čuva kao običan tekst namerno (štiti od botova, ne od napadača).
- Dev MariaDB je zaključana na 10.11.14 da prati produkciju.
- UI je na engleskom.
