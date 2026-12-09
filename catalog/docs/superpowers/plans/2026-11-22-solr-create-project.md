# Solr create project Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Skripta koja na serverskom SolrCloud-u pravi configset, kolekciju, alias i korisnike `<p>-search` i `<p>-admin` (način B) i ispisuje njihove lozinke.

**Architecture:** Jedan fajl `solr_create_project.py`: čiste funkcije (validacija, lozinke, zip, pravila), mala klasa `SolrClient` nad `urllib`, i `create_project()` koja izvršava korake i beleži undo akcije za rollback. Testovi koriste lažni klijent, bez pravog Solr-a.

**Tech Stack:** Python 3.10+, samo standardna biblioteka, `unittest`.

**Spec:** `docs/superpowers/specs/2026-11-22-solr-create-project-design.md`

## Global Constraints

* Samo standardna biblioteka.
* Ime projekta: `^[a-z0-9_]+$`. Kolekcija i configset: `<p>_<YmdHis>` u UTC. Regex kolekcija u pravilima: `^<p>_[0-9]{14}$`.
* Lozinke: 32 nasumična znaka iz `secrets`, slova i cifre.
* Glavni admin iz `SOLR_ADMIN_USER` i `SOLR_ADMIN_PASSWORD`.
* Akcije u API pozivima uvek velikim slovima.
* Svaki odgovor: greška ako HTTP nije 2xx ili JSON ima `error` ili `failure`.
* Projekat nema git repo: korak "Commit" se preskače.
* Bez komentara u kodu osim kad je neophodno, bez crtica kao interpunkcije.

## Review Focus

* Projekat već postoji (alias, kolekcija ili korisnik): prekid pre bilo kakve izmene. Test u Task 3.
* Neuspeh u sredini (na primer CREATEALIAS): sve ranije napravljeno se briše obrnutim redom. Test u Task 3.
* HTTP 200 sa `error` u telu: tretira se kao neuspeh. Test u Task 2.
* Pogrešni admin kredencijali (401): jasna poruka, izlaz različit od 0. Test u Task 2.
* Configset direktorijum bez `solrconfig.xml` ili `managed-schema.xml`: greška pre poziva servera. Test u Task 1.

---

### Task 1: CLI, validacija, lozinke, zip

**Files:**
- Create: `tools/hosting/solr_create_project.py`
- Test: `tools/hosting/test_solr_create_project.py`

**Interfaces:**
- Produces: `validate_name(name: str) -> None` (ValueError), `generate_password() -> str`, `collection_name(project: str, now: datetime) -> str`, `zip_configset(path: Path) -> bytes` (ValueError ako fale obavezni fajlovi), `parse_args(argv: list[str]) -> argparse.Namespace`, `main(argv: list[str] | None = None) -> int`.

- [ ] **Step 1: Testovi**
  * `test_validate_name`: `"shop_1"` prolazi; `"Shop"`, `"a-b"`, `""` dižu ValueError.
  * `test_password`: dužina 32, `isalnum()`, dva poziva različita.
  * `test_collection_name`: `collection_name("shop", datetime(2026,11,22,15,24,8,tzinfo=UTC)) == "shop_20261122152408"`.
  * `test_zip_root`: zip od dir sa `conf/solrconfig.xml`, `conf/managed-schema.xml`, `conf/lang/stop.txt` (prosleđen `conf/`) ima imena `solrconfig.xml`, `managed-schema.xml`, `lang/stop.txt`.
  * `test_zip_missing`: bez `managed-schema.xml` diže ValueError.
  * `test_no_args_help`: `main([])` vraća 0 i stdout sadrži `usage:` i `SOLR_ADMIN_USER`.
  * `test_missing_configset`: `main(["shop"])` diže SystemExit sa kodom 2.
- [ ] **Step 2:** `python3 -m unittest tools/hosting/test_solr_create_project.py` → FAIL.
- [ ] **Step 3:** Implementacija. `--configset` i `--url` obavezni; env promenljive i primer u `epilog`.
- [ ] **Step 4:** Isti run → PASS.

### Task 2: SolrClient i pravila

**Files:**
- Modify: `tools/hosting/solr_create_project.py`
- Test: `tools/hosting/test_solr_create_project.py`

**Interfaces:**
- Produces: `class SolrError(Exception)`; `class SolrClient(base_url: str, user: str, password: str)` sa `request(method: str, path: str, params: dict | None = None, body: bytes | None = None, content_type: str | None = None, auth: tuple[str, str] | None = None) -> dict` i `status(path: str, params: dict, auth: tuple[str, str]) -> int` (vraća HTTP kod, ne diže grešku); `project_permissions(project: str, collection: str) -> list[dict]`.

