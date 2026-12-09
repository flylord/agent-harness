# 8. Česte greške

* **401 na svim zahtevima**: `security.json` nije u ZooKeeperu ili hash ne odgovara lozinki.
* **403 na UPLOAD ili CREATE**: koristi se search korisnik umesto admin korisnika, ili nedostaje pravilo `configsets`.
* **HTTP 200, a ništa se nije desilo**: greška je u poljima `error` ili `failure` JSON odgovora.
* **Kolekcija ne vidi izmenu configseta**: posle UPLOAD nije urađen RELOAD.
* **Sve kolekcije nestale posle restarta Dockera**: obrisan je volume sa `/var/solr`, u kome je i ZooKeeper.
* **HTTP 414 pri pretrazi**: upit je predug za GET, poslati POST formu ([6.7](06-koriscenje.md)).
* **Stari coreovi ne postoje posle prelaska instance u cloud mod**: cloud mod ne učitava standalone coreove, migrirati ih po 7.4.

[Sadržaj](!index.md)
