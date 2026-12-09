# Portovi

Generisano: 2026-11-29. Izvor: `tools/catalog/collect.py`.

| Port | Projekat | Servis | Vrsta | Izvor | Sudar |
|---|---|---|---|---|---|
| 0 | [[klime_marketplace]] | app/backend (PORT) | dev | `app/backend/.env.test` |  |
| 1025 | [[b2b]] | app/api (SMTP_PORT) | dev | `app/api/.env` | **sudar** |
| 1025 | [[b2b]] | app/api (SMTP_PORT) | dev | `app/api/.env.example` | **sudar** |
| 1025 | [[ponude]] | mailpit (axllent/mailpit:v1.33.1) | docker | `Dockers/docker-compose.yml` | **sudar** |
| 1025 | [[project_manager]] | mailer (axllent/mailpit) | docker | `Dockers/docker-compose.yml` | **sudar** |
| 1025 | [[scheduler]] | app/backend (SMTP_PORT) | dev | `app/backend/.env.development` | **sudar** |
| 1025 | [[scheduler]] | app/backend (SMTP_PORT) | dev | `app/backend/.env.example` | **sudar** |
| 1025 | [[scheduler]] | mailer (axllent/mailpit) | docker | `Dockers/docker-compose.yml` | **sudar** |
| 1025 | [[system]] | db (local/mariadb-phpmyadmin-mailpit:10.11.14) | docker | `Dockers/docker-compose.yml` | **sudar** |
| 1026 | [[klime_marketplace]] | mailer (axllent/mailpit) | docker | `Dockers/docker-compose.yml` |  |
| 1027 | [[b2b]] | mailpit (axllent/mailpit:v1.33.1) | docker | `Dockers/docker-compose.yml` |  |
| 1029 | [[dijabole-app]] | mailer (axllent/mailpit) | docker | `Dockers/docker-compose.yml` |  |
| 1040 | [[sparkle]] | mailer (axllent/mailpit) | docker | `Dockers/docker-compose.yml` |  |
| 2000 | [[dijabole-app]] | app/backend (PORT) | dev | `app/backend/.env.development` | **sudar** |
| 2000 | [[dijabole-app]] | app/backend (PORT) | dev | `app/backend/.env.example` | **sudar** |
| 2000 | [[system]] | db (local/mariadb-phpmyadmin-mailpit:10.11.14) | docker | `Dockers/docker-compose.yml` | **sudar** |
| 2001 | [[dijabole-app]] | app/admin-dashboard (vite) | dev | `app/admin-dashboard/vite.config.ts` | **sudar** |
| 2001 | [[ponude]] | mailpit (axllent/mailpit:v1.33.1) | docker | `Dockers/docker-compose.yml` | **sudar** |
| 2001 | [[system]] | db (local/mariadb-phpmyadmin-mailpit:10.11.14) | docker | `Dockers/docker-compose.yml` | **sudar** |
| 2002 | [[dijabole-app]] | app/user-dashboard (vite) | dev | `app/user-dashboard/vite.config.ts` |  |
| 3000 | [[commerce_inteligence]] | umami (ghcr.io/umami-software/umami:latest) | docker | `research/trackers/umami/docker-compose.yml` | **sudar** |
| 3000 | [[klime_marketplace]] | app/backend (PORT) | dev | `app/backend/.env` | **sudar** |
| 3000 | [[klime_marketplace]] | app/backend (PORT) | dev | `app/backend/.env.development` | **sudar** |
| 3000 | [[klime_marketplace]] | app/backend (PORT) | dev | `app/backend/.env.example` | **sudar** |
| 3000 | [[klime_marketplace]] | app/backend (PORT) | dev | `app/backend/.env.production` | **sudar** |
| 3000 | [[scheduler]] | app/backend (PORT) | dev | `app/backend/.env` | **sudar** |
| 3000 | [[scheduler]] | app/backend (PORT) | dev | `app/backend/.env.dev` | **sudar** |
| 3000 | [[scheduler]] | app/backend (PORT) | dev | `app/backend/.env.development` | **sudar** |
| 3000 | [[scheduler]] | app/backend (PORT) | dev | `app/backend/.env.example` | **sudar** |
| 3001 | [[gaming]] | app (WALLET_PORT) | dev | `app/.env.example` | **sudar** |
| 3001 | [[klime_marketplace]] | app/admin-dashboard (vite) | dev | `app/admin-dashboard/vite.config.ts` | **sudar** |
| 3001 | [[scheduler]] | app/admin-dashboard (vite) | dev | `app/admin-dashboard/vite.config.ts` | **sudar** |
| 3001 | [[scheduler]] | app/backend (PORT) | dev | `app/backend/.env.test` | **sudar** |
| 3002 | [[gaming]] | app (GAME_CONFIG_PORT) | dev | `app/.env.example` | **sudar** |
| 3002 | [[klime_marketplace]] | app/supplier-dashboard (vite) | dev | `app/supplier-dashboard/vite.config.ts` | **sudar** |
| 3002 | [[scheduler]] | app/tenant-web (vite) | dev | `app/tenant-web/vite.config.ts` | **sudar** |
| 3003 | [[gaming]] | app (GAME_SERVER_PORT) | dev | `app/.env.example` | **sudar** |
| 3003 | [[klime_marketplace]] | app/installer-dashboard (vite) | dev | `app/installer-dashboard/vite.config.ts` | **sudar** |
| 3004 | [[gaming]] | app (ADMIN_API_PORT) | dev | `app/.env.example` | **sudar** |
| 3004 | [[klime_marketplace]] | app/customer-dashboard (vite) | dev | `app/customer-dashboard/vite.config.ts` | **sudar** |
| 3005 | [[gaming]] | app (REPORTING_PORT) | dev | `app/.env.example` |  |
| 3020 | [[project_manager]] | db (mariadb:10.11) | docker | `Dockers/docker-compose.yml` |  |
| 3030 | [[project_manager]] | app_nest/backend (PORT) | dev | `app_nest/backend/.env.development` |  |
| 3030 | [[project_manager]] | app_nest/backend (PORT) | dev | `app_nest/backend/.env.example` |  |
| 3040 | [[cleaning_agencija]] | db (mariadb:latest) | docker | `Dockers/docker-compose.yml` | **sudar** |
| 3040 | [[sparkle]] | db (mariadb:11.4) | docker | `Dockers/docker-compose.yml` | **sudar** |
| 3050 | [[alteo_www]] | db (build) | docker | `Dockers/docker-compose.yml` |  |
| 3070 | [[cv]] | db (build) | docker | `Docker/docker-compose.yml` |  |
| 3075 | [[ERP]] | db (techoli/mysql-phpmyadmin:8.0.46) | docker | `Dockers/docker-compose.yml` | **sudar** |
| 3075 | [[OIDL]] | db (techoli/mysql-phpmyadmin:8.0.46) | docker | `ERP/Dockers/docker-compose.yml` | **sudar** |
| 3100 | [[cleaning_agencija]] | app/backend (PORT) | dev | `app/backend/.env` | **sudar** |
| 3100 | [[cleaning_agencija]] | app/backend (PORT) | dev | `app/backend/.env.example` | **sudar** |
| 3100 | [[commerce_inteligence]] | umami (umami-test:local) | docker | `research/trackers/umami/docker-compose.test.yml` | **sudar** |
| 3100 | [[commerce_inteligence]] | umami-clickhouse (umami-test:local) | docker | `research/trackers/umami/docker-compose.test.yml` | **sudar** |
| 3101 | [[cleaning_agencija]] | app/admin-dashboard (vite) | dev | `app/admin-dashboard/vite.config.ts` |  |
| 3102 | [[cleaning_agencija]] | app/agency-dashboard (vite) | dev | `app/agency-dashboard/vite.config.ts` |  |
| 3103 | [[cleaning_agencija]] | app/client-dashboard (npm dev) | dev | `app/client-dashboard/package.json` | **sudar** |
| 3103 | [[cleaning_agencija]] | app/client-dashboard (vite) | dev | `app/client-dashboard/vite.config.ts` | **sudar** |
| 3103 | [[klime_marketplace]] | app/installer-dashboard (npm dev:isolated) | dev | `app/installer-dashboard/package.json` | **sudar** |
| 3104 | [[cleaning_agencija]] | app/miniapp (npm dev) | dev | `app/miniapp/package.json` |  |
| 3104 | [[cleaning_agencija]] | app/miniapp (vite) | dev | `app/miniapp/vite.config.ts` |  |
| 3300 | [[wordpress]] | db (build) | docker | `bex/Dockers/docker-compose.yml` |  |
| 3306 | [[cv]] | cv (MYSQL_PORT) | dev | `.env` | **sudar** |
| 3306 | [[ponude]] | db (mariadb:10.11.14) | docker | `Dockers/docker-compose.yml` | **sudar** |
| 3306 | [[system]] | db (local/mariadb-phpmyadmin-mailpit:10.11.14) | docker | `Dockers/docker-compose.yml` | **sudar** |
| 3307 | [[klime_marketplace]] | db (mariadb:10.11) | docker | `Dockers/docker-compose.yml` |  |
| 4000 | [[sparkle]] | app/backend (PORT) | dev | `app/backend/.env` |  |
| 4000 | [[sparkle]] | app/backend (PORT) | dev | `app/backend/.env.example` |  |
| 4001 | [[sparkle]] | app/guest-form (vite) | dev | `app/guest-form/vite.config.ts` |  |
| 4002 | [[sparkle]] | app/hotel-dashboard (vite) | dev | `app/hotel-dashboard/vite.config.ts` |  |
| 4003 | [[sparkle]] | app/admin-dashboard (vite) | dev | `app/admin-dashboard/vite.config.ts` |  |
| 4004 | [[sparkle]] | app/ui-shared (vite) | dev | `app/ui-shared/vite.config.ts` |  |
| 4100 | [[ERP]] | app/backend (PORT) | dev | `app/backend/.env` | **sudar** |
| 4100 | [[ERP]] | app/backend (PORT) | dev | `app/backend/.env.example` | **sudar** |
| 4100 | [[OIDL]] | ERP/app/backend (PORT) | dev | `ERP/app/backend/.env` | **sudar** |
| 4100 | [[OIDL]] | ERP/app/backend (PORT) | dev | `ERP/app/backend/.env.example` | **sudar** |
| 4100 | [[b2b]] | app/api (PORT) | dev | `app/api/.env` | **sudar** |
| 4100 | [[b2b]] | app/api (PORT) | dev | `app/api/.env.example` | **sudar** |
| 4101 | [[ERP]] | app/dashboard (vite) | dev | `app/dashboard/vite.config.ts` | **sudar** |
| 4101 | [[OIDL]] | ERP/app/dashboard (vite) | dev | `ERP/app/dashboard/vite.config.ts` | **sudar** |
| 4200 | [[ponude]] | app/api (PORT) | dev | `app/api/.env` |  |
| 4200 | [[ponude]] | app/api (PORT) | dev | `app/api/.env.example` |  |
| 5070 | [[dijabole-app]] | db (build) | docker | `Dockers/docker-compose.yml` |  |
| 5071 | [[gateway_www]] | db (build) | docker | `Dockers/docker-compose.yml` |  |
| 5173 | [[Intervjui]] | RobinCook/case-study-symfony/frontend (vite) | dev | `RobinCook/case-study-symfony/frontend/vite.config.ts` | **sudar** |
| 5173 | [[project_manager]] | app_nest/frontend (vite) | dev | `app_nest/frontend/vite.config.ts` | **sudar** |
| 5432 | [[gaming]] | postgres (postgres:16-alpine) | docker | `app/docker/compose.yaml` | **sudar** |
| 5432 | [[scheduler]] | app/backend (DATABASE_PORT) | dev | `app/backend/.env` | **sudar** |
| 5432 | [[scheduler]] | app/backend (DATABASE_PORT) | dev | `app/backend/.env.dev` | **sudar** |
| 5432 | [[scheduler]] | app/backend (DATABASE_PORT) | dev | `app/backend/.env.development` | **sudar** |
| 5432 | [[scheduler]] | app/backend (DATABASE_PORT) | dev | `app/backend/.env.example` | **sudar** |
| 5432 | [[scheduler]] | app/backend (DATABASE_PORT) | dev | `app/backend/.env.test` | **sudar** |
| 5432 | [[scheduler]] | db (postgres:15-alpine) | docker | `Dockers/docker-compose.yml` | **sudar** |
| 5442 | [[b2b]] | db (postgres:18.7) | docker | `Dockers/docker-compose.yml` |  |
| 5678 | [[OIDL]] | n8n (n8nio/n8n) | docker | `oidl_backend/Dockers/docker-compose.yml` | **sudar** |
| 5678 | [[ai_automatizacija]] | n8n (docker.n8n.io/n8nio/n8n:stable) | docker | `vezbe/Dockers/docker-compose.yml` | **sudar** |
| 5678 | [[oidl_backend]] | n8n (n8nio/n8n) | docker | `Dockers/docker-compose.yml` | **sudar** |
| 5680 | [[inelektronik.rs]] | n8n (n8nio/n8n) | docker | `Dockers/docker-compose.yml` |  |
| 6010 | [[OIDL]] | db (techoli/mysql-phpmyadmin-mailpit:8.0.46) | docker | `oidl_backend/Dockers/docker-compose.yml` | **sudar** |
| 6010 | [[oidl_backend]] | db (mysql:8.0.45-debian) | docker | `Dockers/docker-compose.yml` | **sudar** |
| 6020 | [[project_manager]] | qdrant (qdrant/qdrant) | docker | `Dockers/docker-compose.yml` |  |
| 6343 | [[ponude]] | qdrant (qdrant/qdrant:v1.18.0) | docker | `Dockers/docker-compose.yml` |  |
| 6344 | [[ponude]] | qdrant (qdrant/qdrant:v1.18.0) | docker | `Dockers/docker-compose.yml` |  |
| 6379 | [[scheduler]] | redis (redis:7-alpine) | docker | `Dockers/docker-compose.yml` |  |
| 7050 | [[alteo_www]] | wordpress (build) | docker | `Dockers/docker-compose.yml` |  |
| 7051 | [[alteo_www]] | db (build) | docker | `Dockers/docker-compose.yml` |  |
| 7052 | [[alteo_www]] | db (build) | docker | `Dockers/docker-compose.yml` |  |
| 7070 | [[klime_marketplace]] | Dockers (WEB_PORT) | dev | `Dockers/.env` |  |
| 7070 | [[klime_marketplace]] | Dockers (WEB_PORT) | dev | `Dockers/.env.example` |  |
| 7071 | [[cleaning_agencija]] | phpmyadmin (phpmyadmin/phpmyadmin) | docker | `Dockers/docker-compose.yml` |  |
| 7072 | [[klime_marketplace]] | phpmyadmin (phpmyadmin:latest) | docker | `Dockers/docker-compose.yml` |  |
| 7082 | [[b2b]] | pgadmin (dpage/pgadmin4:9.19.0) | docker | `Dockers/docker-compose.yml` |  |
| 8011 | [[OIDL]] | db (techoli/mysql-phpmyadmin-mailpit:8.0.46) | docker | `oidl_backend/Dockers/docker-compose.yml` | **sudar** |
| 8011 | [[oidl_backend]] | phpmyadmin (phpmyadmin) | docker | `Dockers/docker-compose.yml` | **sudar** |
| 8021 | [[project_manager]] | phpmyadmin (phpmyadmin/phpmyadmin) | docker | `Dockers/docker-compose.yml` |  |
| 8025 | [[klime_marketplace]] | mailer (axllent/mailpit) | docker | `Dockers/docker-compose.yml` | **sudar** |
| 8025 | [[project_manager]] | mailer (axllent/mailpit) | docker | `Dockers/docker-compose.yml` | **sudar** |
| 8025 | [[scheduler]] | mailer (axllent/mailpit) | docker | `Dockers/docker-compose.yml` | **sudar** |
| 8026 | [[OIDL]] | db (techoli/mysql-phpmyadmin-mailpit:8.0.46) | docker | `oidl_backend/Dockers/docker-compose.yml` | **sudar** |
| 8026 | [[oidl_backend]] | mailer (axllent/mailpit) | docker | `Dockers/docker-compose.yml` | **sudar** |
| 8027 | [[b2b]] | mailpit (axllent/mailpit:v1.33.1) | docker | `Dockers/docker-compose.yml` |  |
| 8029 | [[dijabole-app]] | mailer (axllent/mailpit) | docker | `Dockers/docker-compose.yml` |  |
| 8040 | [[sparkle]] | phpmyadmin (phpmyadmin/phpmyadmin) | docker | `Dockers/docker-compose.yml` |  |
| 8041 | [[sparkle]] | mailer (axllent/mailpit) | docker | `Dockers/docker-compose.yml` |  |
| 8070 | [[scheduler]] | Dockers (WEB_PORT) | dev | `Dockers/.env` |  |
| 8070 | [[scheduler]] | Dockers (WEB_PORT) | dev | `Dockers/.env.example` |  |
| 8071 | [[ERP]] | db (techoli/mysql-phpmyadmin:8.0.46) | docker | `Dockers/docker-compose.yml` | **sudar** |
| 8071 | [[OIDL]] | db (techoli/mysql-phpmyadmin:8.0.46) | docker | `ERP/Dockers/docker-compose.yml` | **sudar** |
| 8072 | [[scheduler]] | pgadmin (dpage/pgadmin4:latest) | docker | `Dockers/docker-compose.yml` |  |
| 8080 | [[OIDL]] | backend (build) | docker | `oidl_backend/Dockers/docker-compose.yml` | **sudar** |
| 8080 | [[oidl_backend]] | backend (build) | docker | `Dockers/docker-compose.yml` | **sudar** |
| 8090 | [[OIDL]] | frontend (build) | docker | `oidl_backend/Dockers/docker-compose.yml` | **sudar** |
| 8090 | [[oidl_backend]] | frontend (build) | docker | `Dockers/docker-compose.yml` | **sudar** |
| 8110 | [[inelektronik.rs]] | backend (build) | docker | `Dockers/docker-compose.yml` |  |
| 8170 | [[cv]] | symfony (build) | docker | `Docker/docker-compose.yml` |  |
| 8171 | [[cv]] | db (build) | docker | `Docker/docker-compose.yml` |  |
| 8300 | [[wordpress]] | wordpress (build) | docker | `bex/Dockers/docker-compose.yml` |  |
| 8301 | [[wordpress]] | phpmyadmin (phpmyadmin/phpmyadmin) | docker | `bex/Dockers/docker-compose.yml` |  |
| 8983 | [[OIDL]] | oidl_backend/backend (SOLR_PORT) | dev | `oidl_backend/backend/.env` | **sudar** |
| 8983 | [[OIDL]] | oidl_backend/backend (SOLR_PORT) | dev | `oidl_backend/backend/.env.dev` | **sudar** |
| 8983 | [[OIDL]] | oidl_backend/backend (SOLR_PORT) | dev | `oidl_backend/backend/.env.prod` | **sudar** |
| 8983 | [[OIDL]] | oidl_backend/frontend (SOLR_PORT) | dev | `oidl_backend/frontend/.env` | **sudar** |
| 8983 | [[OIDL]] | oidl_backend/frontend (SOLR_PORT) | dev | `oidl_backend/frontend/.env.dev` | **sudar** |
| 8983 | [[OIDL]] | oidl_backend/frontend (SOLR_PORT) | dev | `oidl_backend/frontend/.env.prod` | **sudar** |
| 8983 | [[alteo_www]] | solr (solr:9.11.0) | docker | `Dockers/docker-compose.yml` | **sudar** |
| 8983 | [[oidl_backend]] | backend (SOLR_PORT) | dev | `backend/.env` | **sudar** |
| 8983 | [[oidl_backend]] | backend (SOLR_PORT) | dev | `backend/.env.dev` | **sudar** |
| 8983 | [[oidl_backend]] | backend (SOLR_PORT) | dev | `backend/.env.prod` | **sudar** |
| 8983 | [[oidl_backend]] | frontend (SOLR_PORT) | dev | `frontend/.env` | **sudar** |
| 8983 | [[oidl_backend]] | frontend (SOLR_PORT) | dev | `frontend/.env.dev` | **sudar** |
| 8983 | [[oidl_backend]] | frontend (SOLR_PORT) | dev | `frontend/.env.prod` | **sudar** |
| 8983 | [[wordpress]] | solr (solr:10) | docker | `djia-builder/Dockers/docker-compose.yml` | **sudar** |
| 8984 | [[OIDL]] | solr (build) | docker | `oidl_backend/Dockers/docker-compose.yml` | **sudar** |
| 8984 | [[oidl_backend]] | solr (build) | docker | `Dockers/docker-compose.yml` | **sudar** |
| 8985 | [[klime_marketplace]] | solr (solr:9) | docker | `Dockers/docker-compose.yml` |  |
| 8986 | [[inelektronik.rs]] | solr (solr:9.11.0) | docker | `Dockers/docker-compose.yml` |  |
| 8993 | [[b2b]] | solr (solr:9.10.0) | docker | `Dockers/docker-compose.yml` |  |
| 9010 | [[gateway_www]] | Dockers (WEB_PORT) | dev | `Dockers/.env` |  |
| 9011 | [[gateway_www]] | db (build) | docker | `Dockers/docker-compose.yml` |  |
| 9012 | [[gateway_www]] | symfony (build) | docker | `Dockers/docker-compose.yml` |  |
| 9070 | [[dijabole-app]] | Dockers (WEB_PORT) | dev | `Dockers/.env` |  |
| 9071 | [[dijabole-app]] | phpmyadmin (phpmyadmin/phpmyadmin) | docker | `Dockers/docker-compose.yml` |  |
| 10001 | [[Intervjui]] | api (build) | docker | `RobinCook/case-study-symfony/docker-compose.yaml` |  |
| 10002 | [[Intervjui]] | frontend (node:24-alpine) | docker | `RobinCook/case-study-symfony/docker-compose.yaml` |  |
| 10010 | [[Intervjui]] | pma (phpmyadmin:5.1.3-apache) | docker | `RobinCook/case-study-symfony/docker-compose.yaml` |  |
| 10500 | [[offer_manager]] | symfony (build) | docker | `Dockers/docker-compose.yml` |  |
| 10501 | [[offer_manager]] | phpmyadmin (phpmyadmin/phpmyadmin) | docker | `Dockers/docker-compose.yml` |  |
| 11000 | [[wordpress]] | wordpress (build) | docker | `djia-builder/Dockers/docker-compose.yml` | **sudar** |
| 11000 | [[zoki]] | php (build) | docker | `Dockers/docker-compose.yml` | **sudar** |
| 11001 | [[wordpress]] | phpmyadmin (phpmyadmin/phpmyadmin) | docker | `djia-builder/Dockers/docker-compose.yml` | **sudar** |
| 11001 | [[zoki]] | phpmyadmin (phpmyadmin/phpmyadmin) | docker | `Dockers/docker-compose.yml` | **sudar** |
| 11300 | [[ios]] | symfony (ios-symfony) | docker | `Dockers/docker-compose.yml` |  |
| 11301 | [[ios]] | phpmyadmin (phpmyadmin/phpmyadmin) | docker | `Dockers/docker-compose.yml` |  |
| 11302 | [[ios]] | mailer (axllent/mailpit) | docker | `Dockers/docker-compose.yml` |  |
| 11400 | [[commerce_inteligence]] | nats (nats:2.10-alpine) | docker | `Dockers/docker-compose.yml` |  |
| 11401 | [[commerce_inteligence]] | nats (nats:2.10-alpine) | docker | `Dockers/docker-compose.yml` |  |
| 11402 | [[commerce_inteligence]] | clickhouse (clickhouse/clickhouse-server:24.8) | docker | `Dockers/docker-compose.yml` |  |
| 11403 | [[commerce_inteligence]] | clickhouse (clickhouse/clickhouse-server:24.8) | docker | `Dockers/docker-compose.yml` |  |
| 11404 | [[commerce_inteligence]] | nginx (nginx:1.27-alpine) | docker | `Dockers/docker-compose.yml` |  |
| 11405 | [[commerce_inteligence]] | collector (build) | docker | `Dockers/docker-compose.yml` |  |
| 11406 | [[commerce_inteligence]] | ch-ui (ghcr.io/caioricciuti/ch-ui:latest) | docker | `Dockers/docker-compose.yml` |  |
| 11500 | [[bike-orders]] | symfony (build) | docker | `Dockers/docker-compose.yml` |  |
| 11501 | [[bike-orders]] | phpmyadmin (phpmyadmin/phpmyadmin) | docker | `Dockers/docker-compose.yml` |  |
| 30500 | [[offer_manager]] | db (build) | docker | `Dockers/docker-compose.yml` |  |
| 31000 | [[wordpress]] | db (build) | docker | `djia-builder/Dockers/docker-compose.yml` | **sudar** |
| 31000 | [[zoki]] | db (build) | docker | `Dockers/docker-compose.yml` | **sudar** |
| 31300 | [[ios]] | db (build) | docker | `Dockers/docker-compose.yml` |  |
| 31500 | [[bike-orders]] | db (build) | docker | `Dockers/docker-compose.yml` |  |

