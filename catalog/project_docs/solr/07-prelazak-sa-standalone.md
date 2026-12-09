# 7. Prelazak postojećih projekata sa standalone na SolrCloud

## 7.1 Šta radi bez izmene koda

* Pretraga i indeksiranje preko `/solr/<ime>/select`, `/solr/<ime>/update`, `/solr/<ime>/get`, ako alias nosi isto ime kao stari core.
* HTTP Basic auth, ako korisnik i lozinka projekta postoje u novom `security.json`.
* Schema API, ako configset projekta ima `mutable=true`.
* Klijentske biblioteke (Solarium, SolrJ `HttpSolrClient`, pysolr i slične) koje gađaju URL corea.

## 7.2 Šta mora da se menja

| Standalone | SolrCloud |
| --- | --- |
| CoreAdmin API: `admin/cores?action=CREATE`, `RELOAD`, `UNLOAD`, `SWAP`, `RENAME` | Collections API: `CREATE`, `RELOAD`, `DELETE`, `CREATEALIAS` |
| kopiranje fajlova u `<core>/conf/` na disku | UPLOAD configseta (zip), pa RELOAD ili nova kolekcija |
| `solr-precreate <core>` ili `SOLR_CORE` u Dockeru | kolekciju pravi alat za deploy preko CREATE |
| `security.json` u `SOLR_HOME` | `security.json` u ZooKeeperu (`solr zk cp`) |
| configset montiran u Docker kontejner | bez mounta, configset ide preko API-ja |
| `core.properties` | ne koristi se |
| `SWAP` dva corea za zamenu indeksa | `CREATEALIAS` |
| jedan korisnik za sve | search korisnik za rad, admin korisnik za deploy |

## 7.3 Pronalaženje mesta za izmenu

U kodu, skriptama i Docker fajlovima projekta:

```bash
ugrep -rn -e 'admin/cores' -e 'CoreAdmin' -e 'core.properties' -e 'solr-precreate' -e 'SOLR_CORE' -e '/conf/' -e 'security.json' <projekat>
```

Svaki pogodak se menja po tabeli 7.2.

## 7.4 Migracija jednog projekta

1. Ažurirati configset projekta: `managed-schema.xml` sa `mutable=false` ([5.1](05-configset.md)) i `luceneMatchVersion` za verziju Solr-a.
2. Napraviti projekat alatom, sa glavnim adminom. Ime projekta je i ime aliasa; ako URL u projektu treba da ostane isti, ime projekta je staro ime corea:
   ```bash
   SOLR_ADMIN_USER=<admin> SOLR_ADMIN_PASSWORD=<lozinka> \
     tools/hosting/solr_create_project.py <projekat> --configset <projekat>/solr/configset --url http://<host>:<port>
   ```
   Alat pravi `<projekat>_a` i `<projekat>_b`, alias, korisnike i pravila ([3.2](03-bezbednost.md)), i ispisuje lozinke.
3. Ako je nova instanca na drugom hostu ili portu, promeniti ih u konfiguraciji projekta.
4. Puni reindeks projekta.
5. Uporediti broj dokumenata sa starim coreom: `/solr/<ime>/select?q=*:*&rows=0`.
6. Zameniti sve iz [7.3](07-prelazak-sa-standalone.md) po tabeli [7.2](07-prelazak-sa-standalone.md) i napraviti alat za deploy šeme po [poglavlju 6](06-koriscenje.md).

[Sadržaj](!index.md)
