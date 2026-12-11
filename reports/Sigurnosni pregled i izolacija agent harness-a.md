# Sigurnosni pregled i izolacija agent harness-a

Za postojeću instalaciju prvi korak je da se projektne provere izmeste u Docker. Posle toga harness dobija zaseban radni direktorijum za svaki run, a Claude Code se premešta u kontejner sa sopstvenom trajnom prijavom. Harness zadržava PM token i pristup za Git objavu.

## Nalazi iz pregleda koda

1. **Visok — PM sadržaj utiče na agenta koji ima shell.** Opisi i komentari ulaze u prompt, a `Bash` je unapred dozvoljen čak i u režimu `read`. Provera Git stanja posle faze može da otkrije neke izmene u repozitorijumu. Pristup drugim fajlovima i mreži treba ograničiti pre izvršavanja. Projektni testovi i build takođe izvršavaju kod koji je agent mogao da promeni. [Sastavljanje prompta](../app/packages/harness/src/runner/prompt.ts#L100) · [Claude dozvole](../app/packages/harness/src/runner/claudeArgs.ts#L5) · [Izvršavanje provere](../app/packages/harness/src/orchestrator/workflow.ts#L130)
2. **Visok — Lokalni API bez autentikacije prihvata podešavanje shell komande.** Backend sluša na loopback adresi i proverava `Host` i prisutan `Origin`. Vite dev proxy uklanja `Origin`. Lokalni klijent može da promeni `checkCommand`, koji se izvršava kroz Bash. Uvesti autentikaciju za čitanje, izmene i SSE, sačuvati proveru porekla kroz proxy i dozvoliti administratoru da mapira ID provere na image i listu argumenata. [API](../app/packages/harness/src/server/app.ts#L284) · [Vite proxy](../app/packages/monitor/vite.config.ts#L10) · [Shell provera](../app/packages/harness/src/git/workspace.ts#L193)
3. **Visok — Agent dobija servisni PM token.** Svaka faza upisuje isti token u MCP konfiguraciju i prosleđuje agentu njenu putanju. Dozvole `0600` ograničavaju druge korisnike, a agent trenutno radi pod istim korisnikom kao harness. Fajlovi ostaju posle run-a. Prvo proslediti već učitan kontekst zadatka bez servisnog tokena. Ako je potreban naknadni pristup dokumentima, uvesti posrednika koji ograničava operacije na čitanje u okviru konkretnog zadatka i projekta. Po prelasku rotirati token i ukloniti stare kopije. [Workflow](../app/packages/harness/src/orchestrator/workflow.ts#L177) · [MCP konfiguracija](../app/packages/harness/src/runner/claudeArgs.ts#L58)
4. **Visok — Qdrant instalater prihvata paket sa predvidive putanje u `/tmp`.** Ako na toj putanji već postoji neprazan paket, skripta ga koristi pri instalaciji kao root bez provere integriteta. Preuzimati u privatni direktorijum i pre instalacije proveriti potpis ili SHA-256 iz pouzdanog izvora. Prekinuti instalaciju ako provera ne uspe. [Qdrant instalater](../catalog/tools/hosting/install_qdrant.py#L116)
5. **Srednji — Upis izveštaja prati simboličke linkove.** Ako putanja izveštaja pokazuje van repozitorijuma, upis može da prepiše fajl dostupan korisniku servisa. Premestiti izveštaje u direktorijum koji kontroliše harness, imenovati ih po ID-u run-a i prikazivati ih kroz autentifikovani API. [Odredište izveštaja](../app/packages/harness/src/orchestrator/workflow.ts#L257) · [Upis fajla](../app/packages/harness/src/git/workspace.ts#L405)

Pri pregledu je prošlo svih 378 aplikacionih testova i 27 Python testova za hosting. Tri od 29 testova kataloga pala su zbog nedostajućeg polja `path` u testnim podacima. Sigurnosni nalazi potiču iz statičkog pregleda koda.

## Postojeći Docker i izbor runtime-a

- Docker klijent i server su verzije **29.1.3**. Aktivni sistemski `dockerd` radi kao root. Kontekst `default` koristi `/var/run/docker.sock`, sa vlasništvom `root:docker` i režimom `0660`.
- Aktivni agent-harness radi kao `flylord` preko korisničkog systemd servisa. Proces ima grupu `docker` i time pristup rootful daemonu. Docker je prijavio AppArmor, ugrađeni seccomp profil i cgroups v2.
- Podman nije pronađen u `PATH`-u. Zaseban Docker-in-Docker kontejner za n8n ima port `2376` u kontejneru, bez objavljenog porta na hostu u trenutku provere.
- Koristi postojeći Docker za prvi korak. Ako je cilj da i sam harness radi bez pristupa rootful daemonu, koristi rootless Podman ili rootless Docker pod namenskim nalogom bez članstva u grupi `docker`. Obe opcije podržavaju zaseban trajni direktorijum za Claude prijavu. [Podman run](https://docs.podman.io/en/stable/markdown/podman-run.1.html)

## Izolacija po fazama

Harness kreira privatni workspace iz tačno određenog commita. U sandbox ulaze samo potrebni projektni fajlovi. Lokalni `.env`, host konfiguracija i originalni `.git` metapodaci ostaju izvan workspace-a. Ako je potreban Git kontekst, harness prosleđuje diff ili priprema lokalni repozitorijum bez remote-a i kredencijala.

| Faza | Fajlovi | Mreža |
| --- | --- | --- |
| Planiranje i review | Snapshot samo za čitanje i pripremljeni diff | Samo pristup modelu |
| Implementacija | Pisanje u namensku kopiju workspace-a | Samo pristup modelu |
| Testovi i build | Kopija rezultata implementacije, bez Claude i PM kredencijala | Isključena, uz unapred pripremljene zavisnosti |
| Commit, push i PR | Harness primenjuje proverene izmene u svom checkoutu | Git i PM pristup kod harness-a |

Za prvi korak zameniti direktan `bash -lc` u `runCheck` pozivom `docker run` kroz `spawn()` sa argumentima iz konfiguracije servisa. Primer pretpostavlja da su image i zavisnosti unapred pripremljeni. `RUN_WORKSPACE` kreira harness, a `CHECK_IMAGE` se u konfiguraciji vezuje za digest.

```bash
docker run --rm   --user "$(id -u):$(id -g)"   --network=none   --read-only   --cap-drop=ALL   --security-opt=no-new-privileges   --pids-limit=256 --memory=2g --cpus=2   --tmpfs /tmp:rw,nosuid,nodev,size=512m   --env HOME=/tmp   --mount "type=bind,src=$RUN_WORKSPACE,dst=/workspace"   --workdir /workspace   "$CHECK_IMAGE" pnpm test
```

Agentu i testovima montirati samo podatke potrebne za njihovu fazu. Docker socket, SSH agent, lični home i direktorijum `data/` ostaju kod harness-a. Na timeout ili otkazivanje zaustaviti kontejner po ID-u. Greška pri pokretanju kontejnera završava proveru greškom.

Kada agent završi, harness izdvaja izmene fajlova, proverava putanje i tipove fajlova i primenjuje diff na čist checkout istog početnog commita. Provere i review vezuju se za tačan sadržaj koji se objavljuje. Ako se sadržaj promeni, ponoviti provere pre push-a. Isti režim izolacije treba primeniti na catalog sync, koji takođe direktno pokreće Claude.

## Claude Code prijava u kontejneru

Na hostu postoji `~/.claude/.credentials.json` u vlasništvu korisnika `flylord`, sa dozvolama `0600`. Provereni su samo metapodaci fajla. Harness već uklanja `ANTHROPIC_API_KEY` i `ANTHROPIC_AUTH_TOKEN` iz okruženja Claude procesa. [Okruženje Claude procesa](../app/packages/harness/src/runner/claudeArgs.ts#L53)

Za isti Claude nalog koristi jednokratni `claude auth login` u kontejneru sa posebnim trajnim `HOME` direktorijumom. Primer pretpostavlja lokalni image `harness-claude:local` sa instaliranim neizmenjenim Claude Code CLI-jem na `PATH`-u.

```bash
install -d -m 700 "$HOME/.local/state/agent-harness/claude-home"

docker run --rm -it   --user "$(id -u):$(id -g)"   --env HOME=/claude-home   --mount "type=bind,src=$HOME/.local/state/agent-harness/claude-home,dst=/claude-home"   harness-claude:local claude auth login
```

Otvori link koji CLI ispiše i prijavi se. Proveri prijavu ponavljanjem Docker komande sa `claude auth status`. Za unattended run koristi isti namenski mount, zaseban `/workspace` i argumente za `claude -p`. Sačuvani direktorijum treba da ostane upisiv Claude CLI-ju kako bi mogao da održava prijavu. [Claude Code autentikacija](https://code.claude.com/docs/en/authentication) · [Claude Code podešavanja](https://code.claude.com/docs/en/settings)

Claude i shell u istom kontejneru mogu da imaju pristup istom namenskom direktorijumu. Odvojeni `HOME` štiti ostatak host naloga. Da bi i sama prijava bila izvan domašaja projektnog koda, izvršavanje komandi prebaciti u zaseban sandbox koji vidi samo workspace. Ako se za model koristi posrednik, proveriti kompatibilnost sa Claude CLI-jem i koristiti podržanu autentikaciju za taj način rada. Direktna prijava u CLI koristi Anthropicov tok prijave. [Anthropic uslovi za autentikaciju](https://code.claude.com/docs/en/legal-and-compliance)

## Redosled uvođenja

1. Izolovati `runCheck` i potvrditi da provere jednog stvarnog projekta prolaze bez mreže.
2. Uvesti autentikaciju za API, sačuvati proveru porekla kroz Vite, ukloniti PM token iz agentovog procesa i premestiti izveštaje. Qdrant instalater popraviti u zasebnoj izmeni.
3. Prebaciti rad u workspace po run-u i proveriti tok od planiranja do objave PR-a, uključujući timeout i otkazivanje.
4. Prebaciti `spawnClaude` i catalog sync nakon provere prijave i mrežnog pristupa. Razmotriti rootless runtime ako harness treba da izgubi pristup rootful Docker socketu.