## Nerazrešeni portovi

- [[ios]] mailer (axllent/mailpit): `1019` u `Dockers/docker-compose.yml`
- [[OIDL]] database (build): `5432` u `oidl_backend/backend/compose.override.yaml`
- [[OIDL]] mailer (axllent/mailpit): `1025` u `oidl_backend/backend/compose.override.yaml`
- [[OIDL]] mailer (axllent/mailpit): `8025` u `oidl_backend/backend/compose.override.yaml`
- [[oidl_backend]] mailer (axllent/mailpit): `1025` u `Dockers/docker-compose.yml`
- [[oidl_backend]] database (build): `5432` u `backend/compose.override.yaml`
- [[oidl_backend]] mailer (axllent/mailpit): `1025` u `backend/compose.override.yaml`
- [[oidl_backend]] mailer (axllent/mailpit): `8025` u `backend/compose.override.yaml`

## Slobodni opsezi (3000 do 9999)

- 3006 do 3019
- 3021 do 3029
- 3031 do 3039
- 3041 do 3049
- 3051 do 3069
- 3071 do 3074
- 3076 do 3099
- 3105 do 3299
- 3301 do 3305
- 3308 do 3999
- 4005 do 4099
- 4102 do 4199
- 4201 do 5069
- 5072 do 5172
- 5174 do 5431
- 5433 do 5441
- 5443 do 5677
- 5679
- 5681 do 6009
- 6011 do 6019
- 6021 do 6342
- 6345 do 6378
- 6380 do 7049
- 7053 do 7069
- 7073 do 7081
- 7083 do 8010
- 8012 do 8020
- 8022 do 8024
- 8028
- 8030 do 8039
- 8042 do 8069
- 8073 do 8079
- 8081 do 8089
- 8091 do 8109
- 8111 do 8169
- 8172 do 8299
- 8302 do 8982
- 8987 do 8992
- 8994 do 9009
- 9013 do 9069
- 9072 do 9999
