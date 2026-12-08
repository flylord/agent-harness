# SuperPlane agent runner: what to reuse for a local claude/codex harness

Source: shallow clone of github.com/superplanehq/superplane at commit 24b86722d1d01376ba84eae99fb38fcce0f74c2e (2026-12-08). Base URL below: B = https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e. All "verified" items were read in that clone; nothing was executed. Languages: agent wrappers are Node.js (CommonJS, plain JS); control plane, runner daemon and process management are Go; repo setup is POSIX shell generated from Go strings.

## How are claude, codex and opencode invoked?

### Takeaway
Each CLI is wrapped by a small Node script (`run.js <prompt-file> [model] [thinking]`) that builds an argv array, spawns the CLI with stdout piped and parses JSONL line by line. Claude runs with `--bare -p --output-format stream-json --permission-mode acceptEdits --allowedTools Bash,Read,Edit,Write`; Codex runs `codex exec --json --dangerously-bypass-approvals-and-sandbox`, with MCP passed via `-c` TOML overrides.

### Cited Findings
- Pinned versions in the image: Claude Code 2.1.282, opencode 1.18.31, Codex 0.171.0, installed with npm (verified) [B/release/runner/Dockerfile L27-29, L52-54](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/release/runner/Dockerfile)
- Claude argv (verified) [B/pkg/components/runner/claude/run.js L348-388](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/components/runner/claude/run.js):
  ```js
  ["--bare","-p","--output-format","stream-json","--verbose","--include-partial-messages",
   "--permission-mode", claudePermissionMode(), "--add-dir",".",
   "--append-system-prompt", SYSTEM_PROMPT]
  // then optional --mcp-config <file>, --allowedTools, --disallowedTools, --model, --effort low|medium|high, --resume <id>, "--", prompt
  ```
- Permission mode is `acceptEdits` normally and `default` for read-only planning; a code comment explains `plan` mode is avoided because it blocks MCP tools, and in `-p` mode `default` treats `--allowedTools` as the allowlist (verified) [claude/run.js L153-165](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/components/runner/claude/run.js)
- `BASE_ALLOWED_TOOLS = "Bash,Read,Edit,Write"`, planning uses `"Read,Bash"`; MCP servers are allowed as `mcp__<name>` and per-tool disables become `--disallowedTools mcp__<server>__<tool>` (verified) [claude/run.js L99-150](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/components/runner/claude/run.js)
- MCP config is generated per task as `$TASK_DIR/mcp.runtime.json` with `{mcpServers:{name:{type:"http",url,headers}}}` plus a stdio node server (verified) [claude/run.js L242-262](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/components/runner/claude/run.js)
- The prompt is read from a file and passed as the last argv after `--`; a fixed system prompt asks for plain terminal text, no Markdown (verified) [claude/run.js L53-56, L388](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/components/runner/claude/run.js)
- Follow-up turns: session id is captured from any event's `session_id`, stored in a file, and later turns add `--resume <id>`; a `prompt_count` file counts turns (verified) [claude/run.js L264-292](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/components/runner/claude/run.js)
- If `stdbuf` exists the CLI is run as `stdbuf -oL -eL claude ...` to force line buffering (verified) [claude/run.js L390-395](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/components/runner/claude/run.js)
- Claude auth is an Anthropic API key only (`ANTHROPIC_API_KEY`, optional `ANTHROPIC_BASE_URL`); no Claude subscription login exists in this runner (verified) [B/pkg/components/runner/claude/spec.go L11-12](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/components/runner/claude/spec.go), [claude/component.go L63, L81](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/components/runner/claude/component.go)
- Skills: before the prompt command a shell function copies `$TASK_DIR/.claude/skills/*` and `.agents/skills/*` into the repo working dir, never overwriting an existing project skill, and adds them to `.git/info/exclude` so they are not committed (verified) [B/pkg/components/runner/agent_task.go L211-246](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/components/runner/agent_task.go)
- No code in pkg/components/runner mentions CLAUDE.md (verified by search, non-test .go/.js files).
- Codex argv (verified) [B/pkg/components/runner/codex/run.js L187-209](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/components/runner/codex/run.js):
  ```js
  ["exec", ...(sessionID ? ["resume", sessionID] : []), "--json", "--skip-git-repo-check",
   "--dangerously-bypass-approvals-and-sandbox", ...mcpOverrides, "-m", model,
   "-c", `model_reasoning_effort="high"`]
  ```
  MCP servers are injected as `-c mcp_servers.<key>.url=...`, `.http_headers.<h>=...`, `.disabled_tools=[...]`, and stdio servers with `.command`, `.args`, `.env_vars`, plus per-tool `approval_mode="approve"` (verified) [codex/run.js L268-341](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/components/runner/codex/run.js)
- opencode argv starts `["--pure","run","--format","json","--thinking","--auto"]` with a generated `opencode.json` pointed to by `OPENCODE_CONFIG` (verified) [B/pkg/components/runner/openrouter/run.js L700, L972-981](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/components/runner/openrouter/run.js)

