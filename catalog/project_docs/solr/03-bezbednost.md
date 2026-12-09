# 3. Bezbednost: `security.json`

```json
{
  "authentication": {
    "class": "solr.BasicAuthPlugin",
    "blockUnknown": true,
    "realm": "<ime>",
    "forwardCredentials": false,
    "credentials": {
      "<search korisnik>": "<hash> <salt>",
      "<admin korisnik>": "<hash> <salt>"
    }
  },
  "authorization": {
    "class": "solr.RuleBasedAuthorizationPlugin",
    "permissions": [
      { "name": "security-edit", "role": "admin" },
      { "name": "security-read", "role": "admin" },
      { "name": "collection-admin-edit", "role": "admin" },
      { "name": "core-admin-edit", "role": "admin" },
      { "name": "config-edit", "role": "admin" },
      { "name": "schema-edit", "role": "admin" },
      { "name": "configsets", "collection": null, "path": ["/admin/configs", "/cluster/configs/*"], "role": "admin" },
      { "name": "all", "role": ["admin", "search"] }
    ],
    "user-role": {
      "<search korisnik>": "search",
      "<admin korisnik>": "admin"
    }
  }
}
```

Dva korisnika po projektu:

* **search**: pretraga, indeksiranje, brisanje dokumenata. Koristi ga aplikacija u radu. Ne može da menja šemu, configset, kolekcije ni bezbednost. Ako ovaj nalog procuri, napadač ne može da obriše kolekciju.
* **admin**: Collections API, Configsets API, bezbednost. Koristi ga samo alat za deploy šeme. Kredencijali se drže odvojeno od kredencijala za pretragu i ne šalju se u frontend ni u runtime keš.

Redosled pravila je bitan: Solr primenjuje prvo pravilo koje se poklapa. `all` mora biti poslednje. Pravilo `configsets` je posebno navedeno, jer `config-edit` ne pokriva upload configseta.

## 3.1 Hash lozinke

Vrednost u `credentials` je `base64(sha256(sha256(salt + lozinka)))`, razmak, `base64(salt)`, gde je salt 32 nasumična bajta. Formula je proverena na postojećem hashu koji Solr prihvata.

```bash
python3 - <<'EOF'
import hashlib, base64, os, getpass
pw = getpass.getpass('Lozinka: ').encode()
salt = os.urandom(32)
h = hashlib.sha256(hashlib.sha256(salt + pw).digest()).digest()
print(base64.b64encode(h).decode() + ' ' + base64.b64encode(salt).decode())
EOF
```

## 3.2 Korisnici za svaki projekat posebno

Svaki projekat na istom Solr-u dobija svoj par korisnika: `<projekat>-search` i `<projekat>-admin`, alias `<projekat>` i tačno dve kolekcije, `<projekat>_a` i `<projekat>_b`. Svaki projekat vidi samo svoje kolekcije.

Sve to pravi alat `tools/hosting/solr_create_project.py` sa glavnim adminom, jednom po projektu. Posle toga projekat glavni admin više ne treba: pravila navode obe kolekcije po imenu, pa se nikada ne menjaju.

### Projekat vidi samo svoje kolekcije

Svaki projekat dobija svoju ulogu za pretragu, i pravilo koje tu ulogu vezuje za kolekcije tog projekta:

```json
"permissions": [
  { "name": "security-edit", "role": "admin" },
  { "name": "security-read", "role": "admin" },
  { "name": "collection-admin-edit", "role": "admin" },
  { "name": "core-admin-edit", "role": "admin" },
  { "name": "config-edit", "role": "admin" },
  { "name": "schema-edit", "role": "admin" },
  { "name": "configsets", "collection": null, "path": ["/admin/configs", "/cluster/configs/*"], "role": "admin" },
  { "name": "<projekat1>", "collection": ["<projekat1>_a", "<projekat1>_b"], "path": "/*", "role": ["<projekat1>-search", "admin"] },
  { "name": "<projekat2>", "collection": ["<projekat2>_a", "<projekat2>_b"], "path": "/*", "role": ["<projekat2>-search", "admin"] },
  { "name": "all", "role": "admin" }
],
"user-role": {
  "<projekat1>-search": "<projekat1>-search",
  "<projekat1>-admin": "admin",
  "<projekat2>-search": "<projekat2>-search",
  "<projekat2>-admin": "admin"
}
```

Pravila, provereno na Solr 9.11:

* Solr upoređuje `collection` u pravilu sa **stvarnim** imenom kolekcije, ne sa imenom aliasa. Pravilo sa `"collection": "<alias>"` ne pušta upit ni kada ide preko aliasa. U pravilu zato moraju biti imena kolekcija (`<alias>_a`, `<alias>_b`).
* Prefiks sa zvezdicom (`"<projekat>_*"`) ne radi, ni `REGEX:` u `collection`. Zvezdica radi samo sama (`"*"`), i tada znači sve kolekcije.
* `"path": "/*"` pokriva i pretragu (`/select`) i indeksiranje (`/update`). Upit preko aliasa prolazi kada je stvarna kolekcija u listi.
* Pravila projekata moraju biti pre pravila `all`. U `all` ostaje samo `admin`, pa search korisnik ne prolazi nigde osim kroz pravilo svog projekta.
* Zato projekat ima samo dve kolekcije sa stalnim imenima. Kolekcija sa novim imenom (na primer `<alias>_<YmdHis>`) ne bi bila u pravilu, a pravilo sme da menja samo glavni admin.

### Admin korisnik za svaki projekat posebno

Admin API-ji (Collections i Configsets) nemaju kolekciju u putanji, pa ih pravilo sa `collection` ne ograničava. Ograničavaju se pravilom sa `params`: Solr proverava parametre zahteva (`action`, `name`, `collections`). Tako projektni admin može da radi samo sa svojim kolekcijama, configsetovima i aliasom.

Primer za projekat čiji je alias `<p>`, a kolekcije `<p>_a` i `<p>_b`. Korisnik `<p>-admin` dobija ulogu `<p>-admin` (ne `admin`). Ovo pravi `solr_create_project.py`:

```json
"permissions": [
  { "name": "<p>-alias", "collection": null, "path": "/admin/collections",
    "params": { "action": ["CREATEALIAS"], "name": ["<p>"], "collections": ["REGEX:^<p>_[ab]$"] },
    "role": ["<p>-admin", "admin"] },
  { "name": "<p>-collections", "collection": null, "path": "/admin/collections",
    "params": { "action": ["RELOAD"], "name": ["REGEX:^<p>_[ab]$"] },
    "role": ["<p>-admin", "admin"] },
  { "name": "projects-read", "collection": null, "path": "/admin/collections",
    "params": { "action": ["LIST", "LISTALIASES"] },
    "role": ["<p>-admin", "<drugi projekat>-admin", "admin"] },
  { "name": "<p>-configs", "collection": null, "path": "/admin/configs",
    "params": { "action": ["UPLOAD"], "name": ["REGEX:^<p>_[ab]$"] },
    "role": ["<p>-admin", "admin"] },
  { "name": "<p>-data", "collection": ["<p>_a", "<p>_b"], "path": "/*",
    "role": ["<p>-search", "<p>-admin", "admin"] },

  { "name": "security-edit", "role": "admin" },
  { "name": "security-read", "role": "admin" },
  { "name": "collection-admin-edit", "role": "admin" },
  { "name": "core-admin-edit", "role": "admin" },
  { "name": "config-edit", "role": "admin" },
  { "name": "schema-edit", "role": "admin" },
  { "name": "configsets", "collection": null, "path": ["/admin/configs", "/cluster/configs/*"], "role": "admin" },
  { "name": "all", "role": "admin" }
],
"user-role": {
  "<p>-search": "<p>-search",
  "<p>-admin": "<p>-admin",
  "<glavni admin>": "admin"
}
```

Provereno na Solr 9.11 sa test korisnikom koji ima samo ulogu `<p>-admin`:

| Zahtev | Rezultat |
| --- | --- |
| LIST | 200 |
| RELOAD svoje kolekcije | 200 |
| RELOAD tuđe kolekcije | 403 |
| CREATE kolekcije, i sa imenom projekta | 403 |
| DELETE svoje kolekcije | 403 |
| DELETE svog configseta | 403 |
| CREATEALIAS `<p>` na tuđu kolekciju | 403 |
| čitanje `/admin/authorization` | 403 |

`<p>-search` dobija 200 na `/<p>/select`, a 403 na alias drugog projekta i na LIST. Bez korisnika odgovor je 401. Pun deploy (prazni slot, upload, RELOAD, reindeks, CREATEALIAS), reload i rollback prolaze sa `<p>-admin`.

Pravila, takođe provereno:

* **Svi ključevi u `params` moraju da se poklope** (logičko I). Zato pravilo `<p>-alias` traži i ime aliasa i imena kolekcija. Bez `collections` u pravilu projektni admin može da usmeri svoj alias na tuđu kolekciju: to je provereno, prošlo je sa 200.
* `REGEX:` ispred vrednosti uključuje regularni izraz. Bez njega vrednost se poredi tačno.
* Vrednost `action` se poredi tačno, pa i velika i mala slova su bitna: `action=list` nije prošlo pravilo sa `LIST` (403). Alat mora da šalje akcije velikim slovima.
* **U svakom projektnom pravilu mora biti i uloga `admin`.** Solr primenjuje prvo pravilo koje se poklopi. Kada u pravilu nije bilo `admin`, glavni admin je dobio 403 na DELETE kolekcije tog projekta.
* Projektna pravila idu pre svih ostalih pravila, jer bi ih `collection-admin-edit` i `configsets` inače presreli.
* CREATEALIAS u pravilu `<p>-alias` ne uključuje `DELETEALIAS`. Brisanje aliasa radi glavni admin.
* Solr ne briše kolekciju na koju pokazuje alias (400, `is part of aliases`). To nije odbijanje prava.
* LIST i LISTALIASES pokazuju imena kolekcija i aliasa svih projekata. Podatke tuđih kolekcija i dalje ne može da čita.
* Pravilo `<p>-data` sadrži obe kolekcije po imenu. Projektni admin ne može da ga menja (`security-edit` ima samo glavni admin), i ne treba: kolekcije `<p>_a` i `<p>_b` postoje od početka i nikada se ne brišu.

### Dodavanje korisnika: preko fajla

1. Napraviti hash lozinke ([3.1](03-bezbednost.md)).
2. Dodati korisnika u `credentials` i `user-role`, a za novi projekat i njegova pravila.
3. Upisati fajl u ZooKeeper ([4.3](04-server.md)).

Lokalno u Dockeru `init.sh` na svakom startu upisuje `security.json` iz repoa. Zato se lokalno korisnici menjaju **samo** u fajlu, jer se izmene napravljene preko API-ja gube posle restarta kontejnera.

Lokalno se novi projekat pravi istim alatom, pa se rezultat prepiše u repo:

```bash
SOLR_ADMIN_USER=admin SOLR_ADMIN_PASSWORD=<lozinka> tools/hosting/solr_create_project.py <projekat> --configset <projekat>/solr/configset --url http://localhost:<port>
docker exec <solr kontejner> solr zk cp zk:/security.json /tmp/security.json -z localhost:9983
docker exec <solr kontejner> cat /tmp/security.json > Dockers/Config/solr/security.json
```

### Dodavanje korisnika: preko API-ja

Sve izmene se šalju sa admin korisnikom. Lozinka se šalje kao čist tekst, a Solr sam pravi hash. Izmena važi odmah, bez restarta.

```bash
# korisnik i lozinka
curl -u '<admin>:<lozinka>' -H 'Content-Type: application/json' \
  -d '{"set-user":{"<projekat>-search":"<lozinka>"}}' \
  'http://<host>:<port>/solr/admin/authentication'

# uloga korisnika
curl -u '<admin>:<lozinka>' -H 'Content-Type: application/json' \
  -d '{"set-user-role":{"<projekat>-search":["<projekat>-search"]}}' \
  'http://<host>:<port>/solr/admin/authorization'

# pravilo projekta pre pravila "all"; "before" je index pravila "all" iz GET /solr/admin/authorization
curl -u '<admin>:<lozinka>' -H 'Content-Type: application/json' \
  -d '{"set-permission":{"name":"<projekat>","collection":["<kolekcija>"],"path":"/*","role":["<projekat>-search","admin"],"before":<index pravila all>}}' \
  'http://<host>:<port>/solr/admin/authorization'

# promena lozinke: isti set-user sa novom lozinkom

# brisanje korisnika
curl -u '<admin>:<lozinka>' -H 'Content-Type: application/json' \
  -d '{"set-user-role":{"<projekat>-search":null}}' \
  'http://<host>:<port>/solr/admin/authorization'
curl -u '<admin>:<lozinka>' -H 'Content-Type: application/json' \
  -d '{"delete-user":["<projekat>-search"]}' \
  'http://<host>:<port>/solr/admin/authentication'
```

`update-permission` menja celo pravilo, pa se uvek šalju sva polja.

Provera posle izmene:

```bash
curl -s -o /dev/null -w '%{http_code}\n' -u '<projekat>-search:<lozinka>' 'http://<host>:<port>/solr/<alias>/select?q=*:*&rows=0'
# 200
curl -s -o /dev/null -w '%{http_code}\n' -u '<projekat>-search:<lozinka>' 'http://<host>:<port>/solr/<alias drugog projekta>/select?q=*:*&rows=0'
# 403
```

[Sadržaj](!index.md)
