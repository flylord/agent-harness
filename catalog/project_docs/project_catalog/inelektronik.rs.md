---
last_commit: nema gita
---
# inelektronik.rs
<!-- auto:start -->
**Putanja:** `/home/flylord/projects/inelektronik.rs`

**Stack:** php >=8.4, symfony/framework-bundle 8.1.*, n8nio/n8n, solr:9.11.0

| Servis | Image | Port (host:kontejner) | Lokalno | Fajl |
|---|---|---|---|---|
| backend | build: ./Config/Dockerfile-symfony | 8110:80 | http://localhost:8110 | `Dockers/docker-compose.yml` |
| solr | solr:9.11.0 | 8986:8983 | http://localhost:8986 | `Dockers/docker-compose.yml` |
| n8n | n8nio/n8n | 5680:5678 | http://localhost:5680 | `Dockers/docker-compose.yml` |
<!-- auto:end -->

## Kratak pregled

Demo za ponudu firmi Inelektronik: nova Solr pretraga i AI chat asistent nad njihovim pravim proizvodima, skinutim crawlerom sa njihovog sajta. Jedna stranica sa listom proizvoda, pretragom i chat widgetom.

## Šta je urađeno

- **Crawler** (`app:crawl`): čita sitemap indeks `https://www.inelektronik.rs/xmls/sitemap.xml` i kategorije, sa stranice proizvoda uzima `application/ld+json` (naziv, šifra, cena, stanje, brend, slika, karakteristike) i upisuje JSON katalog. Pristojan prema serveru: pauza između zahteva, poštuje robots.
- **Solr pretraga** (SolrCloud): eDisMax po nazivu, šifri, n-gramima i brendu; ASCII folding (č, ć, š, ž, đ); fuzzy kad nema pogodaka; sinonimi; dodatna oprema rangirana niže; proizvodi na stanju napred. Ajax pretraga dok se kuca.
- **Verzionisane kolekcije**: `products_<YmdHis>` iza aliasa `products` i `products_test`; `app:solr:deploy`, `app:solr:rollback`, `app:index`.
- **AI chat asistent**: widget šalje poruku na n8n Chat Trigger, n8n Agent zove MCP server u Symfony aplikaciji (`symfony/mcp-bundle`, alati `pretraga_proizvoda` i `proizvod`). Odgovor sa linijom `PROIZVODI: <ids>` widget pretvara u kartice preko `/chat/proizvodi`.
- Arhitektura po uzoru na OIDL (Symfony + MCP + n8n), ali bez ijednog njegovog kontejnera ili servisa.

## Pokretanje

```bash
cd Dockers && docker compose up -d
docker compose exec backend php bin/console app:crawl
docker compose exec backend php bin/console app:solr:deploy
docker compose exec backend php bin/console app:index
```

Sajt na `http://localhost:8110`, Solr admin na `http://localhost:8986`, n8n na `http://localhost:5680`.

## Adrese

- Test: nije nađeno.
- Produkcija: nije nađeno. Projekat je demo za ponudu. `www.inelektronik.rs` je sajt klijenta koji crawler čita, ne adresa ovog projekta (izvor: `backend/.env`, `CRAWL_BASE_URL`).

## Posebno

- Nije git repo i nema `.project_docs`; dizajn i planovi su u `docs/superpowers/`.
- Demo ne sme da liči na pravu prodavnicu niti da koristi OIDL infrastrukturu.
- Solr: configset stiže preko API-ja, `security.json` se upisuje u ZooKeeper pri svakom startu (`Dockers/Config/solr/init.sh`); brisanje `Dockers/solr/` briše sve kolekcije.
- n8n workflow i prompt su u `Dockers/Config/n8n`; AI ključ ide u `.env`.
- Kontejner `backend` ima Xdebug 3.4.2.
