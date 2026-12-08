# SuperPlane agent runtime (researched 2026-12-08)

Source code checked: github.com/superplanehq/superplane, shallow clone at commit 24b86722d1d01376ba84eae99fb38fcce0f74c2e (2026-12-08). File links below point to `main`.

## 1. Which harness runs the agent, and how is it chosen?

### Takeaway
SuperPlane runs the real Claude Code CLI (`@anthropic-ai/claude-code`, invoked as `claude --bare -p ...`) for Anthropic models, Codex CLI for OpenAI models, and OpenCode for OpenRouter models. The harness follows from the model provider; the user does not pick it separately. VERIFIED (docs plus source).

### Cited Findings
- VERIFIED: "SuperPlane picks the harness, the program that runs the agent loop, from your model provider: OpenCode, Claude Code, or Codex." [docs: concepts/agents](https://docs.superplane.com/concepts/agents)
- VERIFIED: the runner image installs `@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}`, `opencode-ai@${OPENCODE_VERSION}`, `@openai/codex@${CODEX_VERSION}` and Playwright via `npm install -g`. [release/runner/Dockerfile](https://github.com/superplanehq/superplane/blob/main/release/runner/Dockerfile); the same list appears in the AWS and GCE packer `install.sh` scripts.
- VERIFIED: provider dispatch in [pkg/components/runner/superplane/component.go](https://github.com/superplanehq/superplane/blob/main/pkg/components/runner/superplane/component.go): `UsageProviderAnthropic` gives `claude.RunClaudeCodeSpec`, `UsageProviderOpenAI` gives `codex.RunCodexSpec`, `UsageProviderOpenRouter` gives `openrouter.RunOpenRouterSpec` (OpenCode, spawned as `opencode` in `pkg/components/runner/openrouter/run.js`).
- VERIFIED: the Claude runner ([pkg/components/runner/claude/run.js](https://github.com/superplanehq/superplane/blob/main/pkg/components/runner/claude/run.js)) spawns the CLI with `--bare -p --output-format stream-json --verbose --include-partial-messages --permission-mode <mode> --add-dir . --append-system-prompt <SYSTEM_PROMPT>`, plus `--mcp-config`, `--allowedTools`/`--disallowedTools`, `--model`, `--effort`, `--resume`. This is the CLI, not the Agent SDK library.
- VERIFIED: onboarding accepts harness values `claude-code`, `cursor`, `codex`, `superplane` (`ValidateFactoryOnboardingAgentHarness`, pkg/models/factory_onboarding.go). What "cursor" does at runtime was not checked.
- VERIFIED (separate, older feature): a "Run Code Agent" component in the Claude integration uses Claude Managed Agents with a network-enabled sandbox. [docs/components/Claude.mdx in repo](https://github.com/superplanehq/superplane/blob/main/docs/components/Claude.mdx)

### Inferences
- `--bare` in Claude Code skips auto-discovery of CLAUDE.md, hooks, plugins and skill directories, and authenticates only from `ANTHROPIC_API_KEY`. UNVERIFIED here (this is Claude Code behaviour, not checked against Claude Code docs in this session). If true, it conflicts with the docs claim that agents read CLAUDE.md (see section 3), unless SuperPlane injects those files into the prompt itself. Not resolved.

### Gaps
- Exact Claude Code / Codex / OpenCode versions pinned in the Dockerfile were not recorded.

## 2. Claude Pro/Max subscription or Codex/ChatGPT subscription?

### Takeaway
ChatGPT subscriptions are supported for Codex (device code sign-in, per task owner). No Claude Pro/Max, OAuth or `claude setup-token` path exists in docs or the Claude runner code; Anthropic access is via SuperPlane hosted credits or an Anthropic API key. VERIFIED for what exists; absence of Claude subscription support is VERIFIED only as "not found".

### Cited Findings
- VERIFIED: model sources per workspace are: SuperPlane models (all plans, credits at API rates plus 10% on Pay-as-you-go, Starter, Team), your API key for "Anthropic, OpenAI or OpenRouter" (Team and Enterprise, no markup), or "ChatGPT subscriptions" for Codex (all plans). Enterprise can connect e.g. AWS Bedrock. [docs: billing/model-sources](https://docs.superplane.com/billing/model-sources)
- VERIFIED: "Sandbox time uses SuperPlane credits with every source. A connected provider key or Codex subscription does not cover sandbox charges." [same page](https://docs.superplane.com/billing/model-sources)
- VERIFIED: BYOS "runs Codex on a personal ChatGPT subscription on any SuperPlane plan"; connection by device code (enable device sign-in in ChatGPT Security settings, click Connect ChatGPT, enter code); one connection per organization member, works across workspaces; each task uses its owner's subscription and its limits; the default task owner must have ChatGPT connected. Claude is not mentioned. [docs: billing/bring-your-own-subscription](https://docs.superplane.com/billing/bring-your-own-subscription)
- VERIFIED: credential sources in code are `secret`, `integration`, `hosted`, `subscription` (pkg/components/runner/agent_steps.go). `subscription` appears only in the Codex runner and `codex_subscription.go` / `codex_token_refresh.go` (token refresh through a SuperPlane endpoint). The Claude runner contains no subscription handling; its component doc says the key is used "as `ANTHROPIC_API_KEY`" (pkg/components/runner/claude/component.go). A search of the repo for `setup-token` and `CLAUDE_CODE_OAUTH_TOKEN` returned nothing.

### Gaps
- No public statement found on whether Claude subscription support is planned.

## 3. MCP servers, skills, CLAUDE.md / AGENTS.md, setup steps

### Takeaway
Remote HTTPS MCP servers only (catalog or custom URL on a public host, optional secret headers, per-tool toggles). Local stdio MCP servers are not offered to users; the only stdio server is SuperPlane's own. Workspace skills are single-file SKILL.md. Setup steps are workspace-wide shell commands. VERIFIED.

### Cited Findings
- VERIFIED: custom MCP servers are added "by URL: enter the server's `https` URL"; "Custom servers need an `https` URL on a public host"; headers have "a name and a secret"; catalog servers mostly sign in with the service, some (GitHub, CircleCI) take an access token; tools can be turned off per server; servers apply to every automation run in the workspace. No stdio or SSE mentioned. [docs: agent-environment/mcp-servers](https://docs.superplane.com/agent-environment/mcp-servers)
- VERIFIED: `writeClaudeMCPConfig` in run.js writes workspace servers as `{type, url, headers}` only, plus the built-in `superplane` server as stdio (`node superplane_mcp/server.js`). [run.js](https://github.com/superplanehq/superplane/blob/main/pkg/components/runner/claude/run.js)
- VERIFIED: skills: SKILL.md with `name`, `title`, `description` frontmatter, called as `/name` from a Prompt step; workspace skills apply to every run; agents also read SKILL.md files in cloned repos; "A skill is one `SKILL.md` file. Extra files aren't included."; names lowercase, `superplane` reserved; system skills can be edited but not removed. [docs: agent-environment/skills](https://docs.superplane.com/agent-environment/skills)
- VERIFIED (docs claim): agents read "`AGENTS.md`, `CLAUDE.md`, contribution guides, and `SKILL.md` files in the repositories they check out." [docs: concepts/agents](https://docs.superplane.com/concepts/agents). See the `--bare` caveat in section 1.
- VERIFIED: setup steps run on every automation run, after repos are cloned, in the primary repo, one line at a time (state does not persist between lines, use `&&`); a failure fails the run; opt out per automation with `agent.skip_setup_commands: true`; per-automation prep belongs in a Bash step. [docs: agent-environment/setup-steps](https://docs.superplane.com/agent-environment/setup-steps)
- VERIFIED: built-in agent tools cover tasks, owners, checks, artifacts, pull requests. [docs: concepts/agents](https://docs.superplane.com/concepts/agents)

### Gaps
- No documented limit on number of MCP servers or skills.
- Whether repo `.mcp.json` or `.claude/` settings are honoured: not found.

## 4. Sandbox, runners, network, secrets

### Takeaway
Each run gets a fresh sandbox on a runner (SuperPlane cloud or your own). Secrets are org-level and injectable only into Bash steps. Network policy and self-hosted runner setup are not documented on the pages checked. Partly VERIFIED.

### Cited Findings
- VERIFIED: "Each automation run gets a fresh sandbox on a runner"; repos are cloned and commands run there; SuperPlane cloud runners or your own can be used. [docs: concepts/agents](https://docs.superplane.com/concepts/agents)
- VERIFIED: runner images are built from release/runner/Dockerfile and packer templates for AWS and GCE; the image includes gh, Python, Playwright with Chromium, ffmpeg, whisper-cli, yt-dlp. [Dockerfile](https://github.com/superplanehq/superplane/blob/main/release/runner/Dockerfile)
- VERIFIED: agent specs carry `MachineType` and `ExecutionTimeoutSeconds` (superplane/component.go). Actual values not checked.
- VERIFIED: "Only Bash steps can name secrets"; listed secrets become env vars; values are hidden in run output; secrets belong to the organization. [docs: agent-environment/secrets](https://docs.superplane.com/agent-environment/secrets)
- VERIFIED: hosted credentials overwrite any user-supplied `ANTHROPIC_API_KEY` in the environment (`InjectHostedCredentials`, pkg/components/runner/hosted_test.go).
- VERIFIED: docs.superplane.com/agent-environment/runners returns 404.

### Gaps
- Network egress policy of cloud sandboxes: not found.
- How to register your own runner: not found on the docs pages fetched; repo has `docs/self-hosting` (not read).
- Machine sizes and default timeout: not found.
- GitHub issues were not reviewed.
