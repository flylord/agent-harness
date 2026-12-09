# Poznata ograničenja

Sve stavke su uočene u kodu na commitu `8971ecb`.

- **MCP config fajlovi se ne brišu.** `writeMcpConfig` pravi `data/mcp/run-<id>/mcp-config.json` sa `pmToken` za svaki run, i ništa ga posle ne uklanja.
- **Nema migracija baze.** Šema se primenjuje samo sa `CREATE TABLE IF NOT EXISTS`.
- **Istorija raste neograničeno.** `runs` i `run_events` se nikad ne čiste.
- **Worktree se ne briše.** Ponovo korišćen worktree (`isRegistered`) zadržava nekomitovane izmene prethodnog runa; grana `agent/task-<id>` ostaje.
- **Unit fajl ima apsolutne putanje.** `ExecStart` i `PATH` u `scripts/agent-harness.service` sadrže putanju korisnika i verziju Node-a.
- **Ponovni pokušaj PM poziva.** `createReconnectingCaller` ponavlja svaki neuspeli poziv jednom, i za upise (`move_task`, `add_comment`), pa ako je prvi upis stigao do servera a odgovor se izgubio, komentar može biti dupliran.
- **Komentar je skraćen.** Harness komentari se seku na 4900 znakova, a PM klijent na 5000.
- **Validacija linije preskače nepostojeću listu.** Ako PM ne vrati listu sa zadatim ID-jem, linija se ipak čuva; `pickTask` tada ne nalazi ništa.
- **Izolacija agenta je delimična.** Agent ima `Bash`, pa tehnički može da radi van worktree-a; zaštita ne pokriva `~/.claude`.
