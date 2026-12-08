# OpenAI Codex CLI 0.174.0: behaviour for an unattended `codex exec` harness on ChatGPT login

Researched 2026-12-08. Local binary: `codex-cli 0.174.0` (verified, `codex --version`). Source citations point to `openai/codex` **main branch as fetched 2026-12-08**, not the `rust-v0.174.0` tag (the tag exists, verified via `gh api repos/openai/codex/git/ref/tags/rust-v0.174.0`); line details may differ slightly from 0.174.0. developers.openai.com/codex/* now 308-redirects to learn.chatgpt.com/docs/* (verified).

## exec sandbox, network, writable roots, worktrees, approvals

### Takeaway
On Linux `workspace-write` is enforced by bubblewrap plus seccomp (Landlock is legacy). Network is off by default and is turned on with `sandbox_workspace_write.network_access=true`. `.git` and `.codex` under writable roots are kept read-only, and for a git worktree the resolved gitdir (inside the main repo's `.git/worktrees/...`) is also read-only, so the agent cannot commit from inside the sandbox. In 0.174.0 `codex exec` has no `--ask-for-approval` and no `--full-auto`.

### Cited Findings
- Linux helper "uses bubblewrap for filesystem and namespace isolation, and seccomp for syscall filtering"; `src/seccomp.rs` "retains the legacy Landlock filesystem implementation" (verified): [codex-rs/linux-sandbox/README.md](https://github.com/openai/codex/blob/main/codex-rs/linux-sandbox/README.md)
- Codex uses the first `bwrap` on `PATH`, else a bundled helper that needs unprivileged user namespaces (verified): [Sandboxing](https://learn.chatgpt.com/docs/sandboxing)
- `WorkspaceWrite` policy: `writable_roots` are "Additional folders (beyond cwd and possibly TMPDIR)"; `network_access` "`false` by default"; `/tmp` and `$TMPDIR` writable unless `exclude_slash_tmp` / `exclude_tmpdir_env_var` (verified): [codex-rs/protocol/src/protocol.rs](https://github.com/openai/codex/blob/main/codex-rs/protocol/src/protocol.rs) (around L1255 to L1295)
- Writable roots carry `read_only_subpaths` so that `.codex`, `.git`, "notably `.git/hooks`" are not modified (verified): protocol.rs L1301 to L1310
- Protection "applies to typical repos (directory .git), worktrees/submodules (file .git with gitdir pointer)": when `.git` is a pointer file, the resolved gitdir is pushed as a read-only subpath; on Linux resolved gitdirs are mounted Read (verified): [codex-rs/protocol/src/permissions.rs](https://github.com/openai/codex/blob/main/codex-rs/protocol/src/permissions.rs) (L1625 to L1650, L2433 to L2445)
- Local `codex exec --help` (0.174.0) lists `-s/--sandbox {read-only,workspace-write,danger-full-access}`, `--add-dir` ("Additional directories that should be writable"), `--approve-for-me`, `--dangerously-bypass-approvals-and-sandbox`, `--worktree` ("Run the session in a new managed Git worktree"), `--skip-git-repo-check`, `--ephemeral`, `--ignore-user-config`; it contains neither `--ask-for-approval` nor `--full-auto` (verified, local help; grep count 0). Top level `codex --help` still has `-a/--ask-for-approval` (verified, local help).
- "By default, `codex exec` runs in a read-only sandbox"; `--full-auto` "is no longer supported", use `--sandbox workspace-write` or `--approve-for-me` (verified): [Non-interactive mode](https://learn.chatgpt.com/docs/non-interactive-mode)

### Inferences
- A harness that wants commits must run `git commit` itself outside codex, or add the gitdir via `--add-dir` (unverified whether `--add-dir` overrides the read-only carve-out).
- Network enable flag: `-c sandbox_workspace_write.network_access=true` (key name inferred from the policy struct and config naming; not run).

### Gaps
- Exact approval behaviour when exec hits a command needing escalation (auto-reject vs fail) was not read in source.

## `codex exec --json` event schema and exit codes

### Takeaway
JSONL events: `thread.started`, `turn.started`, `turn.completed` (with `usage`), `turn.failed` (with `error.message`), `item.started|updated|completed`, `error`. Failures exit with code 1 in many paths; a dedicated exit code for rate limits was not found.

### Cited Findings
- `ThreadEvent` serde names: `thread.started`, `turn.started`, `turn.completed`, `turn.failed`, `item.started`, `item.updated`, `item.completed`, `error` (verified): [codex-rs/exec/src/exec_events.rs](https://github.com/openai/codex/blob/main/codex-rs/exec/src/exec_events.rs)
- `turn.completed.usage`: `input_tokens`, `cached_input_tokens`, `cache_write_input_tokens` (serde default), `output_tokens`, `reasoning_output_tokens`; `turn.failed.error = {message}`; `error = {message}` (verified): exec_events.rs L50 to L97
- Item types (tag `type`, snake_case): agent_message, reasoning, command_execution, file_change, mcp_tool_call, collab_tool_call, web_search, todo_list, error (verified from struct list): exec_events.rs
- `turn.failed` message falls back to the last `error` event, else literal `"turn failed"`; error notifications append `additional_details` in parentheses (verified): [event_processor_with_jsonl_output.rs](https://github.com/openai/codex/blob/main/codex-rs/exec/src/event_processor_with_jsonl_output.rs) L486 to L602
- `codex-rs/exec/src/lib.rs` calls `std::process::exit(1)` in at least 10 places (verified grep), docs do not document exit codes (verified): [Non-interactive mode](https://learn.chatgpt.com/docs/non-interactive-mode)

### Gaps
- Which exact code path maps `turn.failed` to the process exit code was not traced; treat "non-zero, typically 1" as unverified for the turn-failure case. Harness should key on `turn.failed` / `error` events, not exit code.

## `codex app-server`, `account/rateLimits/read`, `model/list`

### Takeaway
App-server is documented (JSON-RPC over stdio by default), but the CLI marks the whole subcommand `[experimental]` in 0.174.0. `account/rateLimits/read` exists and is described as "fetch ChatGPT rate limits", so it is meant for ChatGPT auth; its exact response shape was not verified.

### Cited Findings
- Local help: `app-server  [experimental] Run the app server or related tooling`; transports `stdio://` (default), `unix://`, `ws://IP:PORT`, `off` (verified, local `codex app-server --help`)
- Docs: WebSocket transport "experimental and unsupported"; some methods gated behind `experimentalApi` capability (verified): [App Server](https://learn.chatgpt.com/docs/app-server)
- `model/list` request `{"method":"model/list","id":6,"params":{"limit":20,"includeHidden":false}}`, response `{"id":6,"result":{"data":[...],"nextCursor":null}}`; entries have `id, model, displayName, hidden, defaultReasoningEffort, supportedReasoningEfforts, inputModalities, supportsPersonality, isDefault`, optional `upgrade`, `upgradeInfo`; picker-visible models only by default (verified): [App Server](https://learn.chatgpt.com/docs/app-server)
- `account/rateLimits/read`: "fetch ChatGPT rate limits"; notification `account/rateLimits/updated` (verified): same page
- `account/read` returns `account` null or `{type:"chatgpt", email, planType}`; managed ChatGPT mode refreshes tokens automatically (verified): same page
- `codexErrorInfo` values include `usageLimitExceeded`, `contextWindowExceeded`, `badRequest`, `unauthorized`, `sandboxError`; error notifications carry `willRetry` (verified): same page

### Gaps
- Response JSON shape of `account/rateLimits/read` (primary/secondary windows, `usedPercent`, `resetsAt` field names) not retrieved; get it with `codex app-server generate-json-schema` locally (read-only, not run here).

## Rate limits on ChatGPT plans

### Takeaway
A limit hit surfaces as an error message "You’ve hit your usage limit..." with plan-specific text and a retry suffix built from `resets_at`; in exec JSON it arrives as `error` then `turn.failed`.

### Cited Findings
- `UsageLimitReachedError` Display strings: "You’ve hit your usage limit. Upgrade to Pro ..." (Plus), "... Visit https://chatgpt.com/settings/usage to purchase more credits" (Pro), "... send a request to your admin" (Team/Business), "You’ve hit your usage limit for {limit_name}. Switch to another model now," (per-model limit), each followed by `retry_suffix(resets_at)` (verified): [codex-rs/protocol/src/error.rs](https://github.com/openai/codex/blob/main/codex-rs/protocol/src/error.rs) L926 to L1017
- Note the curly apostrophe U+2019 in "You’ve": match on "hit your usage limit", not "You've".

### Gaps
- Exact wording of the retry suffix (e.g. "Try again at ...") and whether exec exit code differs for this case: not read.

## auth.json refresh concurrency

### Takeaway
Current source holds a cross-process file lock (`$CODEX_HOME/auth.lock`) when persisting refreshed tokens and aborts if the stored refresh token changed, but the network refresh call itself can still race: two processes using the same refresh token can make the server answer `refresh_token_reused`. OpenAI docs say do not share one auth.json across concurrent jobs. Several open issues report this failure.

### Cited Findings
- `lock_for_write` opens `home.join("auth.lock")` and calls `file.lock()` (OS file lock) plus an in-process mutex (verified): [codex-rs/login/src/auth/storage.rs](https://github.com/openai/codex/blob/main/codex-rs/login/src/auth/storage.rs) L195 to L207
- Refresh persistence under that lock reloads storage and errors "Account credentials changed during refresh." if refresh/access token differ from expected (verified): [codex-rs/login/src/auth/manager.rs](https://github.com/openai/codex/blob/main/codex-rs/login/src/auth/manager.rs) ~L1775 to L1800
- In-process refresh is serialized by `refresh_lock: Semaphore(1)` (verified): manager.rs L2263, L2435
- On 401, ChatGPT mode first reloads auth from disk (if account id matches), then refreshes (verified): manager.rs L2055 to L2060
- Server error `refresh_token_reused` maps to message "Your access token could not be refreshed because your refresh token was already used. Please log out and sign in again." (verified): manager.rs L249, L1883
- "Do not share the same file across concurrent jobs or multiple machines"; "Use one `auth.json` per runner or per serialized workflow stream"; mentions "another machine or concurrent job rotated the token first" (verified): [CI/CD auth](https://learn.chatgpt.com/docs/auth/ci-cd-auth)
- Open issues: #65248 refreshed tokens lost when auth.json held open (Windows, refresh_token_reused); #62688 app-server exits without draining in-flight refresh, leaving retired refresh token in auth.json; #40267 rotated refresh token never persisted (verified titles via `gh search issues`): [#65248](https://github.com/openai/codex/issues/65248), [#62688](https://github.com/openai/codex/issues/62688), [#40267](https://github.com/openai/codex/issues/40267)

### Inferences
- Parallel `codex exec` on one CODEX_HOME is not officially supported. Safer: one long-lived `codex app-server` owning the login and multiple threads on it (e.g. `codex exec --remote`), or serialize, or separate CODEX_HOMEs each with its own login. A copied auth.json shared across homes reuses the same refresh token, which is exactly the reuse case.
- Do not SIGKILL codex mid-run (issue #62688 pattern).

### Gaps
- Whether the lock covers the HTTP refresh request (not only the write) was not confirmed; the read code suggests it does not.

## Terms for automated use of ChatGPT subscription

### Takeaway
OpenAI documents ChatGPT-login automation as a supported but "advanced" path for trusted private automation, recommends API keys, and forbids public/open-source repos for it. No explicit prohibition of headless `codex exec` with a subscription was found.

### Cited Findings
- "The right way to authenticate automation is with an API key." "This is an advanced workflow for enterprise and other trusted private automation." "Do not use this workflow for public or open-source repositories." (verified): [CI/CD auth](https://learn.chatgpt.com/docs/auth/ci-cd-auth)
- "Treat `~/.codex/auth.json` like a password" (verified): [Non-interactive mode](https://learn.chatgpt.com/docs/non-interactive-mode)

### Gaps
- OpenAI Terms of Use / usage policy text on automated use of ChatGPT plans was not fetched.
