# 6. Korišćenje: alias, kolekcije i deploy šeme

## 6.1 Alias

* Aplikacija nikada ne gađa kolekciju direktno. Gađa **alias** `<projekat>`. URL je isti kao za standalone core: `/solr/<projekat>/select`, `/solr/<projekat>/update`, `/solr/<projekat>/get`.
* Aplikacija čita ime aliasa iz URL-a (poslednji deo putanje), pa je za drugo ime dovoljno promeniti URL.
* Projekat ima tačno dve kolekcije, `<projekat>_a` i `<projekat>_b`, i svaka ima svoj configset istog imena. Alias pokazuje na jednu, druga je prethodna verzija za rollback.
* Obe kolekcije, alias i korisnike pravi `solr_create_project.py` ([3.2](03-bezbednost.md)). Aplikacija ne pravi i ne briše kolekcije.
* Ime aliasa ne sme biti ime postojeće kolekcije. Ponašanje Solr-a u tom slučaju nije provereno, pa tu kombinaciju treba izbeći.

## 6.2 API pozivi

Svi pozivi idu sa projektnim admin korisnikom.

| Poziv | Namena |
| --- | --- |
| `POST /solr/admin/configs?action=UPLOAD&name=<kolekcija>&overwrite=true&cleanup=true`, telo je zip, `Content-Type: application/octet-stream` | zamenjuje configset kolekcije |
| `POST /solr/<kolekcija>/update?commit=true`, telo `{"delete":{"query":"*:*"}}` | prazni kolekciju |
| `GET /solr/admin/collections?action=RELOAD&name=<kolekcija>` | ponovo učitava configset u kolekciju |
| `GET /solr/admin/collections?action=LIST` | lista kolekcija |
| `GET /solr/admin/collections?action=LISTALIASES` | aliasi i kolekcije na koje pokazuju |
| `GET /solr/admin/collections?action=CREATEALIAS&name=<alias>&collections=<kolekcija>` | preusmerava alias |
| `GET /solr/<kolekcija>/admin/file?file=<fajl>&contentType=text/plain;charset=utf-8` | čita fajl configseta žive kolekcije |

Odgovor sa HTTP 200 nije uvek uspeh. Treba proveriti i polja `error` i `failure` u JSON odgovoru (`wt=json`).

## 6.3 Reload ili nova kolekcija

Pre deploya alat uporedi configset iz repoa sa fajlovima žive kolekcije (`admin/file`) i bira jednu od tri akcije:

* **ništa**: svi fajlovi su isti.
* **reload**: izmena ne menja već indeksirane podatke. Upload u configset žive kolekcije, pa RELOAD. Bez reindeksa i bez prekida.
* **nova kolekcija**: izmena menja način na koji su podaci indeksirani, pa stari indeks više ne odgovara šemi.

Za reload je dovoljno:

* dodato novo polje, `dynamicField` ili `fieldType`
* izmenjen fajl koji koristi samo query analyzer (na primer sinonimi samo pri pretrazi)
* izmena `solrconfig.xml`
* izmena samo komentara ili formatiranja šeme

Nova kolekcija je potrebna za:

* izmenjenu ili obrisanu definiciju polja, `dynamicField`, `fieldType`, `copyField`, `uniqueKey` ili `similarity`
* dodat `copyField`, jer se postojeći dokumenti ne pune sami
* izmenjen fajl koji koristi index analyzer (atributi `synonyms`, `words`, `types`, `protected`, `dictionary` u analyzeru bez `type` ili sa `type="index"`)

Poređenje šeme se radi po definicijama, ne po tekstu fajla: komentari se uklone, svaki `field`, `fieldType`, `dynamicField`, `copyField`, `uniqueKey` i `similarity` se kanonizuje (XML C14N) i porede se parovi "vrsta i ime".

Alat treba da ima i opciju koja uvek pravi novu kolekciju, za slučaj kada procena nije dovoljna.

## 6.4 Nova kolekcija, korak po korak

"Nova kolekcija" znači da se iznova puni slot koji nije živ: ako alias pokazuje na `<projekat>_a`, puni se `<projekat>_b`, i obrnuto.

1. Obrisati sve dokumente iz drugog slota (`delete *:*` sa `commit=true`). Kada nema nijednog dokumenta, Solr odbacuje i stare segmente, pa stari indeks ne smeta novoj šemi.
2. UPLOAD configseta pod imenom drugog slota, pa RELOAD te kolekcije.
3. Pauzirati inkrementalno indeksiranje (izmene koje stižu u toku reindeksa) ili ga slati u obe kolekcije.
4. Puni reindeks u drugi slot, direktno po imenu kolekcije, ne preko aliasa.
5. Provera: broj dokumenata prema izvoru podataka i nekoliko kontrolnih upita.
6. CREATEALIAS preusmerava alias na drugi slot. Pretraga prelazi bez prekida.
7. Nastaviti inkrementalno indeksiranje, sada preko aliasa.
8. Ako bilo koji korak ne uspe, alias ostaje na živoj kolekciji i pretraga radi kao pre. Drugi slot ostaje nepotpun, pa rollback na njega nema smisla dok sledeći deploy ne uspe.

Provereno na Solr 9.11: polje `price` promenjeno iz `pdouble` u `string`, pa nazad. Oba puta je prošao pun deploy sa svih 7550 dokumenata, a sortiranje je radilo po novom tipu.

## 6.5 Rollback

CREATEALIAS na drugi slot. Bez reindeksa. Izmene podataka posle deploya nisu u prethodnoj kolekciji, pa ih treba ponovo poslati ili pokrenuti reindeks.

## 6.6 Prvi deploy

1. Napraviti projekat: `solr_create_project.py <projekat> --configset <dir> --url <url>` sa glavnim adminom. Alat pravi `<projekat>_a` i `<projekat>_b`, alias na `<projekat>_a`, korisnike i pravila, i ispisuje lozinke.
2. Podesiti aplikaciju: URL `.../solr/<projekat>`, search korisnik za pretragu i indeksiranje, admin korisnik za deploy.
3. Puni reindeks: kolekcije su prazne, pa deploy sa "uvek nova kolekcija" puni `<projekat>_b` i preusmerava alias.

## 6.7 Dugi upiti

Upit duži od nekoliko KB preko GET vraća HTTP 414. Takav upit treba poslati kao `POST` na `/solr/<alias>/select` sa `Content-Type: application/x-www-form-urlencoded` i parametrima u telu.

[Sadržaj](!index.md)
