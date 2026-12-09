# Solr: kreiranje projekta na serveru

## Namena

Python skripta `tools/hosting/solr_create_project.py` na serverskom Solr-u (SolrCloud) pravi za jedan projekat configset, kolekciju, alias i dva korisnika: `<p>-search` i `<p>-admin`. Na kraju ispisuje korisnika i lozinku za oba. Osnova je `project_docs/solr`, poglavlja 3.2 (način B, projektni admin) i 6.4.

## Ciljevi

* Samo način B: `<p>-search` vidi samo kolekcije projekta, `<p>-admin` ima ulogu `<p>-admin` ograničenu pravilima sa `params`.
* Sve preko HTTP API-ja sa glavnim adminom. Ne dira lokalni Docker ni `security.json` u repou.
* Bez argumenata ispisuje help i završava sa kodom 0. Nedostaje li samo jedan obavezan argument, prijavljuje grešku.

## Van obima

Deploy šeme, reindeks, promena lozinke, brisanje projekta.

## Pristupi

* Zajednička uloga `admin` za admin projekta: odbijeno, nalog bi mogao da briše tuđe kolekcije i menja bezbednost.
* Uloga `<p>-admin` sa `params` pravilima: izabrano, svaki projekat ima svog admina i svog search korisnika.
* Izmena `security.json` fajla umesto API-ja: odbijeno, skripta je za server.

## Interfejs

```
tools/hosting/solr_create_project.py <projekat> --configset <dir> --url http://<host>:<port>
```

Glavni admin iz `SOLR_ADMIN_USER` i `SOLR_ADMIN_PASSWORD`. Samo standardna biblioteka.

## Koraci

1. Provera imena (`^[a-z0-9_]+$`). Ako postoji alias `<p>`, kolekcija `<p>_<14 cifara>` ili korisnik `<p>-search`/`<p>-admin`, prekid bez izmena.
2. Zip configseta u memoriji, fajlovi u korenu; UPLOAD kao `<p>_<YmdHis>` (UTC).
3. CREATE kolekcije, `numShards=1`, `replicationFactor=1`, `collection.configName` isto ime.
4. Dve lozinke od 32 nasumična znaka (`secrets`); `set-user` za oba.
5. `set-user-role`: `<p>-search` dobija `<p>-search`, `<p>-admin` dobija `<p>-admin`.
6. Pet pravila iz 3.2 (`<p>-alias`, `<p>-collections`, `<p>-read`, `<p>-configs`, `<p>-data` sa imenom nove kolekcije), ispred svih postojećih pravila, u svakom i uloga `admin`.
7. CREATEALIAS `<p>` na novu kolekciju.
8. Provera: search na `/solr/<p>/select` 200, search na `admin/collections?action=LIST` 403, admin projekta na LIST 200.
9. Ispis URL-a, aliasa, oba korisnika i obe lozinke.

Svaki odgovor se proverava i po poljima `error` i `failure`. Neuspeh bilo kog koraka poništava sve napravljeno, obrnutim redom.

## Ostavljeno graditelju

Raspored koda u funkcije, tekst helpa, format ispisa.
