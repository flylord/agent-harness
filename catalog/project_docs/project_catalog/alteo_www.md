---
last_commit: nema gita
---
# alteo_www
<!-- auto:start -->
**Putanja:** `/run/media/flylord/external1/projects/alteo/alteo_www`

**Stack:** php >=7.4, php >=8.4, php >=8.1, php ^7.4 || ^8.0, php >=7.4.0, php ^5.2.4|^5.3|^5.4|^5.5|^5.6|^7|^8, solr:9.11.0

| Servis | Image | Port (host:kontejner) | Lokalno | Fajl |
|---|---|---|---|---|
| db | build: ./Config/Dockerfile-mariadb | 3050:3306, 7051:8080, 7052:8025 | http://localhost:3050, http://localhost:7051, http://localhost:7052 | `Dockers/docker-compose.yml` |
| wordpress | build: ./Config/Dockerfile-wordpress | 7050:80 | http://localhost:7050 | `Dockers/docker-compose.yml` |
| solr | solr:9.11.0 | 8983:8983 | http://localhost:8983 | `Dockers/docker-compose.yml` |
<!-- auto:end -->
## Kratak pregled

WordPress i WooCommerce internet prodavnica Alteo, sa skupom sopstvenih DJIA pluginova i temom `djia-theme`. Namenjena kupcima u Srbiji, sa lokalnom dostavom, plaćanjem i fiskalizacijom.

## Šta je urađeno

- WooCommerce prodavnica sa temom `djia-theme` i page builderom `djia-builder`.
- Pretraga i filteri preko Solr (`djia-filter`, kolekcije `alteo_a` i `alteo_b` iza aliasa `alteo`).
- Sinhronizacija kataloga (`djia-catalog-sync`, plan u `docs/superpowers/plans/`).
- Integracija sa Ananas marketplace (`djia-ananas`).
- Dostava preko BEX (`djia-bex`, `alteo-bex-dostava`) i IPS plaćanje (`djia-ips`).
- Raiffeisen kartično plaćanje, eKasa fiskalizacija (`elefakt_ekasa`), cookie saglasnost (`djia-cookie`).
- MCP adapter za WordPress i Query Monitor za razvoj.

## Pokretanje

```bash
cd Dockers && docker compose up -d                     # wordpress i solr
docker compose --profile localdb up -d                 # samo ako se koristi lokalna baza
docker exec alteo-wordpress wp --allow-root djb solr deploy --apply   # Solr šema
```

## Adrese

- Test: nije nađeno
- Produkcija: nije nađeno

## Posebno

- Nema gita u direktorijumu projekta.
- Baza je podrazumevano deljeni `devdb` server preko `sharednet` (`/home/flylord/projects/system/Dockers`); lokalni `db` kontejner radi samo uz profil `localdb` i `DB_HOST=db` u `.env`.
- phpMyAdmin i Mailpit su unutar `db` kontejnera, ne zasebni servisi.
- Solr radi u SolrCloud modu sa `security.json`; kolekcije se prave jednom skriptom `solr_create_project.py` iz local project manager (`project_docs/solr`). Admin Solr nalog koristi samo `wp djb solr deploy`.
- Docker projekat se zove `alteo`, mreža `alteo_internal`.
- `Dockers/mariadb`, `Dockers/backup-*` i fajlovi sa lozinkama ne idu nikome.
