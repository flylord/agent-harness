# Katalog projekata: dizajn

## Namera

Human razvija oko 40 projekata u `/home/flylord/projects/`. Katalog u `project_docs/project_catalog/` (Obsidian vault `local_project_manager`) služi za tri stvari:

1. nalaženje slobodnih portova za novi projekat,
2. listu svih projekata,
3. podsetnik šta je u projektu tačno urađeno (npr. AI Chat asistent i RAG nad dokumentacijom u `project_manager`).

## Ciljevi

- Zbirna tabela portova svih projekata, sortirana po broju, sa označenim sudarima.
- Indeks projekata, jedan red po projektu.
- Stranica po projektu: tech stack sa verzijama (NestJS, React, MariaDB...), Docker image, portovi, lokalne adrese, test i produkcione adrese, šta je urađeno, kako se pokreće, posebnosti.
- Ponovljivo: kad se projekat promeni, ponovno pokretanje osvežava činjenice bez gubljenja ručno pisanog teksta.

## Ne-ciljevi

- Nema povezivanja na servere (SSH zabranjen). Remote adrese dolaze samo iz fajlova u repou.
- Nema lozinki, tokena i ključeva u katalogu, iako ih alat vidi u `.env` fajlovima.
- Katalog ne zamenjuje `.project_docs` projekta; samo ga sažima.

## Anti-ciljevi

- Ručno prepisani portovi ili verzije koji zastare. Brojeve piše samo alat.
- Izmišljene adrese ili funkcionalnosti. Šta nije nađeno u fajlovima piše se kao "nije nađeno".

## Pristupi

1. **Sve ručno, jednom.** Najbolji tekst, ali portovi i verzije zastare. Odbačeno.
2. **Samo skripta.** Uvek tačne činjenice, ali ne zna šta je u projektu urađeno. Odbačeno.
3. **Alat plus skill (izabrano).** Alat izvlači činjenice u JSON, skill ih upisuje u automatski deo stranice i piše opisni deo iz `.project_docs`, README fajla i koda. Human je izabrao ovaj pristup jer traži i tačne verzije i opis funkcionalnosti.

## Delovi

### Alat: `tools/catalog/collect.py`

- Python 3, samo standardna biblioteka plus PyYAML ako je dostupan (inače jednostavan parser za compose).
- Ulaz: putanja do projekta, ili `--all` za sve foldere u `/home/flylord/projects/`.
- Izlaz: JSON na stdout, po projektu:
  - `name`, `path`, `git` (da li je repo, poslednji commit datum)
  - `compose`: servisi, `image`, `ports` (host i kontejner), sa portovima razrešenim iz `.env`, pa iz `.env.example`, pa iz podrazumevane vrednosti `${X:-n}`; nerazrešen port se označi kao takav
  - `manifests`: iz `package.json` (dependencies i devDependencies za poznate frameworke), `composer.json` (php, symfony, laravel...), `requirements.txt`/`pyproject.toml`
  - `dev_ports`: portovi iz `package.json` skripti, `vite.config.*`, `.env*` (`PORT=`, `*_PORT=`)
  - `urls`: domeni nađeni u deploy skriptama, `.env.example`, `ecosystem.config.js`, nginx šablonima i `.project_docs` (regex za hostove i `https?://`)
  - `has_project_docs`, `readme`
  - `skipped`: razlog ako folder nije softverski projekat (nema compose ni manifesta)
- Vrednosti iz `.env` koje liče na tajne (`PASSWORD`, `SECRET`, `TOKEN`, `KEY`) alat nikad ne ispisuje.
- Preskače `node_modules`, `vendor`, `.git`, podatke baza (`mariadb/`, `mysql/`, `solr/`, `qdrant/`).
- Testovi uz alat (`tools/catalog/test_collect.py`, pytest), kao kod postojećeg `tools/hosting`.

### Skill: `project-catalog`

