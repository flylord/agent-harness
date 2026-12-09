# 1. Zašto SolrCloud

U standalone modu šema se menja ručno: fajlovi se kopiraju u `<core>/conf/` na disku servera i radi se reload corea. To zahteva pristup disku servera.

U SolrCloud modu configset (šema, `solrconfig.xml`, sinonimi, stopwords) živi u ZooKeeperu i šalje se preko HTTP API-ja. Projekat zato može sam, iz svog koda ili jednom komandom, da promeni šemu na bilo kom Solr-u do koga ima HTTP pristup.

[Sadržaj](!index.md)
