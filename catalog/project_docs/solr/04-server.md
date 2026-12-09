# 4. Server

## 4.1 Postojeći standalone coreovi

Solr u cloud modu **ne učitava** standalone coreove iz `SOLR_HOME`. Kada se instanca prebaci u cloud mod, svi projekti na njoj prestaju da rade dok se ne migriraju ([poglavlje 7](07-prelazak-sa-standalone.md)).

## 4.2 Instalacija u cloud modu

Solr instaliran kao servis (`install_solr_service.sh`), u `solr.in.sh` te instance (podrazumevano `/etc/default/solr.in.sh`):

```bash
SOLR_MODE="solrcloud"
SOLR_PORT="<port>"
SOLR_HOME="<direktorijum podataka>"
```

Bez `ZK_HOST` Solr podiže ugrađeni ZooKeeper na portu `SOLR_PORT + 1000`. Solr dokumentacija ugrađeni ZooKeeper ne preporučuje za produkciju sa više čvorova. Za jedan čvor radi isto kao lokalni Docker. Za više čvorova koristi se spoljni ZooKeeper ansambl:

```bash
ZK_HOST="zk1:2181,zk2:2181,zk3:2181/solr"
```

Solr na drugoj mašini radi isto: projekat ga gađa preko hosta i porta, svi API pozivi su HTTP.

## 4.3 Upis `security.json`

Posle prvog starta i posle svake izmene fajla:

```bash
solr zk cp file:/putanja/security.json zk:/security.json -z localhost:<SOLR_PORT + 1000>
```

Provera:

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:<port>/solr/admin/info/health
# 401: autentikacija je uključena
curl -s -u '<search>:<lozinka>' http://localhost:<port>/solr/admin/info/health
# {"status":"OK",...}
curl -s -o /dev/null -w '%{http_code}\n' -u '<search>:<lozinka>' 'http://localhost:<port>/solr/admin/collections?action=LIST'
# 403: search korisnik ne sme admin API
curl -s -u '<admin>:<lozinka>' 'http://localhost:<port>/solr/admin/collections?action=LIST'
# {"collections":[...]}
```

## 4.4 Mreža

* Solr port dostupan samo aplikacionim serverima, nikada javno.
* ZooKeeper port (`SOLR_PORT + 1000`) nikada dostupan spolja. ZooKeeper u ovoj postavci nema autentikaciju, a u njemu su `security.json` i svi configsetovi.

[Sadržaj](!index.md)
