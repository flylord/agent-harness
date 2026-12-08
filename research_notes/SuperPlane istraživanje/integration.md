# SuperPlane integration surfaces for an external project manager

Researched 2026-12-08 from docs.superplane.com and github.com/superplanehq/superplane. Every claim below was read on the cited page that day unless it sits under Inferences or Gaps.

## Inbound: webhooks, API, CLI, MCP server

### Takeaway
The external tracker can push work into SuperPlane through workspace webhooks (JSON, 512 KB, bearer/header/HMAC auth). The SuperPlane CLI and API can also do this with an org API key. SuperPlane's own MCP server serves editors and outside agents over OAuth. Task operations (create, get, move, close) exist as agent tools and CLI commands, but moving a task requires an automation run context.

### Cited Findings
- Webhooks are created in workspace Settings > Webhooks. Auth is a bearer token (`Authorization` header), a header token (default `X-Webhook-Token`) or an HMAC SHA-256 signature (default header `X-Signature-256`, value `sha256=`+signature). The secret is shown once. [Webhooks](https://docs.superplane.com/automations/webhooks/)
- The body must be JSON, up to 512 KB. No schema is imposed: the agent reads the body. An automation can use several webhooks, each once. Regenerating the secret invalidates the old one at once and keeps the URL. [Webhooks](https://docs.superplane.com/automations/webhooks/)
- A webhook-started run has no task. The agent can create a task or find and move a waiting one (`superplane task get --commit <sha>`, `superplane task move --task <task> --stage "Done"`). [Webhooks](https://docs.superplane.com/automations/webhooks/); [Stages](https://docs.superplane.com/workspaces/stages/)
- Trigger YAML: `triggers: - uses: webhook, config: { webhook_id: <id> }`. [Webhooks](https://docs.superplane.com/automations/webhooks/)
- `create_task` takes `title` (max 256 chars), `description` (max 20000) and `origin` (an http(s) link). If a non-closed task already has that origin, the existing task is returned with `created: false`. This dedupes by external URL. [Agent tools](https://docs.superplane.com/integrations/agent-tools/)
- `get_task` selects by task id/key, PR URL, PR number+repository, commit SHA or `origin`. [Agent tools](https://docs.superplane.com/integrations/agent-tools/)
- The CLI is `npm install -g @superplane/cli` (macOS/Linux only), authenticated with `SUPERPLANE_URL` and `SUPERPLANE_TOKEN`. The CLI page documents `whoami`, `connect`, `workspace list/active` and `tasks list --output json`, and calls these "read-only commands". [CLI](https://docs.superplane.com/cli/)
- API keys belong to the organisation. They have the role Operator, Maintainer or Admin, org-wide or limited access, and an expiry. They are "used with the CLI or the API". [API keys](https://docs.superplane.com/organization/api-keys/)
- The repo contains `api/swagger/swagger-ui.html`, and the CLI page links to an "API reference for endpoint definitions and client generation". [GitHub repo](https://github.com/superplanehq/superplane); [CLI](https://docs.superplane.com/cli/)
- SuperPlane's MCP server is at `https://app.superplane.com/mcp` (self-hosted: own origin + `/mcp`). It uses Streamable HTTP with OAuth only: no API token goes in the client config. Access is limited to the workspaces and operations approved at sign-in. The page does not list the tools. [MCP client](https://docs.superplane.com/agents/mcp/)
- Movement "requires a task-linked execution or merge-check automation run with tasks:move permission". Webhook-started and schedule-started runs "cannot move tasks". [Agent tools](https://docs.superplane.com/integrations/agent-tools/); **contradicted by** [Stages](https://docs.superplane.com/workspaces/stages/) and [Webhooks](https://docs.superplane.com/automations/webhooks/), which show a webhook automation moving a waiting task with `--task`.

### Inferences
- The cleanest inbound path: the tracker POSTs `{id, title, url, ...}` to a webhook, and a prompt step calls `create_task` with `origin` set to the tracker task URL. The `origin` gives idempotency and a backlink.
- Starting an automation directly from outside goes only through a webhook trigger (or `manual` from the UI). No documented "start automation" API call was found.

### Gaps
- The exact webhook URL format, HTTP response codes, rate limits and HMAC encoding (hex or base64) are not documented.
- The REST endpoint list was not read: the swagger file exists, but no endpoint catalogue was fetched.
- The tool list of SuperPlane's MCP server is not documented.
- Whether the CLI can create or move tasks outside an automation run (with a plain API key) is not documented. The CLI page says read-only. The `task create/move` commands are documented only inside automation runs.
- The webhook-move contradiction above is unresolved.

## Outbound: calling the external tracker back

### Takeaway
There is no dedicated HTTP or webhook step type. Outbound calls go through Bash steps (shell commands with named secrets) or through an external MCP server added to the agent environment. A self-built tracker MCP server over public HTTPS can be attached, with auth headers stored as secrets.

### Cited Findings
- Only two step types exist: `bash` and `prompt`. Each step has `name`, optional `working_directory`, and only Bash steps can list `secrets`. Steps run in order in one sandbox and share files. [Steps](https://docs.superplane.com/automations/steps/)
- Custom MCP servers are added under Agent, by catalog or URL. Custom servers "need an `https` URL on a public host". Each auth header has a name and a secret. Individual tools can be disabled. A server applies to every agent in the workspace. [MCP servers](https://docs.superplane.com/agent-environment/mcp-servers/)
- The docs example runs a deploy script in a Bash step with "deployment credentials through the Bash step's secrets", then attaches a link. [Agent tools](https://docs.superplane.com/integrations/agent-tools/)

### Inferences
- `curl` to the tracker's REST API from a Bash step should work if the sandbox has network egress. Not verified.
- The tracker's MCP server must be exposed on a public HTTPS host. A localhost or LAN-only server will not work with SuperPlane Cloud. Self-hosted rules were not checked.

### Gaps
- Sandbox network egress policy and the tools available in the image (is `curl` there?) are not documented on the pages read.
- No outbound "notify on stage change" webhook or event subscription was found.

## Task model, triggers, external tracker sync

### Takeaway
A workspace is a board of stages from Backlog to Done. Automations hang on stages and start on six trigger types. Built-in intakes for GitHub Issues, Dependabot, Jira, Linear and Sentry create tasks and link back to the source. The docs describe no two-way status sync, so write-back to a custom tracker has to be built.

### Cited Findings
- The triggers are `task_enters_stage`, `task_leaves_stage`, `pull_request_updated` (Verify only), `manual`, `schedule` (cron, workspace-level) and `webhook` (workspace-level). [Triggers](https://docs.superplane.com/automations/triggers/)
- Backlog is always first and Done always last. A new workspace has Implement (auto-advance on) and Verify (off). The limit is 64 stages with names of 1 to 64 chars. Custom stages allow only the `task_enters_stage`, `manual` and `webhook` triggers. Moving to Done closes the task as completed. Moving to Backlog returns it to draft. [Stages](https://docs.superplane.com/workspaces/stages/); [Agent tools](https://docs.superplane.com/integrations/agent-tools/)
- A task has a title, description, source (origin), stage, owner, artifacts (markdown note, branch, link, file, each with an optional key that replaces on save), linked PRs (one per repo) and checks (score/max/level/reason), plus cost and token usage. [Tasks](https://docs.superplane.com/concepts/tasks/)
- Other agent tools: `list_tasks`, `close_task` (result: completed/rejected/failed), `list_members`, `suggest_task_owner`, `assign_task_owner`, `list_checks`, `add_checks`, `remove_checks`, `list_artifacts`, `get_artifact`, and artifact add (link/markdown/file). [Agent tools](https://docs.superplane.com/integrations/agent-tools/)
- `move_task` takes a stable stage key (`column`) or `next`. The Bash form is documented both as `--column` ([Agent tools](https://docs.superplane.com/integrations/agent-tools/)) and as `--stage "Deploy"` / `--previous` ([Stages](https://docs.superplane.com/workspaces/stages/)). The two pages disagree.
- Intakes: "An intake is an automation that creates tasks." The built-in ones are GitHub issues, Dependabot, Jira (Atlassian OAuth), Linear (one team, optional project/label filter) and Sentry. Each links the task back to its item and can import up to 3 newest open items. For other tools, "build your own intake that starts on a workspace webhook or on a schedule". [Intake sources](https://docs.superplane.com/guides/intake-sources/)

### Inferences
- A custom tracker can be integrated in the same pattern SuperPlane recommends: a webhook or schedule intake inbound, with `origin` as the join key.
- For status back, add a `task_enters_stage` or `task_leaves_stage` automation in each stage that calls the tracker (Bash curl or tracker MCP) with the stage name.

### Gaps
- Whether the Jira or Linear intakes write status or comments back to the source is not stated. The page only says "links the task back".
- No comment tool was seen in the agent tools part read (the page was read up to the artifacts section). Notes are kept as markdown artifacts.

## Workspace as code (.superplane/main.yml)

### Takeaway
`main.yml` (`apiVersion: v2`, `kind: Factory`) declares the workspace name, ordered stages with `auto_advance`, and automation references. Each automation is a separate `kind: Automation` file with triggers and steps.

### Cited Findings
- The manifest has the keys `apiVersion`, `kind: Factory`, `name`, `stages[]` (`id`, `name`, `auto_advance`, `automations[]` of `id`/`name`/`uses: automations/<file>.yml`) and `repositories` (export-managed, edit through the UI). YAML anchors are not supported. Automation names are unique per workspace. [Workspace as code](https://docs.superplane.com/workspaces/workspace-as-code/)
- An automation file has `apiVersion: v2`, `kind: Automation`, `name`, `triggers[]` (`uses`, `config`) and `steps[]` (`name`, `bash` or `prompt`, `working_directory`, `secrets`). [Webhooks](https://docs.superplane.com/automations/webhooks/); [Steps](https://docs.superplane.com/automations/steps/)
- Stage changes are "planned and applied". They affect only tasks that leave Backlog afterwards. [Stages](https://docs.superplane.com/workspaces/stages/)

### Gaps
- The `schedule` trigger config fields (the cron syntax key) were not read.
- The location of the `run` field and the exact plan/apply command names were not found.
- Secrets and MCP servers do not appear in the manifest examples. They seem to be UI-managed (unverified).
