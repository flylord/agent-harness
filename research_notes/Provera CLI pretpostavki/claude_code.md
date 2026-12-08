# Claude Code CLI behaviour for an unattended `claude -p` harness (v2.1.340, checked 2026-12-08)

Sources checked: local `claude --help` output of 2.1.340; docs pages fetched 2026-12-08: https://code.claude.com/docs/en/headless , /authentication , /cli-reference , /errors , /legal-and-compliance , /agent-sdk/typescript ; CHANGELOG at https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md . No prompt was run, no config changed.

## What does `--bare` do?

### Takeaway
`--bare` skips hooks, CLAUDE.md auto-discovery, skills/commands/agents discovery, auto memory, plugin sync and settings-defined MCP servers, and it NEVER uses the subscription login: auth must be ANTHROPIC_API_KEY or apiKeyHelper. It is unusable for a Max-subscription-only harness.

### Cited Findings
- VERIFIED, local help: "Minimal mode: skip hooks (those defined in settings and by installed plugins; ...), LSP, plugin sync, attribution, auto-memory, background prefetches, keychain reads, and CLAUDE.md auto-discovery. Sets CLAUDE_CODE_SIMPLE=1. Anthropic auth is strictly ANTHROPIC_API_KEY or apiKeyHelper via --settings (OAuth and keychain are never read). ... Skills still resolve via /skill-name. Explicitly provide context via: --system-prompt[-file], --append-system-prompt[-file], --add-dir (CLAUDE.md dirs), --mcp-config, --settings, --agents, --plugin-dir." (`claude --help`, 2.1.340)
- VERIFIED: "skipping auto-discovery of your hooks, skills, custom commands, subagents, MCP servers, auto memory, and CLAUDE.md" ; "bare mode doesn't use your subscription login" ; "In bare mode, Claude Code never reads OAuth credentials or the system keychain." [headless](https://code.claude.com/docs/en/headless)
- VERIFIED: "Bare mode does not read `CLAUDE_CODE_OAUTH_TOKEN`. If your script passes `--bare`, authenticate with `ANTHROPIC_API_KEY` or an `apiKeyHelper` instead." [authentication](https://code.claude.com/docs/en/authentication)
- VERIFIED: settings files and their permission rules are still read; hooks do not run even if passed via `--settings` or a `--plugin-dir` plugin; only `--mcp-config` MCP servers connect; no system reminders; no background tasks/subagents. [headless](https://code.claude.com/docs/en/headless)
- VERIFIED: "`--bare` is the recommended mode for scripted and SDK calls ... and will become the default for `-p` in a future release." [headless](https://code.claude.com/docs/en/headless)

### Inferences
- A subscription-only harness must omit `--bare`. To approximate isolation without it: `--strict-mcp-config --mcp-config ...`, `--setting-sources` (limit user/project/local), `--system-prompt`/`--append-system-prompt`, `--disable-slash-commands`. `--safe-mode` (help: disables CLAUDE.md, skills, plugins, hooks, MCP; "Auth ... work normally") looks like the subscription-compatible alternative, but it is untested here.
- Watch for the announced default flip: if `-p` becomes bare by default, a subscription harness breaks.

### Gaps
- Whether `--safe-mode` combined with `-p` behaves identically to its help text was not tested (would need a run).
- Date/version of the "bare default for -p" change: not announced.

## Does `claude -p` work with a Pro/Max login, and does ANTHROPIC_API_KEY override it?

### Takeaway
Yes, `-p` uses the `/login` subscription OAuth (precedence item 7) or CLAUDE_CODE_OAUTH_TOKEN from `claude setup-token`. Any ANTHROPIC_API_KEY (or ANTHROPIC_AUTH_TOKEN, apiKeyHelper) in the env wins, and in `-p` it is used without asking. Terms limit subscriptions to "ordinary, individual usage".

### Cited Findings
- VERIFIED precedence: 1 cloud provider, 2 ANTHROPIC_AUTH_TOKEN, 3 ANTHROPIC_API_KEY ("In non-interactive mode (`-p`), the key is always used when present."), 4 apiKeyHelper, 5 CLAUDE_CODE_OAUTH_TOKEN ("Use this for CI pipelines and scripts where browser login isn't available"), 6 profiles, 7 subscription OAuth from /login. [authentication](https://code.claude.com/docs/en/authentication)
- VERIFIED: local help lists `setup-token  Set up a long-lived authentication token (requires Claude subscription)`.
- VERIFIED: "Advertised usage limits for Pro, Max, and Ultra plans assume ordinary, individual usage of Claude Code and the Agent SDK." [legal-and-compliance](https://code.claude.com/docs/en/legal-and-compliance)
- VERIFIED: "OAuth authentication is intended exclusively for purchasers of Claude Free, Pro, Max, Ultra, Team, and Enterprise subscription plans and is designed to support ordinary use of Claude Code and other native Anthropic applications." Developers building products, including with the Agent SDK, "should use API key authentication"; third parties may not "route requests through Free, Pro, Max, or Ultra plan credentials on behalf of their users". It does not prevent "an end user from signing in to the unmodified Claude Code binary with their own Claude subscription". [legal-and-compliance](https://code.claude.com/docs/en/legal-and-compliance)
- VERIFIED: Consumer Terms govern Free/Pro/Max/Ultra users. [legal-and-compliance](https://code.claude.com/docs/en/legal-and-compliance)

### Inferences
- A personal local harness running the unmodified binary under the owner's own Max login fits the "own subscription" wording; no doc explicitly blesses or forbids unattended personal automation beyond "ordinary, individual usage". Harness should `unset ANTHROPIC_API_KEY ANTHROPIC_AUTH_TOKEN` to avoid silent API billing.

### Gaps
- Consumer Terms text itself was not fetched; no explicit statement found on cron/unattended personal use volume.

## stream-json output, result event, exit codes

### Takeaway
`--output-format stream-json` (needs `--verbose`; partial tokens via `--include-partial-messages`) emits NDJSON of SDKMessage types. The `result` event has `subtype` success or one of four error subtypes, plus `is_error`. Exit 0 on success, non-zero on failure; SIGTERM gives 143.

### Cited Findings
- VERIFIED SDKResultMessage: success arm `subtype: "success"`, `is_error: boolean`, `result: string`, `api_error_status?`, `num_turns`, `stop_reason`, `total_cost_usd`, `usage`, `modelUsage`, `permission_denials`, `structured_output?`, `terminal_reason?`, `session_id`, `duration_ms`, `duration_api_ms`. Error arm `subtype: "error_max_turns" | "error_during_execution" | "error_max_budget_usd" | "error_max_structured_output_retries"`, `is_error`, `errors: string[]`, `startup_failure_reason?`, no `result` field. [agent-sdk/typescript](https://code.claude.com/docs/en/agent-sdk/typescript)
- VERIFIED: `api_error_status` = "HTTP status code of the API error that terminated the conversation". [agent-sdk/typescript](https://code.claude.com/docs/en/agent-sdk/typescript)
- VERIFIED: SDKMessage union includes (partial list seen) SDKTaskNotification/Started/Progress/Updated, SDKRateLimitEvent, SDKPermissionDeniedMessage, SDKAPIRetryMessage, SDKPromptSuggestionMessage, SDKInformationalMessage, model refusal fallback messages, etc.; plus assistant, user, system/init, stream_event. [agent-sdk/typescript](https://code.claude.com/docs/en/agent-sdk/typescript)
- VERIFIED: `system/api_retry` fields: attempt, max_retries, retry_delay_ms, error_status, error (`authentication_failed`, `oauth_org_not_allowed`, `account_on_hold`, `billing_error`, `rate_limit`, `overloaded`, `invalid_request`, `model_not_found`, `server_error`, `max_output_tokens`, `cloud_credential_error`, `unknown`). `system/init` carries model, tools, mcp_servers, mcp_server_errors, plugins, plugin_errors, capabilities. [headless](https://code.claude.com/docs/en/headless)
- VERIFIED: "Find each result message by type, because a message such as a task notification can follow a result and start another turn." [headless](https://code.claude.com/docs/en/headless)
- VERIFIED: "Claude Code exits with code 0 on success and a non-zero code when the run fails ... invalid flag ... error to stderr ... When a failure happens inside the run, such as missing authentication, Claude Code prints the failure as the result on stdout." SIGTERM exits 143. [headless](https://code.claude.com/docs/en/headless)
- VERIFIED CHANGELOG: "Fixed `claude -p` and Agent SDK sessions that could hang with no result after an internal error; they now report the error and exit with code 1". [CHANGELOG](https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md)

### Gaps
- Exact exit code per error subtype (e.g. whether error_max_turns exits 1) is not documented; only "non-zero".
- Whether a success-subtype result can carry `is_error: true` (e.g. API error ending a turn) is implied by the type but not spelled out.

## `rate_limit_event` and hitting the 5h/weekly limit in -p

### Takeaway
Documented as SDKRateLimitEvent. Fields: `rate_limit_info.status` ("allowed" | "allowed_warning" | "rejected"), `resetsAt?`, `utilization?`, `errorCode?: "credits_required"`, `canUserPurchaseCredits?`, `hasChargeableSavedPaymentMethod?`, `overageEnabled?`. No `rateLimitType` field in the documented type.

### Cited Findings
- VERIFIED type and text: "Emitted when the session encounters a rate limit." `credits_required` = "rejection is from a claude.ai subscription whose included usage is exhausted"; credit fields need v2.1.181+; `overageEnabled` on `allowed_warning` needs v2.1.295+. [agent-sdk/typescript](https://code.claude.com/docs/en/agent-sdk/typescript)
- VERIFIED: grep for `rateLimitType`, `five_hour`, `seven_day` in the TS reference and CHANGELOG: zero hits. (local grep of fetched files)
- VERIFIED CHANGELOG: "Improved headless `rate_limit_event` usage-limit warnings to say whether the account has extra usage turned on". [CHANGELOG](https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md)
- VERIFIED limit messages: "You've hit your session limit · resets 3:45pm", "You've hit your weekly limit · resets Mon 12:00am", "You've hit your Opus limit ...", "You've hit your Sonnet limit ...". "Claude Code blocks further requests until the reset time." Auto-wait-and-continue is described only for interactive sessions. [errors](https://code.claude.com/docs/en/errors)
- VERIFIED: `CLAUDE_CODE_RETRY_WATCHDOG_MAX_USAGE_LIMIT_WAIT_MS`: "With `CLAUDE_CODE_RETRY_WATCHDOG` set, the longest time ... one request waits for your plan's usage limit ... to reset. When the reset is further away than this cap, the request fails at once" (v2.1.301+). [errors](https://code.claude.com/docs/en/errors)

### Inferences
- In plain `-p` (no watchdog), a limit hit most likely yields a `rate_limit_event` with status "rejected" and a result whose text is the "You've hit your ... limit" message with non-zero exit. Unverified: requires a real limit hit.
- `resetsAt` is a number; unit (epoch seconds vs ms) is not stated.

### Gaps
- Exact result subtype/is_error/exit code on a usage-limit rejection in -p: not documented.
- Unit of `resetsAt`; existence of undocumented fields such as rateLimitType in real output: unverified. GitHub issues were not searched.

## Flags as of 2.1.340

### Takeaway
All requested flags exist except `--max-turns`, which is hidden from `--help` but documented in the CLI reference.

### Cited Findings
- VERIFIED local help: `--permission-mode` choices "acceptEdits", "auto", "bypassPermissions", "manual", "dontAsk", "plan"; `--permission-prompts host|none`; `--allowedTools/--allowed-tools`, `--disallowedTools/--disallowed-tools` (comma or space separated, e.g. "Bash(git *) Edit"); `--tools`; `--mcp-config <configs...>`; `--strict-mcp-config` "Only use MCP servers from --mcp-config"; `--append-system-prompt`, `--system-prompt`; `-w, --worktree [name]`; `--max-budget-usd`; `--no-session-persistence`; `--fallback-model`; `--json-schema`; `--setting-sources`; `--safe-mode`; `--restricted`.
- VERIFIED: `--max-turns` "Limit the number of agentic turns (print mode only). No limit by default." [cli-reference](https://code.claude.com/docs/en/cli-reference); absent from local `claude --help` (grep count 0).
- VERIFIED: `--permission-mode` accepts `default` too; `manual` is an alias for `default` (v2.1.200+). [cli-reference](https://code.claude.com/docs/en/cli-reference)
- VERIFIED: since v2.1.302, `-p` starts in Manual mode when nothing sets a mode; unapproved calls are denied. `dontAsk` denies anything that would prompt. [headless](https://code.claude.com/docs/en/headless)
- VERIFIED: `--permission-prompts none` for unattended runs; denials appear as `permission_denied` system messages and in `permission_denials`. Requires v2.1.259+. [headless](https://code.claude.com/docs/en/headless)
- VERIFIED: without `--bare`, `-p` runs project `.claude/settings.json` hooks and `.mcp.json` servers without a trust dialog. [headless](https://code.claude.com/docs/en/headless)

### Gaps
- `--worktree` behaviour combined with `-p` was not researched beyond its help line.
