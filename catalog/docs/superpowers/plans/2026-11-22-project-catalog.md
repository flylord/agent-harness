# Katalog projekata: plan implementacije

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Alat koji skuplja činjenice o projektima i skill koji iz njih i iz dokumentacije projekta piše katalog u `project_docs/project_catalog/`.

**Architecture:** `tools/catalog/collect.py` skenira projekat i upisuje JSON u keš `project_catalog/.data/projects.json`. `tools/catalog/render.py` iz keša deterministički gradi `portovi.md`, `!index.md` i auto blok svake stranice. Skill `project-catalog` poziva oba i piše ručne sekcije.

**Tech Stack:** Python 3.14, PyYAML 6, unittest (pokreće se pytest-om), Claude Code skill (Markdown).

**Spec:** `/home/flylord/projects/local_project_manager/docs/superpowers/specs/2026-11-22-project-catalog-design.md`

## Global Constraints

- Nikad SSH ni povezivanje na servere; remote adrese samo iz fajlova.
- Vrednosti ključeva koji sadrže `PASSWORD`, `SECRET`, `TOKEN`, `KEY`, `PASS` nikad u izlazu.
- Preskače se: `node_modules`, `vendor`, `.git`, `mariadb`, `mysql`, `solr`, `qdrant`, `storage`, `logs`, `dist`, `build`.
- Dubina pretrage unutar projekta: 3.
- Projekat = folder prvog nivoa u `/home/flylord/projects/`; `local_project_manager` se preskače.
- Računaju se svi portovi (docker i dev), svaki sa projektom i servisom; sudar = isti host port u više unosa.
- Slobodni opsezi: 3000 do 9999; nerazrešen port ne blokira opseg.
- Sav tekst: srpski latinica, bez crtica kao interpunkcije (provera `ugrep -c -P '[\x{2013}\x{2014}]'`).
- Komentari u kodu samo kad su neophodni, jedan red.
- `local_project_manager` nije git repo: nema commit koraka.

## Review Focus

- Compose sa `${PORT:-8080}` i bez `.env`: očekuje se 8080, ne prazno. Test u Task 1.
- Port u obliku `"127.0.0.1:3020:3306"` i `"3020-3022:3306"`: host IP se odbacuje, opseg se širi. Test u Task 1.
- `.env` sa lozinkom koja se zove `DB_PASS`: ne sme se pojaviti u JSON-u. Test u Task 1.
- Neispravan YAML u jednom compose fajlu: alat beleži grešku u `errors` i nastavlja. Test u Task 1.
- Osvežavanje jednog projekta ne briše ostale iz keša. Test u Task 3.

---

### Task 1: Compose i env

**Files:**
- Create: `tools/catalog/collect.py`
- Test: `tools/catalog/test_collect.py`

**Interfaces:**
- Produces:
  - `load_env(dirpath: Path) -> dict[str, str]`: `.env.example` pa `.env` preko njega.
  - `interpolate(value: str, env: dict) -> str | None`: `${X}`, `${X:-d}`, `$X`; `None` ako ostane nerazrešeno.
  - `is_secret(key: str) -> bool`
  - `parse_ports(entry: str | int | dict, env: dict) -> list[dict]`: `{"host": int | None, "container": int, "raw": str}`.
  - `scan_compose(project: Path) -> tuple[list[dict], list[str]]`: servisi `{"file", "service", "image", "build", "ports"}` i greške.

- [ ] **Step 1: Testovi** (`tempfile` projekti, stil kao `tools/hosting/test_solr_create_project.py`)
  - `test_interpolate_default`: `interpolate("${P:-8080}", {}) == "8080"`; `interpolate("${P}", {}) is None`; `interpolate("${P}", {"P": "3020"}) == "3020"`.
  - `test_env_override`: `.env.example` `A=1 B=2`, `.env` `B=3` daje `{"A": "1", "B": "3"}`.
  - `test_is_secret`: `DB_PASS`, `TELEGRAM_BOT_TOKEN`, `API_KEY` su tajne; `DB_PORT` nije.
  - `test_parse_ports`: `"127.0.0.1:3020:3306"` daje host 3020, container 3306; `"3020-3021:3306-3307"` daje dva unosa; `"8983"` daje host `None`, container 8983; long syntax `{"published": 80, "target": 8080}`.
  - `test_scan_compose_project_manager_shape`: `Dockers/docker-compose.yml` sa `db` (`image: mariadb:10.11`, `"${DB_PORT}:3306"`) i `Dockers/.env.example` `DB_PORT=3020` daje servis `db`, image `mariadb:10.11`, host 3020.
  - `test_bad_yaml`: neispravan fajl daje prazan servis spisak i jednu grešku sa putanjom.
