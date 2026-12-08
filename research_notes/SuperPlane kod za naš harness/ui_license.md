# SuperPlane web UI and license: reusability for a local agent run monitor

Source: shallow clone of github.com/superplanehq/superplane, HEAD 24b86722d1d01376ba84eae99fb38fcce0f74c2e (committed 2026-12-08), at /tmp/claude-1000/s/391342378386/scratchpad/superplane-repo-ui. No repo code was run. Paths below are relative to the repo root. "Verified" means read in that file; "unverified" means inferred.

## Frontend stack, run/log viewer, streaming, agent event rendering

### Takeaway
React 19 + Vite 8 + TypeScript + Tailwind 4 with shadcn style Radix components. The live runner log is NOT SSE: it is `fetch()` of an NDJSON stream (`Accept: application/x-ndjson`) read with `res.body.getReader()`, resumed with an `?after=<cursor>` query, plus a signed URL archive fetch for finished runs. WebSockets (react-use-websocket) are used for other live updates. Agent output is normalised into typed activity records (tool_start, tool_end, content_start, ...) and rendered as step lists with tool rows.

### Cited Findings
- Stack: react ^19.2.7, vite ^8.2.4, typescript ~6.0.3, tailwindcss ^4.1.6, @radix-ui/*, @base-ui/react, @tanstack/react-query, zustand, react-router ^8.5.1, lucide-react, @tabler/icons-react, sonner, @xyflow/react, monaco-editor, react-diff-view, @pierre/diffs, react-markdown, Storybook 10, bun test + vitest: verified, `web_src/package.json`.
- Build: `tsc -b && vite build`, output cleaned from `pkg/web/assets/dist` (embedded in the Go server, inferred from path): verified script, embedding unverified; `web_src/package.json`.
- API client is generated from OpenAPI (`openapi-ts`, imports from `@/api-client`): verified, `web_src/package.json`, `web_src/src/ui/Runs/runPresentation.ts`.
- Live log transport: `LiveLogStream.pump()` does `fetch(streamUrl[?after=cursor], {Accept: "application/x-ndjson"})`, reads chunks via `getReader()`, reconnects with the last cursor; a separate fetch of a signed URL replays the archived NDJSON: verified, `web_src/src/ui/CanvasPage/RunnerLiveLogDialog/liveLogStream.ts` (lines ~82 to 470), `useLiveLogStream.ts` (532 lines).
- No `EventSource` / `text/event-stream` usage found in `web_src/src` (only a UI component dir named `ui/eventSource`, which is a canvas widget, not SSE): verified by search; the meaning of `ui/eventSource` is unverified.
- WebSockets: `react-use-websocket` wrapped in `src/lib/reactUseWebsocket.ts`, used by `hooks/useFactoryWebsocket.ts`, `useUserNotificationsWebsocket.ts`, `useWebhookSetupWebsocket.ts`; raw `new WebSocket` in `pages/factories/pages/PublicFactoryBoardPage.tsx`: verified.
- Server side log storage: `pkg/runners/logs` (filesystem store, retention), `pkg/runners/logspool`: verified to exist; protocol details unverified.
- Agent event model: `src/lib/agentActivity.ts` parses records of type `activity_start`, `activity_end`, `content_start`, `content_end`, `tool_start`, `tool_input_delta`, `tool_end`, `line`, `activity_notice`: verified. `src/lib/agentRunTelemetry.ts` defines per turn usage (input/output/cache tokens, cost) and tool rows `{kind, text, status passed|failed|running, duration_ms}`: verified. The raw Claude/Codex stream JSON is translated to this model on the Go runner side, not in the UI (inferred: no "claude"/"codex" strings in agentActivity.ts; unverified where the translation lives, likely `pkg/runners/agent`).
- Renderers: `ui/CanvasPage/RunnerLiveLogDialog/LiveLogStreamView.tsx`, `LiveLogAgentActivity.tsx`, `liveLogSections.ts` (sections/fences); `pages/factories/pages/work-order-split-run/redesign/AgentStepList.tsx` (447 lines), `LiveAgentSteps.tsx` (525), `CompactAgentLog.tsx` (61): verified. Diffs use `react-diff-view` / `@pierre/diffs` (dependency verified, call sites unverified).
- Run lists/history: `ui/Runs/*` (RunInspectorPanel, RunStatusBadge, step timeline), `ui/AutomationRunHistory/RunHistoryTable.tsx` (282 lines, search/filter/table): verified.
- Images: `/screenshot.png` at repo root (not inspected).

## Reusable standalone vs coupled

### Takeaway
Only small leaf pieces are cheap to lift: shadcn primitives, RunStatusBadge, RunHistoryTable, the NDJSON cursor stream reader pattern, and the agentActivity record model/reducer. The log dialog and run inspector are tied to generated API types, org/canvas hooks, Sentry, and their execution model. For a ~5 screen localhost monitor, writing it fresh (React or plain) and borrowing patterns is cheaper than extraction.

### Cited Findings
- `components/ui/*` (badge, button, dialog, tabs, select, tooltip, ...): standard shadcn/ui shape, self contained apart from `@/lib/utils cn()`: verified listing; shadcn origin inferred (shadcn itself is MIT).
- `ui/Runs/RunStatusBadge.tsx` (14 lines) depends only on `runPresentation.ts` and class name helpers; but `runPresentation.ts` imports `@/api-client` types: verified.
- `ui/AutomationRunHistory/RunHistoryTable.tsx` imports only React, lucide, shadcn button/input/select, skeleton and two local Run* helpers: verified. Good candidate.
- `CompactAgentLog.tsx` imports only a presentation helper and view model types: verified. `AgentStepList.tsx` pulls in ~10 local modules (view model, markers, follow scroll hook, SegmentedNav): verified; moderate coupling.
- `useLiveLogStream.ts` imports `useCanvasId`, `useOrganizationId`, Sentry, `pages/app/mappers` types: verified; tightly coupled. `liveLogStream.ts` (the fetch/NDJSON/cursor loop) is the reusable core but takes organization/canvas/execution ids and a session `stream_url` from their API: verified.
- `RunInspectorRunnerLogs.tsx` imports `CanvasesCanvasNodeExecution` from `@/api-client` and `pages/app/utils`: verified; coupled.
- For the user's design (Node + SQLite + SSE), the transferable idea is "resumable stream with a cursor": SSE's `Last-Event-ID` gives the same behaviour natively (unverified against their code, standard SSE semantics).

## License

### Takeaway
Dual licensed: Apache 2.0 for everything except `ee/`, which is under a proprietary SuperPlane Enterprise Edition License forbidding copying/distribution except for dev and testing. All of `web_src/` is outside `ee/` and its package.json says Apache-2.0, so copying UI code is permitted with Apache 2.0 obligations. GitHub's NOASSERTION is explained by the extra EE header prepended to LICENSE. Contributors use DCO sign-off, not a CLA.

### Cited Findings
- `LICENSE` line 1: "Files in the '/ee' directory are subject to the SuperPlane Enterprise Edition License located in the 'ee/LICENSE' file." followed by the Apache License 2.0 text: verified, `LICENSE`. This prefix is the likely reason GitHub's detector returns NOASSERTION (inference).
- `NOTICE`: "SuperPlane / Copyright 2026 SuperPlane, Inc. / This product is licensed under the Apache License, Version 2.0 ... Files in the 'ee' directory are not licensed under the Apache License, Version 2.0. They are subject to the SuperPlane Enterprise Edition License": verified, `NOTICE`.
- `ee/LICENSE`: use requires agreeing to SuperPlane Terms and "a valid SuperPlane Enterprise Edition license for self-hosted deployments"; "you may copy and modify the Software for development and testing purposes"; "it is forbidden to copy, merge, publish, distribute, sublicense, and/or sell the Software": verified, `ee/LICENSE`.
- `ee/` contains `billing`, `githubenterprise`, `rbac`, `sso` (2.4 MB): verified. Nothing UI related under ee/ (verified listing; web_src has no ee subtree found).
- `pkg/enterprise` and `pkg/licensing` sit outside `ee/`, so they are Apache 2.0 by the LICENSE wording, though they are hooks for the EE features: verified location; legal reading is mine, not a lawyer's.
- `web_src/package.json`: `"license": "Apache-2.0"`: verified. `README.md`: "SuperPlane is available under the Apache License 2.0" with no mention of ee: verified.
- Contribution terms: DCO, "Every commit must be signed off (`git commit -s`)": verified, `docs/contributing/integration-prs.md` line 152. No CLA file found in `.github/` (only `workflows`): verified.
- Apache 2.0 obligations if copying files (section 4 of the license, verified in `LICENSE` text): ship a copy of the Apache 2.0 license; keep existing copyright/attribution notices in copied files; mark modified files with a prominent change notice; since a `NOTICE` file exists, include its attribution content (the "Copyright 2026 SuperPlane, Inc." text) in a NOTICE or docs of anything you distribute. For a purely local tool never distributed, these obligations are only triggered on redistribution (standard Apache 2.0 reading). No trademark rights to "SuperPlane" (section 6).
- Third party deps keep their own licenses (e.g. shadcn, Radix, Tailwind are MIT): unverified per package, standard knowledge.

## Other separately usable pieces and repo layout

### Takeaway
Go monorepo (~4,160 .go files) with a TS frontend (~4,675 .ts/.tsx files). Separate binaries: server, CLI, runner, fleet manager. MCP server is a package inside the server, not a standalone binary. None of these fit a Node/SQLite local monitor directly; they are a full multi tenant platform (Postgres implied by ~761 .sql files, unverified engine).

### Cited Findings
- Top level dirs: api, cmd, config, db, deploy, docs, ee, forge, pkg, protos, rbac, release, scripts, templates, test, web_src; sizes: web_src 41M, pkg 41M, docs 19M, ee 2.4M, db 1.9M, release 864K, test 612K, protos 524K: verified (`du`, includes node_modules if any; clone had none installed).
- File counts: .go 4163, .ts 2642, .tsx 2033, .proto 40, .sql 761: verified (`find`).
- `cmd/`: `cli`, `fleetmanager`, `runner`, `server`: verified.
- CLI: `pkg/cli` (client, commands, display), npm package dir `release/superplane-cli-npm`: verified existence; talks to the SuperPlane API (inferred from `client.go`).
- MCP: `pkg/mcpserver` (OAuth, consent, tokens, protocol, task_report) and `pkg/mcp` (tools, factory tokens): verified; it is a remote MCP endpoint bound to SuperPlane auth (inferred from OAuth files).
- Runner: `cmd/runner`, `pkg/runners/{agent,logs,logspool,protocol,registration,control}`, image `ghcr.io/superplanehq/runner:v0.2.1` cited in docs: verified, `pkg/fleets/README.md`. `CONTRIBUTING.md` line ~105: worker image includes Claude Code, Codex, OpenCode, git, gh: verified.
- Fleet manager: reconciles runner demand onto AWS, Azure, GCP or Docker; config scoped to installation or one organization; needs `superplaneUrl`: verified, `pkg/fleets/README.md`, `cmd/fleetmanager`.
- Release artefacts: helm chart, single host tarball, demo image, fleet manager chart: verified, `release/`.
