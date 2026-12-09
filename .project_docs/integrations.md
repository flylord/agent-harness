# Integracije

## Project manager (MCP)

- Transport: MCP Streamable HTTP na `pmUrl`, zaglavlje `Authorization: Bearer <pmToken>`.
- Kod: `app/packages/harness/src/pm/mcpClient.ts`, detalji u [modules/pm-client.md](modules/pm-client.md).
- Alati koje zove harness: `list_projects`, `list_task_lists`, `get_task`, `list_comments`, `move_task`, `add_comment`.
- Alati dozvoljeni Claude agentu (samo čitanje, preko `--allowedTools`): `get_task`, `list_comments`, `read_project_document`, `list_project_documents`, `search_project_knowledge`.

## Claude Code CLI

- Pokreće se kao `claudeBin` sa `-p --output-format stream-json --verbose` u root-u projekta, jednom po fazi. Detalji u [modules/claude-runner.md](modules/claude-runner.md).
- Za svaki run piše `data/mcp/run-<id>/mcp-config.json` (mod 0600) sa `pm` serverom i tokenom; prosleđuje se sa `--strict-mcp-config`.
- Iz okruženja deteta uklanjaju se `ANTHROPIC_API_KEY` i `ANTHROPIC_AUTH_TOKEN`, pa CLI koristi prijavu naloga, ne API ključ.
- Limit: `rate_limit_event` sa statusom `rejected` daje ishod `limited` i `resetsAt`.

## git

- Sve komande idu kroz `git -c core.fsmonitor= -c core.hooksPath=/dev/null` i okruženje bez `GIT_*` promenljivih.
- Detalji u [modules/git-workspace.md](modules/git-workspace.md).