- [ ] **Step 2:** `python3 -m pytest tools/catalog -q` pada (modul ne postoji).
- [ ] **Step 3:** Implementacija. Compose fajlovi: `docker-compose*.y*ml` i `compose*.y*ml`, env iz foldera u kom je compose fajl.
- [ ] **Step 4:** `python3 -m pytest tools/catalog -q` prolazi.

### Task 2: Manifesti, dev portovi, adrese, git

**Files:**
- Modify: `tools/catalog/collect.py`
- Test: `tools/catalog/test_collect.py`

**Interfaces:**
- Produces:
  - `scan_manifests(project: Path) -> list[dict]`: `{"file", "kind": "npm"|"composer"|"python", "name", "deps": {pkg: version}}`; samo paketi sa liste `KNOWN` (npr. `@nestjs/core`, `react`, `vite`, `next`, `typeorm`, `express`, `vue`, `php`, `symfony/framework-bundle`, `laravel/framework`, `django`, `fastapi`, `flask`; builder dopunjuje).
  - `scan_dev_ports(project: Path) -> list[dict]`: `{"file", "service", "port": int}` iz `PORT=`/`*_PORT=` u `.env*` (izuzev ključeva koje pokriva compose), `--port N` u npm skriptama, `port:` u `vite.config.*`.
  - `scan_urls(project: Path) -> list[dict]`: `{"url", "file"}` iz `scripts/*`, `.env*`, `ecosystem.config.js`, `*.tpl`, `*.stpl`, `.project_docs/**/*.md`, `README*`; bez `localhost`, `127.0.0.1` i hostova sa liste `THIRD_PARTY` (github.com, npmjs, googleapis, cdn...).
  - `git_info(project: Path) -> dict | None`: `{"last_commit": "YYYY-MM-DD"}` preko `git log -1 --format=%cs`.
  - `collect(project: Path) -> dict`: `{"name", "path", "git", "has_project_docs", "readme", "compose", "manifests", "dev_ports", "urls", "errors", "skipped": str | None}`; `skipped` = `"nema compose ni manifesta"` ako su oba prazna.

- [ ] **Step 1: Testovi**
  - `test_manifest_versions`: `package.json` sa `"@nestjs/core": "^11.0.1"` i `"lodash"` daje samo `@nestjs/core: ^11.0.1`.
  - `test_dev_ports`: `.env` `PORT=3030` i skripta `"vite --port 5173"` daju 3030 i 5173.
  - `test_urls_filter`: `deploy.sh` sa `pm.mybench.net` i `https://github.com/x` daje samo `pm.mybench.net` sa putanjom fajla.
  - `test_skipped`: folder sa samo `.md` fajlovima ima `skipped` postavljen.
  - `test_secret_never_emitted`: `.env` `DB_PASSWORD=hunter2`; `"hunter2" not in json.dumps(collect(p))`.
  - `test_skips_node_modules`: `package.json` u `node_modules/x/` se ignoriše.
- [ ] **Step 2:** Testovi padaju.
- [ ] **Step 3:** Implementacija.
- [ ] **Step 4:** Testovi prolaze.

### Task 3: CLI i keš

**Files:**
- Modify: `tools/catalog/collect.py`
- Test: `tools/catalog/test_collect.py`

**Interfaces:**
- Produces: CLI `python3 tools/catalog/collect.py <ime> | --all [--root DIR] [--cache FILE]`. Podrazumevano `--root /home/flylord/projects`, `--cache /home/flylord/projects/local_project_manager/project_docs/project_catalog/.data/projects.json`. Keš: `{"generated": "YYYY-MM-DD", "projects": {ime: collect()}}`. Ispisuje JSON obrađenih projekata na stdout.
  - `update_cache(cache: Path, results: dict[str, dict]) -> None`

- [ ] **Step 1: Testovi**
  - `test_cache_merge`: keš sa `a` i `b`, osvežavanje `a` ostavlja `b` netaknut.
  - `test_all_skips_self`: `--all` na rootu sa `local_project_manager` i `x` obrađuje samo `x`.
- [ ] **Step 2:** Testovi padaju.
- [ ] **Step 3:** Implementacija (`argparse`).
- [ ] **Step 4:** Testovi prolaze; `python3 tools/catalog/collect.py project_manager` ispisuje servise `db`, `mailer`, `phpmyadmin`, `qdrant` sa portovima 3020, 1025, 8025, 8021, 6020 i dev portove 3030 i 5173.

### Task 4: Renderovanje

**Files:**
- Create: `tools/catalog/render.py`
- Test: `tools/catalog/test_render.py`

