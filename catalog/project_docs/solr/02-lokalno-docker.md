# 2. Lokalno: Docker

## 2.1 Servis

```yaml
  solr:
    image: solr:9.11.0
    restart: unless-stopped
    command: ["/opt/solr-init/init.sh"]
    healthcheck:
      test: ["CMD-SHELL", "curl -sf -u \"$${SOLR_AUTH_USER}:$${SOLR_AUTH_PASSWORD}\" http://localhost:8983/solr/admin/info/health"]
      interval: 10s
      retries: 5
      start_period: 60s
    environment:
      SOLR_AUTH_USER: ${SOLR_USER}
      SOLR_AUTH_PASSWORD: ${SOLR_PASSWORD}
    volumes:
      - "./solr:/var/solr"
      - "./Config/solr/security.json:/opt/solr-init/security.json:ro"
      - "./Config/solr/init.sh:/opt/solr-init/init.sh:ro"
    user: "${UID}:${GID}"
    ports:
      - "${SOLR_PORT}:8983"
```

Pravila:

* Configset se **ne** montira u kontejner. Stiže preko Configsets API-ja.
* Nema `solr-precreate` ni `SOLR_CORE`. Kolekcije se prave preko Collections API-ja.
* `./solr:/var/solr` čuva indekse i podatke ugrađenog ZooKeepera (`/var/solr/data/zoo_data`). Brisanje ovog direktorijuma briše sve kolekcije, configsetove i `security.json`.
* Health check gađa `/solr/admin/info/health`, jer pre prve kolekcije nema šta drugo da se pinguje.

## 2.2 `Config/solr/init.sh`

```bash
#!/bin/bash
set -e
solr start -c -p 8983
solr zk cp file:/opt/solr-init/security.json zk:/security.json -z localhost:9983
solr stop -p 8983
exec solr-foreground -c
```

1. `solr start -c` pokreće Solr u cloud modu u pozadini. Bez `-z` Solr podiže ugrađeni ZooKeeper na portu Solr port plus 1000, ovde `9983`.
2. `solr zk cp` upisuje `security.json` u ZooKeeper. U cloud modu Solr čita bezbednost samo iz ZooKeepera, ne sa diska.
3. `solr stop` gasi pozadinski proces.
4. `exec solr-foreground -c` pokreće Solr u prvom planu, pa kontejner živi dok živi Solr.

`security.json` iz repoa se tako upisuje na svakom startu kontejnera. Skripta mora biti izvršna (`chmod +x`).

[Sadržaj](!index.md)
