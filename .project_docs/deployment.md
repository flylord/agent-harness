# Pokretanje i servis

## Build

- `pnpm -C app install`
- `pnpm -C app build`: `tsc --noEmit && vite build` za monitor, izlaz u `app/packages/monitor/dist`
- Harness se ne kompajlira: pokreće se preko `tsx`.

## Ručno pokretanje

Iz `app/packages/harness`: `node --import tsx src/main.ts`. Za razvoj GUI-ja: `pnpm -C app dev:monitor` (Vite na `127.0.0.1`, proksi `/api` na `127.0.0.1:4780`, uklanja `Origin` zaglavlje).

## systemd user servis

Unit: `scripts/agent-harness.service`.

- `WorkingDirectory=%h/projects/agent-harness/app/packages/harness`
- `ExecStart` i `PATH` sadrže apsolutnu putanju do Node iz nvm; pri promeni verzije Node-a Human menja unit.
- `Restart=on-failure`, `RestartSec=5`, `KillMode=mixed`, `TimeoutStopSec=20`

`scripts/app-manager.sh`:

| Komanda | Radnja |
| --- | --- |
| `install` | Odbija ako nema `data/config.json`; kopira unit u `~/.config/systemd/user/` i radi `daemon-reload` |
| `start`, `stop`, `restart`, `status` | `systemctl --user ...` |
| `logs` | `journalctl --user -u agent-harness -f` |
| `build` | Učita nvm ako nema `pnpm`, pa `pnpm install` i `pnpm build` u `app/` |

`install` ne radi `enable`; skripta samo ispiše komandu.

## Gašenje (`main.ts`)

1. Postavlja tvrdi izlaz posle 17 s.
2. Zaustavlja scheduler i čeka aktivne runove najviše 8 s.
3. Svim `running` runovima postavlja otkazivanje sa razlogom `shutdown` i čeka još najviše 6 s.
4. Zatvara server i izlazi sa kodom 0.

Run otkazan gašenjem dobija status `canceled`, task se vraća u listu linije bez bloka. Run koji je ostao `running` posle pada procesa postaje `lost` pri sledećem startu i task se blokira.