### Inferences
- `--bare` is a problem for the user's harness: per Claude Code docs (not checked here) bare mode skips OAuth/keychain auth and CLAUDE.md/skill auto discovery, so it fits SuperPlane's API key model but not a subscription login. The user should drop `--bare` and keep the rest of the argv. Unverified against current Claude Code docs.
- The skill copy plus `.git/info/exclude` trick is directly reusable in a worktree harness to inject harness skills without polluting commits.
- `--dangerously-bypass-approvals-and-sandbox` is acceptable for SuperPlane because the task runs in a disposable VM/container; on a workstation with a systemd user service it gives Codex full user rights. Prefer `--sandbox workspace-write` locally (flag not verified in this repo).

### Gaps
- Whether `.claude/skills` in the cwd is actually loaded under `--bare` was not tested; SuperPlane's comment claims Claude loads SKILL.md from the working dir.

## How is output parsed, and how are usage, rate limits, errors and timeouts detected?

### Takeaway
Both wrappers use `readline` over stdout, `JSON.parse` per line (non JSON lines are printed raw), and a switch on `event.type`. The key lesson: `claude -p` exits 0 even when the `result` event has `is_error: true`, so failure = nonzero exit OR `result.is_error`.

### Cited Findings
- Claude event types handled: `system` (subtype `api_retry` counted), `stream_event`, `assistant` (per message `usage`), `user`, `result` (`is_error`, `result`/`error` text, billed usage, `total_cost_usd`), `rate_limit_event` (sets `sawRateLimit`) (verified) [claude/run.js L560-645, L861-872](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/components/runner/claude/run.js)
- Failure rule with the code comment "claude -p exits 0 even when its own result event reports is_error" (verified) [claude/run.js L433-441](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/components/runner/claude/run.js):
  ```js
  const failed = exitCode !== 0 || formatter.resultFailed();
  ```
- Codex: `error` and `turn.failed` events carry the message; the last event with `usage` is kept and normalised: `input_tokens|prompt_tokens`, `output_tokens|completion_tokens`, `cached_input_tokens -> cache_read_input_tokens`, `reasoning_output_tokens -> reasoning_tokens` (verified) [codex/run.js L482-490, L759-776](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/components/runner/codex/run.js)
- Codex exit code is forced to 1 if an error message was seen while the process exited 0 (verified) [codex/run.js L640](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/components/runner/codex/run.js)
- Codex error classification by regex: `hard` (invalid key, unauthorized, unknown model, context overflow), `rate_limit` (`rate limit exceeded|rate limit reached|please retry shortly|429|too many requests`), `retryable` (502/503/504/529, overloaded, timeout, econnreset) (verified) [codex/run.js L875-898](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/components/runner/codex/run.js)
- Per task usage is accumulated in `$TASK_DIR` by `llm_usage.js accumulate(taskDir,{model,usage,total_cost_usd,modelCallOutcomes})` (verified) [claude/run.js L466-490](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/components/runner/claude/run.js), file [B/pkg/components/runner/llm_usage.js](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/components/runner/llm_usage.js) (202 lines, not read in full)
- The final result is written as one JSON line to `$SUPERPLANE_RESULT_FILE` (verified) [claude/run.js L443-445](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/components/runner/claude/run.js)
- Subscription quota for Codex is read proactively by spawning `codex app-server --listen stdio://` and sending JSON-RPC `initialize`, `initialized`, `account/rateLimits/read` (result `rateLimitsByLimitId` or `rateLimits`) and `model/list`, with a 10s timeout and kill of the whole process group (verified) [B/pkg/components/runner/codex/codex_subscription.js L326-453](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/components/runner/codex/codex_subscription.js)
- Timeout: default task timeout 3600 s, passed to the task as `SUPERPLANE_EXECUTION_TIMEOUT_SECONDS` (verified) [B/pkg/components/runner/spec.go L24](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/components/runner/spec.go), [B/pkg/components/runner/environment.go L21-24, L418-426](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/components/runner/environment.go)

### Inferences
- For "pause on subscription rate limit": on Claude, treat `rate_limit_event` plus a `result.is_error` as the pause trigger; on Codex, the regex classifier plus the `account/rateLimits/read` probe before dequeuing a task is the best pattern found. Copy both (JS, ~60 lines total).
- The Claude wrapper does not pause on `rate_limit_event`; it only logs a notice. Pausing the queue is something the user must add.

### Gaps
- The exact JSON shape of `rate_limit_event` (reset time field) was not inspected; check `claude/run.js` around L640 or the test fixtures in `claude/run_test.go`.

## How does the Codex ChatGPT subscription login work and how is auth reused?

### Takeaway
They run `codex login --device-auth` with a private `CODEX_HOME`, scrape the URL and user code from its output, and after success store `auth.json` server side, then delete the local home. Each task gets a fresh `CODEX_HOME` restored from the stored bundle, with the refresh token replaced by a lease secret and refreshes proxied by the server.