- Mesto: `~/.claude/skills/project-catalog/SKILL.md`, uz ostale korisničke skillove.
- Poziv: `/project-catalog <projekat>` ili `/project-catalog all`.
- Koraci:
  1. Pokreće alat i čita JSON.
  2. Čita `.project_docs/README.md` i stranice o arhitekturi, modulima i deploymentu; bez njih README, `CLAUDE.md` i ulazne tačke koda.
  3. Piše ili osvežava `project_catalog/<projekat>.md`.
  4. Regeneriše `project_catalog/!index.md` (lista projekata) i `project_catalog/portovi.md` (zbirna tabela) iz JSON izlaza za sve projekte.
  5. Proverava da u fajlovima nema crtica kao interpunkcije (`ugrep -c -P '[\x{2013}\x{2014}]'`) ni tajni.
- Za `all` skill obrađuje projekte jedan po jedan (subagent po projektu), da kontekst ne drži više projekata odjednom.

### Stranica projekta

```
# <projekat>
<!-- auto:start -->
Stack, verzije, tabela servisa (servis, image, port, lokalna adresa), komanda za pokretanje
<!-- auto:end -->
## Kratak pregled
## Šta je urađeno
## Adrese
Test: ...  Produkcija: ...  (izvor: fajl u repou)
## Posebno
```

- Deo između `auto` markera skill uvek prepisuje.
- Ostale sekcije skill piše prvi put, a pri osvežavanju ih menja samo ako se nešto u projektu promenilo; ručne izmene Humana ostaju.
- Jezik: srpski latinica, kao `project_docs/solr/`.
- Obsidian linkovi (`[[project_manager]]`) između indeksa, tabele portova i stranica.

### `portovi.md`

Odluka Humana: računaju se **svi** portovi, i Docker i dev (Vite, Nest, `PORT=` iz `.env`), svaki sa onim ko ga koristi (npr. `3030 | project_manager | backend (NestJS, host)`).

Jedna tabela: port, projekat, servis, vrsta (docker, dev), izvor (fajl). Port koji koristi više projekata ima sve korisnike navedene i označen je kao sudar. Nerazrešen port ide u posebnu listu i ne blokira opseg. Na kraju lista slobodnih opsega između zauzetih portova u rasponu 3000 do 9999 (odluka Claudea).

### `!index.md`

Tabela: projekat, kratak opis, stack, ima `.project_docs`, poslednji commit. Posebna lista foldera koje alat preskače, sa razlogom.

## Odluke Claudea (posle provere buildera)

- **Ručne sekcije:** skill ih nikad ne prepisuje sam. U frontmatteru stranice čuva `last_commit` (datum poslednjeg commita pri pisanju). Ako se projekat promenio od tada, predlaže izmene i pita Humana.
- **Keš:** alat upisuje skeniranje u `project_catalog/.data/projects.json`. Osvežavanje jednog projekta menja samo njegov unos; `!index.md` i `portovi.md` grade se iz tog fajla. Kratak opis za indeks skill uzima iz sekcije "Kratak pregled" na stranici.
- **Šta je projekat:** svaki folder prvog nivoa u `/home/flylord/projects/` je jedan projekat. Alat traži compose i manifeste rekurzivno do dubine 3 unutar njega (`Dockers/`, `app_nest/`...), ali to ostaje jedna stranica. `local_project_manager` se preskače.
- **Test ili produkcija:** alat skuplja adrese sa izvornim fajlom; skill odlučuje šta je test, a šta produkcija, i izbacuje adrese trećih strana (npm, GitHub, CDN).
- **`all`:** skill jednom pita Humana pre početka, zatim radi bez prekida.

## Redosled

Prvo `project_manager` kao uzorak koji Human pregleda. Ostali projekti tek posle odobrenja izgleda.

## Ostavljeno builderu

- Tačan regex za domene i lista poznatih frameworka u manifestima.
- Format JSON izlaza u detaljima.