**Interfaces:**
- Consumes: keš iz Task 3.
- Produces:
  - `port_rows(cache: dict) -> list[dict]`: `{"port", "project", "service", "kind": "docker"|"dev", "file"}`, sortirano po portu.
  - `free_ranges(ports: set[int], lo=3000, hi=9999) -> list[tuple[int, int]]`
  - `render_ports(cache) -> str`: tabela, sudari označeni sa `**sudar**`, lista nerazrešenih, slobodni opsezi.
  - `render_index(cache, summaries: dict[str, str]) -> str`: tabela projekat (`[[ime]]`), opis, stack, `.project_docs`, poslednji commit; zatim lista preskočenih sa razlogom.
  - `render_auto_block(project: dict) -> str`: tekst između `<!-- auto:start -->` i `<!-- auto:end -->` (stack sa verzijama, tabela servisa: servis, image, port, lokalna adresa `http://localhost:<port>`).
  - `apply_auto_block(page: str, block: str) -> str`: zamenjuje samo sadržaj između markera; ako markera nema, ubacuje blok ispod naslova.
  - CLI: `python3 tools/catalog/render.py [--cache FILE] [--out DIR]` piše `portovi.md` i `!index.md` i osvežava auto blok na postojećim stranicama; `summaries` čita iz prvog pasusa sekcije `## Kratak pregled` svake stranice.

- [ ] **Step 1: Testovi**
  - `test_collision`: dva projekta na 5173 daju oba reda i `**sudar**`.
  - `test_free_ranges`: zauzeti `{3000, 3005}` u opsegu 3000 do 3010 daju `[(3001, 3004), (3006, 3010)]`.
  - `test_unresolved_not_blocking`: port `None` ide u listu nerazrešenih, ne u opsege.
  - `test_apply_auto_block_keeps_manual`: stranica sa `## Šta je urađeno\nmoj tekst` posle bloka zadržava `moj tekst`.
  - `test_no_dashes`: izlaz `render_ports` i `render_index` nema U+2013 ni U+2014.
- [ ] **Step 2:** Testovi padaju.
- [ ] **Step 3:** Implementacija.
- [ ] **Step 4:** `python3 -m pytest tools/catalog -q` prolazi.

### Task 5: Skill `project-catalog`

**Files:**
- Create: `/home/flylord/.claude/skills/project-catalog/SKILL.md`

**Interfaces:**
- Consumes: CLI iz Task 3 i Task 4.

- [ ] **Step 1:** Napisati `SKILL.md` (frontmatter `name: project-catalog`, `description` sa okidačima "/project-catalog", "katalog projekata", "slobodni portovi"). Sadržaj, kratko:
  1. `<ime>`: pokreni `collect.py <ime>`. `all`: jednom pitaj Humana, pa `collect.py --all` i po jedan subagent po projektu za korake 2 i 3.
  2. Čitaj `.project_docs/README.md`, pa stranice o arhitekturi, modulima i deploymentu; bez njih `README*`, `CLAUDE.md`, ulazne tačke koda.
  3. Stranica `project_catalog/<ime>.md`: frontmatter `last_commit`; naslov; auto blok (prazan, puni ga render); `## Kratak pregled` (2 do 3 rečenice); `## Šta je urađeno` (funkcionalnosti, npr. AI Chat, RAG); `## Pokretanje`; `## Adrese` (test i produkcija iz `urls`, sa izvornim fajlom; treće strane izbaci; nenađeno piši "nije nađeno"); `## Posebno`.
  4. Postojeća stranica: ako je `last_commit` isti, ručne sekcije se ne diraju. Ako se razlikuje, predloži izmene u chatu i pitaj pre upisa.
  5. Pokreni `render.py`.
  6. Proveri crtice (`ugrep -c -P '[\x{2013}\x{2014}]'`) i tajne (nijedna vrednost iz `.env` ključeva tajni) u svim izmenjenim fajlovima.
  - Zabrane: nikad SSH, nikad deploy skripte, nikad tajne.
- [ ] **Step 2:** `ugrep -c -P '[\x{2013}\x{2014}]' ~/.claude/skills/project-catalog/SKILL.md` daje 0.

### Task 6: Uzorak `project_manager`

- [ ] **Step 1:** Pokrenuti skill za `project_manager`.
- [ ] **Step 2:** Proveriti: `project_catalog/project_manager.md`, `portovi.md`, `!index.md` postoje; stranica pominje AI Chat asistenta i RAG; produkcija `pm.mybench.net`; verzije NestJS i React odgovaraju `app_nest/*/package.json`; 0 crtica.
- [ ] **Step 3:** Predati Humanu na pregled. Ostali projekti tek posle odobrenja.
