# Poznata ograničenja

Sve stavke su uočene u kodu na commitu `8971ecb`.

- **MCP config fajlovi se ne brišu.** `writeMcpConfig` pravi `data/mcp/run-<id>/mcp-config.json` sa `pmToken` za svaki run, i ništa ga posle ne uklanja.
- **Nema opšteg sistema migracija baze.** Šema se primenjuje sa `CREATE TABLE IF NOT EXISTS`, uz nekoliko `ALTER TABLE` u `openStore` i jednokratni `migrateV2` (agenti i workflowi).
- **Istorija raste neograničeno.** `runs` i `run_events` se nikad ne čiste.
- **Commit može pokupiti tuđe izmene.** Root mora biti čist pre planiranja, ali izmene koje Human napravi u projektu dok agent radi ulaze u commit taska.
- **Review može menjati fajlove pa ih vratiti.** Harness posle reviewa odbija root sa izmenama, ali ne vidi izmenu koju je review sam vratio pre kraja.
- **PR zavisi od `gh` prijave.** Servis koristi `gh` sa `PATH`-a i njegovu prijavu; bez nje task ide u pregled bez PR-a, sa razlogom u komentaru.
- **Stari worktree-i ostaju.** Direktorijumi `.agent-worktrees/` i grane `agent/task-<id>` iz vremena pre rada u root-u se ne brišu.
- **Unit fajl ima apsolutne putanje.** `ExecStart` i `PATH` u `scripts/agent-harness.service` sadrže putanju korisnika i verziju Node-a.
- **Ponovni pokušaj PM poziva.** `createReconnectingCaller` ponavlja svaki neuspeli poziv jednom, i za upise (`move_task`, `add_comment`), pa ako je prvi upis stigao do servera a odgovor se izgubio, komentar može biti dupliran.
- **Komentar je skraćen.** Harness komentari se seku na 4900 znakova, a PM klijent na 5000.
- **Validacija linije preskače nepostojeću listu.** Ako PM ne vrati listu sa zadatim ID-jem, linija se ipak čuva; `pickTask` tada ne nalazi ništa.
- **Izolacija agenta je delimična.** Agent ima `Bash`, pa tehnički može da radi van root-a projekta, i u planiranju da menja fajlove (to hvata provera čistog root-a); zaštita ne pokriva `~/.claude`.
