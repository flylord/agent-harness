---
last_commit: 2026-11-29
---
# ERP
<!-- auto:start -->
**Putanja:** `/home/flylord/projects/OIDL/ERP`

**Stack:** @tanstack/react-query 5.108.2, react 19.3.1, typescript 6.0.3, @nestjs/core 12.6.0, typeorm 1.1.3, react-dom 19.3.1, tailwindcss 4.3.5, vite 8.3.8, techoli/mysql-phpmyadmin:8.0.46

| Servis | Image | Port (host:kontejner) | Lokalno | Fajl |
|---|---|---|---|---|
| db | techoli/mysql-phpmyadmin:8.0.46 | 3075:3306, 8071:8080 | http://localhost:3075, http://localhost:8071 | `Dockers/docker-compose.yml` |

| Dev servis | Port | Lokalno | Fajl |
|---|---|---|---|
| app/backend (PORT) | 4100 | http://localhost:4100 | `app/backend/.env` |
| app/backend (PORT) | 4100 | http://localhost:4100 | `app/backend/.env.example` |
| app/dashboard (vite) | 4101 | http://localhost:4101 | `app/dashboard/vite.config.ts` |
<!-- auto:end -->
## Kratak pregled

Prototip knjigovodstvenog programa za jednu firmu koja prodaje fizičkim licima preko sopstvene internet prodavnice. Cilj je da pokaže što više modula iz specifikacije (`Docs/`) kako stvarno rade, i pre nego što su spoljni sistemi povezani. Korisnici su administrator, knjigovođa, komercijalista, magacioner i pregled.

## Šta je urađeno

- **Kostur** (faza 1): NestJS backend sa TypeORM migracijama, OpenAPI ugovor i Orval klijent (`app/api-client`), React dashboard sa sidebar-om i KPI karticama.
- **Korisnici i RBAC** (faza 2): prijava sesijom, korisnici, uloge i prava.
- **Komitenti i artikli** (faza 3), sa cenovnikom.
- **Knjigovodstvo** (faza 4): kontni plan, nalozi sa knjiženjem i stornom, zaključavanje perioda, otvorene stavke, Konto kartica, Bruto bilans, Dnevnik.
- **Nabavka i zalihe** (faza 5): ulazne fakture sa kalkulacijom nabavne cene, primljena finansijska odobrenja, stanje i kartica artikla po prosečnoj ceni.
- **Web prodaja** (faza 6): outbox sa workerom i ručnim ponavljanjem, lažna web prodavnica i lažna fiskalizacija, porudžbine, fiskalni računi, avansi, izlazne fakture, dnevno zbirno knjiženje.
- **Kontni okvir 89/2020**: klase, grupe i sintetički računi; propisana konta su zaključana za knjiženje, analitika ide unutar sintetike.
- **Multitenant** (faza 7): tenanti i članstvo, aktivni tenant u sesiji, šabloni tenanta i komanda `tenant:create`. Identitet, komitenti, artikli, knjigovodstvo, podešavanja, nabavka, zalihe, prodaja, outbox i adapteri rade po tenantu.
- **Deploy**: `deploy.py` za backend i dashboard, pm2 konfiguracija.
- Planirano: faze 8 do 16 vode ka multitenant SaaS po uzoru na TopOMS funkcije.

## Pokretanje

```bash
cd Dockers && docker compose up -d      # MySQL i phpMyAdmin
cd app && npm install
npm run migration:run --workspace @erp/backend
npm run dev                             # api i dashboard zajedno
```

Isto preko `scripts/app-manager.sh start|stop|restart all|docker|apps`, `status`, `logs`. Node iz `.nvmrc`. Posle izmene ruta: `npm run contract` (OpenAPI pa Orval).

## Adrese

- Test: nije nađeno
- Produkcija: nije nađeno (prototip, radi samo lokalno)

## Posebno

- Docker drži samo bazu i phpMyAdmin; backend i dashboard rade lokalno, Vite prosleđuje `/api` na backend.
- Spoljni sistemi (web prodavnica, fiskalizacija) su lažni adapteri dok format pravog API-ja nije poznat (ADR 7). SEF se ne koristi.
- Tenant se filtrira eksplicitno u svakom upitu (ADR 14); testovi proveravaju SQL.
- Faze idu redom bez čekanja odobrenja; svaka faza ima plan u `Docs/plans/`, a posle faze `.project_docs/` se osvežava skilom `project-describe`.
- Novac i količine u dashboard-u idu kroz `BigInt` (`src/shell/novac.ts`); unos poput `1.500` se odbija kao dvosmislen.
- `Dockers/mysql`, `Dockers/logs` i fajlovi sa lozinkama se ne commituju.
