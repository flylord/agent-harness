---
last_commit: 2026-11-26
---
# cv
<!-- auto:start -->
**Putanja:** `/run/media/flylord/external1/projects/cv`

**Stack:** pytest, php >=8.4, doctrine/orm ^3.6, symfony/framework-bundle 8.1.*, twig/twig ^2.12|^3.0, playwright ^1.58.1

| Servis | Image | Port (host:kontejner) | Lokalno | Fajl |
|---|---|---|---|---|
| db | build: ./Config/Dockerfile-db | 3070:3306, 8171:8080 | http://localhost:3070, http://localhost:8171 | `Docker/docker-compose.yml` |
| symfony | build: ./Config/Dockerfile-symfony | 8170:80 | http://localhost:8170 | `Docker/docker-compose.yml` |

| Dev servis | Port | Lokalno | Fajl |
|---|---|---|---|
| cv (MYSQL_PORT) | 3306 | http://localhost:3306 | `.env` |
<!-- auto:end -->
## Kratak pregled

Lični sistem za automatizaciju prijava na poslove. Node crawleri pune MySQL oglasima, Symfony aplikacija služi za trijažu poslova i uređivanje CV podataka, a Claude Code skilovi iz iste baze pišu prilagođene CV-jeve, propratna pisma i materijal za intervjue. Korisnik je vlasnik projekta.

## Šta je urađeno

- **Symfony aplikacija** (`app/`): trijaža poslova po CV profilu kroz statuse i ocene, istraživanje kompanija, uređivanje CV profila, Q&A banka, runde intervjua, LinkedIn nacrti, administracija korisnika.
- **job-crawler** (`CLIs/job-crawler/`): skrejper za LinkedIn, Joberty, Infostud, HelloWorld, Loop, Halo Oglasi i Jooble, filtriran search setovima po profilu.
- **job-add**: dodaje jedan posao sa proizvoljnog URL-a.
- **md-to-pdf**: pretvara generisani Markdown u HTML i PDF.
- **interview-transcribe**: Python CLI za transkripte intervjua.
- **Skilovi** (`.claude/`): CV, cover letter, ocena poklapanja sa oglasom, pitanja za kompaniju.
- `cv_groups/`: opšti CV-jevi po tipu uloge.

## Pokretanje

```bash
cd Docker && docker compose up -d                       # symfony, devdb mora već da radi
docker compose exec symfony composer install
docker compose exec symfony bin/console doctrine:migrations:migrate
docker compose exec symfony bin/console app:user:create
docker compose exec symfony bin/console tailwind:build   # posle izmene app.css
```

Stari `db` kontejner samo uz `docker compose --profile db up -d`. Node alati iz `CLIs/` rade na hostu.

## Adrese

- Test: nije nađeno
- Produkcija: nije nađeno (radi samo lokalno, izvor: `.project_docs/deployment.md`)

## Posebno

- Živa baza nije u ovom stack-u: to je `cv-symfony_db` na deljenom `devdb` serveru (`/home/flylord/projects/system/Dockers/`), preko mreže `sharednet`. Podaci u `Docker/mariadb` su zastarela kopija.
- `sharednet` je `external`; `up` pada ako mreža ne postoji.
- Aplikacija ne skrejpuje i ne generiše dokumente; skilovi nemaju UI. Oglasi postoje samo kao redovi u bazi (`jobs.description`).
- Generisani dokumenti su u `app/public/uploads/jobs/{jobs.directory}/` i Apache ih servira bez Symfony zaštite.
- Doctrine `schema_filter` je allowlist: nova tabela mora da se doda, inače `migrations:diff` predlaže brisanje.
- Front bez npm-a (AssetMapper, Tailwind bundle); `Docker/README.md` je zastareo, veruj `docker-compose.yml`.
- Ne dodavati bind mount za direktorijum koji ne treba da postoji: `up` ga pravi prazan.
