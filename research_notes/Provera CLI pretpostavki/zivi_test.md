# Živi test CLI pretpostavki (2026-12-08)

Mašina katastrofa, Claude Code 2.1.340 (Max prijava), codex-cli 0.174.0 (ChatGPT prijava, plan `prolite`). Testirano u scratch git repou, bez menjanja podešavanja.

## Claude Code

1. **`claude -p` sa pretplatom radi.** `system/init` javlja `apiKeySource: "none"` kad su `ANTHROPIC_API_KEY` i `ANTHROPIC_AUTH_TOKEN` uklonjeni iz okruženja. Exit 0, `result` sa `subtype: "success"`, `is_error: false`.
2. **`rate_limit_event` stiže u svakom runu**, ne samo kad je limit potrošen. Stvarni oblik:
   - `rate_limit_info.status` = `allowed`
   - `resetsAt` = Unix vreme u **sekundama** (1796786400 = 2026-12-09 04:20 CET)
   - `rateLimitType` = `five_hour` (polje postoji iako ga dokumentacija ne navodi)
   - `unifiedWindows.five_hour` i `unifiedWindows.seven_day`, svaki sa `utilization` (0 do 1), `resetsAt`, `status`
   - `overageStatus`, `overageDisabledReason`, `isUsingOverage`
   Harness može da pauzira agenta pre nego što limit pukne, čitanjem `utilization` iz svakog runa.
3. **`--safe-mode` sa `-p` radi i zadržava pretplatu.** `apiKeySource: "none"`, MCP serveri 0 (inače 20), skillovi 20 (inače 148), pluginovi 10 (inače 27). Ne gasi sve skillove i pluginove.
4. **`-w <ime>` sa `-p` radi.** Pravi worktree u `<repo>/.claude/worktrees/<ime>` na grani `worktree-<ime>`. Posle runa worktree ostaje, označen kao `locked`, a fajl koji je agent napravio ostaje necommitovan.
5. **Potrošen Claude limit nije testiran**: ne može se izazvati bez trošenja pretplate.
6. **`total_cost_usd` postoji i uz pretplatu** (0.28 za "OK" zbog kreiranja keša od 34685 tokena sa punim korisničkim podešavanjima). To je procena, ne naplata.

## Codex

7. **`workspace-write` bez mreže:** `curl` pada sa DNS greškom (exit 6).
8. **Mreža se uključuje sa `-c sandbox_workspace_write.network_access=true`:** `curl` vraća HTTP 200.
9. **Commit iz worktree-a ne radi ni sa `--add-dir <repo>/.git`:** `git add` pada sa exit 128, `index.lock` na read-only fajl sistemu. Commit mora da radi harness.
10. **Neuspeh:** nepostojeći model daje `error` pa `turn.failed` event i **exit 1**.
11. **stderr upozorenje:** podešavanje traži ljudsko odobrenje, a `codex exec` sve zahteve za odobrenje odmah odbija. Harness ne sme da računa na odobrenja.
12. **`account/rateLimits/read` radi sa ChatGPT prijavom** preko `codex app-server` (JSON-RPC na stdio, posle `initialize` i `initialized`). Odgovor:
    - `rateLimits.primary`: `usedPercent` (5), `windowDurationMins` (10080, nedeljni prozor), `resetsAt` (Unix sekunde)
    - `secondary`: null na ovom planu
    - `planType`: `prolite`, `rateLimitReachedType`: null, `ordinaryUsageAllowed`: true
    - `rateLimitResetCredits`: jedan besplatan "Full reset" dostupan
13. **Sudar dva Codex procesa oko osvežavanja tokena nije testiran** namerno: GitHub issue #62688 pokazuje da se token može izgubiti, a gubitak bi tražio ponovnu prijavu na tvom nalogu.
