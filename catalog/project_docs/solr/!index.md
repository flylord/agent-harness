# Solr u SolrCloud modu: postavljanje i korišćenje

Dokument opisuje kako se Solr 9 podiže u SolrCloud modu (lokalno u Dockeru i na serveru), kako se zaštiti, kako aplikacija menja šemu preko API-ja i šta projekti koji danas koriste standalone Solr moraju da promene.

Sve u uglastim zagradama (`<...>`) svaki projekat popunjava svojim vrednostima. Lozinke se ne upisuju u ovaj dokument.

## Sadržaj

1. [Zašto SolrCloud](01-zasto-solrcloud.md)
2. [Lokalno: Docker](02-lokalno-docker.md)
3. [Bezbednost: `security.json`](03-bezbednost.md)
4. [Server](04-server.md)
5. [Configset](05-configset.md)
6. [Korišćenje: alias, kolekcije i deploy šeme](06-koriscenje.md)
7. [Prelazak postojećih projekata sa standalone na SolrCloud](07-prelazak-sa-standalone.md)
8. [Česte greške](08-ceste-greske.md)