- [ ] **Step 1: Testovi** (lažni server: `http.server` u niti na portu 0)
  * `test_error_in_200`: odgovor 200 `{"error":{"msg":"x"}}` diže SolrError sa `x` u poruci.
  * `test_failure_in_200`: isto za `{"failure":{...}}`.
  * `test_401`: SolrError čija poruka sadrži `401`.
  * `test_basic_auth_header`: server vidi `Authorization: Basic` za zadatog korisnika.
  * `test_permissions`: `project_permissions("shop","shop_20261122152408")` vraća 5 pravila sa imenima `shop-alias`, `shop-collections`, `shop-read`, `shop-configs`, `shop-data`, vrednostima tačno kao u 3.2 (`REGEX:^shop_[0-9]{14}$`, akcije `["CREATE","RELOAD","DELETE"]` itd.), svako sa `admin` u `role`; `shop-data` ima `collection == ["shop_20261122152408"]` i role `["shop-search","shop-admin","admin"]`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implementacija; `wt=json` u svakom zahtevu.
- [ ] **Step 4:** Run → PASS.

### Task 3: create_project, rollback, ispis

**Files:**
- Modify: `tools/hosting/solr_create_project.py`
- Test: `tools/hosting/test_solr_create_project.py`

**Interfaces:**
- Consumes: sve iz Task 1 i 2.
- Produces: `create_project(client: SolrClient, project: str, configset: bytes, now: datetime) -> dict` sa ključevima `alias`, `collection`, `search_user`, `search_password`, `admin_user`, `admin_password`; `main` ga poziva i ispisuje URL, alias, kolekciju i oba para.

Redosled poziva:
1. `GET admin/collections?action=LISTALIASES` i `LIST`, `GET admin/authentication`: postoji alias `<p>`, kolekcija koja odgovara regexu ili korisnik → SolrError, nijedan poziv za izmenu.
2. `POST admin/configs?action=UPLOAD&name=<c>` (octet-stream). Undo: `action=DELETE&name=<c>`.
3. `admin/collections?action=CREATE&name=<c>&numShards=1&replicationFactor=1&collection.configName=<c>`. Undo: `action=DELETE`.
4. `POST admin/authentication` `{"set-user":{...oba...}}`. Undo: `{"delete-user":[...]}`.
5. `POST admin/authorization` `{"set-user-role":{...}}`. Undo: vrednosti `null`.
6. Za svako pravilo, obrnutim redom, `{"set-permission":{...,"before":1}}` kako bi završila ispred svih (indeksi počinju od 1). Undo: iz `GET admin/authorization` naći indekse po imenu i `{"delete-permission":<index>}`, od najvećeg ka najmanjem.
7. `action=CREATEALIAS&name=<p>&collections=<c>`. Undo: `action=DELETEALIAS&name=<p>`.
8. `status()` provere: search na `/<p>/select?q=*:*&rows=0` 200, search na LIST 403, admin projekta na LIST 200; drugačije → SolrError.

Kod SolrError undo lista se izvršava obrnutim redom; neuspeh pojedinačnog undo se ispisuje na stderr i nastavlja; zatim se greška prosleđuje. `main` je hvata i vraća 1.

- [ ] **Step 1: Testovi** (lažni klijent koji beleži pozive i vraća zadate odgovore)
  * `test_happy_path`: redosled akcija kao gore, rezultat ima oba korisnika `shop-search`/`shop-admin` sa lozinkama od 32 znaka.
  * `test_existing_alias`: LISTALIASES sadrži `shop` → SolrError, nema UPLOAD.
  * `test_existing_user`: authentication sadrži `shop-admin` → SolrError, nema UPLOAD.
  * `test_rollback_on_alias_fail`: CREATEALIAS diže SolrError → posle njega pozvani delete-permission ×5, set-user-role null, delete-user, DELETE kolekcije, DELETE configseta, tim redom.
  * `test_verify_fail_rolls_back`: search na LIST vraća 200 → SolrError i rollback uključuje DELETEALIAS.
  * `test_main_prints_credentials`: `main` sa lažnim `create_project` ispisuje oba korisnika i lozinke, vraća 0; bez env promenljivih vraća 1 sa porukom.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implementacija.
- [ ] **Step 4:** Run → PASS; `chmod +x tools/hosting/solr_create_project.py`; `./tools/hosting/solr_create_project.py` ispisuje help.
- [ ] **Step 5:** `ugrep -c -P '[\x{2013}\x{2014}]' tools/hosting/*.py` → 0.