### Cited Findings
- `CODEX_HOME` defaults to `$TASK_DIR/codex-home`, auth file `auth.json` inside it, created with mode 0700 (verified) [codex_subscription.js L23-32, L482-484](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/components/runner/codex/codex_subscription.js)
- Device login and output scraping (verified) [codex_subscription.js L456-523](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/components/runner/codex/codex_subscription.js):
  ```js
  spawn("codex", ["login", "--device-auth"], { env: childEnv, stdio: ["ignore","pipe","pipe"] });
  // url:  /https:\/\/[^\s)]+/   code: /\b([A-Z0-9]{4,8}(?:-[A-Z0-9]{4,8})+)\b/
  ```
- Server side: OAuth client id `app_EMoamEEZ73f0CkXaXp7hrann`, token URL `https://auth.openai.com/oauth/token`, refresh window 10 min; the runner copy of auth.json has its refresh token swapped for a lease secret (verified) [B/pkg/components/runner/codex_subscription.go L17-22, L184-200](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/components/runner/codex_subscription.go)
- Permanent refresh failure codes: `refresh_token_expired`, `refresh_token_reused`, `refresh_token_invalidated`, `invalid_grant`, `invalid_refresh_token`, `token_expired` (verified) [B/pkg/components/runner/codex_token_refresh.go L104-108](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/components/runner/codex_token_refresh.go)
- Codex replaces auth.json atomically, so they watch the directory to capture renewed credentials (verified, comment) [codex_subscription.js L119](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/components/runner/codex/codex_subscription.js)

### Inferences
- On one workstation none of the lease and proxy machinery is needed: one `codex login --device-auth` (or normal login) into `~/.codex` is enough. The one lesson worth keeping: two parallel Codex processes sharing one `auth.json` can race on refresh (`refresh_token_reused` is a listed failure), so serialize or share a single CODEX_HOME carefully. That race is inferred, not tested.

## Sandbox lifecycle, cloning, branches, git tokens, cancellation

### Takeaway
SuperPlane runs each task in a disposable host or Docker executor on a VM image, clones fresh (not worktrees), and kills the whole process group on cancel. Only the process group kill and branch race handling are relevant to a local worktree harness.

### Cited Findings
- Runner daemon: registers, holds a WebSocket, executes with host or Docker engine, uploads log chunks, ephemeral runners exit after one task (verified) [B/pkg/runners/README.md](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/runners/README.md)
- Process group handling (Go): `Setpgid=true`, cancel sends SIGTERM to `-pgid`, waits 100 ms, then SIGKILL (verified) [B/pkg/runners/agent/process_group_unix.go](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/runners/agent/process_group_unix.go). Node equivalent used for Codex: `spawn(..., {detached:true})` then `process.kill(-child.pid, "SIGKILL")`, needed because the npm launcher starts a native child (verified) [codex_subscription.js L329-360](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/components/runner/codex/codex_subscription.js)
- Clone with `git clone --depth 1`; private clone uses an inline credential helper so the token never lands in the URL or config: `git -c credential.helper= -c 'credential.helper=!f() { echo username=superplane; echo "password=$TOKEN"; }; f' clone ...` (verified) [B/pkg/components/runner/workspace_agent_resources.go L693](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/components/runner/workspace_agent_resources.go)
- Branch race: if the remote branch already exists, `git fetch origin <b>; git checkout -B <b> origin/<b>`; commits use `git commit -s` with a fixed bot identity (verified) [workspace_agent_resources.go L750-775](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/components/runner/workspace_agent_resources.go)
- Stderr is piped through a redactor before logging (verified, `pipeRedactedStderr`) [claude/run.js L413](https://github.com/superplanehq/superplane/blob/24b86722d1d01376ba84eae99fb38fcce0f74c2e/pkg/components/runner/claude/run.js)

### Gaps
- PR creation code was not located within budget; candidates are B/pkg/integrations/claude/runcodeagent/prompt.go and B/pkg/grpc/actions/factories/pr_feedback_template.go (unverified).
- No git worktree usage found in the runner (search for `git worktree` returned nothing).

## What is worth copying

### Takeaway
Copy patterns, not code: the runner is tightly coupled to SuperPlane env vars, task dirs and backend APIs (claude/run.js alone is 1450 lines). Reuse about five small pieces in TypeScript.

### Inferences
- Copy: Claude argv minus `--bare`; the `exitCode !== 0 || result.is_error` rule; session id capture and `--resume`; the Codex `exec --json` argv and usage normaliser; the Codex error regex classifier; the `app-server` `account/rateLimits/read` probe; process group kill (`detached:true` + `kill(-pid)`); skill copy with `.git/info/exclude`; inline credential helper for git tokens.
- Skip: JWT scoped tokens, lease secrets, OpenRouter child keys, live log chunk upload, planning MCP, activity stream.
- License of the repo was not checked; check before copying code verbatim.
