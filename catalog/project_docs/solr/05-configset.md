# 5. Configset

## 5.1 Configset živi u repou projekta

Configset projekta je u repou i on je jedini izvor istine. Minimalno:

* `managed-schema.xml`
* `solrconfig.xml`
* fajlovi koje šema referencira (sinonimi, stopwords, protwords i slično)

Šema je nepromenljiva iz Solr-a:

```xml
<schemaFactory class="ManagedIndexSchemaFactory">
	<bool name="mutable">false</bool>
	<str name="managedSchemaResourceName">managed-schema.xml</str>
</schemaFactory>
```

Zbog `mutable=false` Schema API ne može da menja šemu i nema schemaless pogađanja polja. Šema se menja samo izmenom fajla u repou i deployom. Fajl se zove `managed-schema.xml` od početka, pa Solr nikada ne preimenuje `schema.xml`.

`luceneMatchVersion` u `solrconfig.xml` odgovara verziji Solr-a (za `solr:9.11.0` to je `9.11`).

## 5.2 Pakovanje

Configset se šalje kao zip u kome su fajlovi u **korenu** zipa, bez `conf/` direktorijuma:

```bash
cd <projekat>/solr/configset && zip -r /tmp/<configset>.zip .
```

Ako projekat generiše neki fajl (na primer sinonime iz baze), generisani fajl se ubacuje u zip pre slanja, a ne piše se na disk servera.

[Sadržaj](!index.md)
