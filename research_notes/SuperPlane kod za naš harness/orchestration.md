# SuperPlane orchestration and task engine (for a local Node/TS + SQLite harness)

Researched 2026-12-08. Repo cloned shallow at commit 24b86722 (2026-12-08). Code was read, never run. "Verified" means the claim was read in the named file or page. Base URL for files: https://github.com/superplanehq/superplane/blob/main/ (abbreviated below as `repo:`).

Vocabulary map: SuperPlane calls a task a "work order" in code (`factory_work_orders`), a workspace a "factory", a board column a "stage", a workflow a "line", and an agent execution a "runner task". The product is Go + PostgreSQL + RabbitMQ, so code is not directly portable to Node/SQLite; the patterns are.

## Data model: tasks, runs, stages, checks, artifacts (DB, schema, migrations)

### Takeaway
PostgreSQL, 736 SQL migration files plus a dumped `db/structure.sql`. A task is a thin row (state draft/open/closed + result + origin_url); stage position, runs, checks and artifacts live in side tables. Agent executions are a separate generic `runner_tasks` table with an explicit 8 state machine.

### Cited Findings
- DB is PostgreSQL (schema `public`, `uuid_generate_v4()`, `pg_advisory_xact_lock`, GORM). Verified: `repo:db/structure.sql`, `repo:pkg/models/factory_work_order_origin_lookup.go`.
- `db/migrations` holds 736 files named `YYYYMMDDHHMMSS_name.up.sql` / `.down.sql`; latest `20261207191316_personal-cursor-connections`. Verified: directory listing of `repo:db/migrations`.
- `factory_work_orders`: id, factory_id, title, description, `state varchar(32) default 'draft'`, `result varchar(32)`, `number bigint` (unique per factory, CHECK > 0), `origin_url`, `origin_label`, repository, default_branch, `status_note jsonb`, `pending_handoff jsonb`, `auto_start_line_id`, mcp_client_id. Verified: `repo:db/structure.sql`.
- Task states in code: `draft`, `open`, `closed`. Verified: `repo:pkg/models/factory_work_order.go` lines 19 to 21. Closing takes a result `completed|rejected|failed` (task CLI usage `superplane task close [--result completed|rejected|failed]`). Verified: `repo:pkg/components/runner/task_cli.js` line 68.
- `factory_work_order_line_dispatches` records one pass of a task through a line: `steps jsonb`, `stages jsonb`, `current_stage_key`, `state` (default `active`), `result`, `finished_at`, `model`, `thinking_level`. The stage list is snapshotted per dispatch. Verified: `repo:db/structure.sql`.
- `factory_work_order_queue_items`: (work_order_id, line_id, line_dispatch_id, step_index, step_name, stage_key) with UNIQUE (line_dispatch_id, step_index), which makes enqueueing a step idempotent. Verified: `repo:db/structure.sql` line 3348.
- `factory_work_order_checks`: key, name, `score`, `max_score`, `format` (default fraction), `level` (default neutral), `previous_score`, `recent_scores jsonb`, summary, analysis, run_id, source, repository; UNIQUE (work_order_id, repository, key) so a re-run upserts instead of piling rows. Verified: `repo:db/structure.sql` line 4815.
- `factory_work_order_artifacts`: type, `data jsonb`, optional `key`; UNIQUE (factory_id, key) WHERE key IS NOT NULL. Verified: `repo:db/structure.sql` line 4773. Docs: "An artifact with a key replaces the previous value saved under that key." Verified: https://docs.superplane.com/concepts/tasks/
- `runner_tasks` (agent/job execution): state CHECK in (`pending, queued, reserved, running, succeeded, failed, canceled, lost`), `cancel_requested_at`, `queued_at`, `ready_at`, `reserved_at`, `started_at`, `finished_at`, `exit_code`, `error_message`, `completion_hash`, encrypted payload required while non terminal. Verified: `repo:db/structure.sql`, `repo:pkg/models/runner_task.go` lines 18 to 25.
- Partial unique index: one active task per runner: `UNIQUE (runner_id) WHERE runner_id IS NOT NULL AND state IN ('reserved','running')`. Verified: `repo:db/structure.sql` line 5690.
- Model files worth reading: `factory_work_order.go` (1096 lines), `factory_work_order_line_dispatch.go` (1378), `factory_work_order_queue_item.go` (409), `factory_work_order_check.go` (608), `factory_stage_run.go` (393), `factory_work_order_move.go` (296), `runner_task_scheduler.go` (243). Verified: `wc -l` in `repo:pkg/models/`.

### Inferences
- For SQLite: copy the split "task row (state + result + external_ref) / dispatch row (snapshot of stages, current_stage) / run row (8 state enum with timestamps and cancel_requested_at)". CHECK constraints and partial unique indexes both exist in SQLite, so the `runner_tasks_state_check` and the "one active run per slot" index translate directly.
- `cancel_requested_at` as a column (not a state) is a clean way to request cancellation of a running agent without racing the worker that owns the state.

### Gaps
- Exact columns of `factory_stage_runs` and `factory_work_order_executions` not extracted (only the unique `run_id` on executions was seen).

## Scheduler and queue: dispatch, concurrency, locking, retries, timeouts, cancellation, idempotency

### Takeaway
Concurrency is a per organization slot count computed by counting `queued+reserved+running` rows inside a transaction that first locks the organization row; strict FIFO by `queued_at, id`. Dedup of incoming external items uses a transaction scoped advisory lock on hash(factory, origin_url) followed by a lookup.

### Cited Findings
- `ScheduleOrganizationRunnerTasks`: locks org row (`SELECT ... FOR NO KEY UPDATE SKIP LOCKED`), computes available slots, then selects pending tasks `ORDER BY queued_at ASC, id ASC LIMIT available` and flips them to `queued` with `ready_at=now`. Verified: `repo:pkg/models/runner_task_scheduler.go` lines 31 to 80.
- It deliberately does NOT skip locked pending tasks: comment "Do not skip a locked task: newer tasks must not overtake the oldest pending task in the same organization." Verified: same file.
- Slot math: `available = limit - count(state IN queued,reserved,running)`; `nil` limit means unlimited; limit comes from `billing.ResolveParallelTaskLimit`. Verified: `availableOrganizationRunnerSlots` in same file lines 222 to 243.
- Requeue: `RequeueUnavailableFleetRunnerTasks` moves `queued` tasks back to `pending` and clears `ready_at` when their fleet becomes unavailable; reserved/running keep slots. Verified: same file lines 85 to 125.
- Admission failure: `FailRunnerTasksWithoutComputeCredit` fails pending/queued tasks when the org has no credit, before they are exposed as demand. Verified: same file lines 127 to 190.
- Origin dedup: `LockWorkOrderOriginURL` does `SELECT pg_advisory_xact_lock(hash)` with key = first 8 bytes of sha256("work-order-origin-url:" + factoryID + originURL); then `FindWorkOrderByOriginURL` returns the oldest task with that exact URL "in every state"; if found, intake records the existing task id in execution metadata and skips creation. Verified: `repo:pkg/models/factory_work_order_origin_lookup.go` lines 26 to 50, `repo:pkg/workers/contexts/factory_context.go` (`skipDuplicateOriginWorkOrder`, about line 367).
- GitHub issues use a stricter rule: skip only if a task that is "not closed" exists for the same issue ref (log: "a task that is not closed already exists"). Verified: `repo:pkg/workers/contexts/factory_context.go` lines 343 to 364.
- Origin URL extraction from arbitrary payloads: first HTTP URL among keys `html_url, permalink, web_url, url`. Verified: `repo:pkg/models/factory_work_order_origin.go` line 9.
- Moves lock rows with `FOR UPDATE NOWAIT`, so a concurrent move fails fast instead of waiting. Verified: `repo:pkg/models/factory_work_order_move.go` lines 56, 66, 189, 216.
- Timeouts: line step config `executionTimeoutSeconds: 3600` in the default implement template; the production factory sets `timeout: 2h` on the implement agent. Verified: `repo:pkg/grpc/actions/factories/templates/github/line-implementation-multi-repo.canvas.yaml` line 55, `repo:.superplane/super.yml`.
- Cancellation and cleanup run as separate workers: `execution_terminator.go` (consumer of "cancelling" messages, `LockAndCancelExecution`), `run_finalizer.go` (`sweepStartedRuns`, `sweepCancellingRuns`). Verified: function list in `repo:pkg/workers/`.
- Docs: "Deleting a stage deletes the automations in it and cancels their unfinished automation runs." Verified: https://docs.superplane.com/workspaces/stages/

### Inferences
- For a single process Node harness with SQLite, the advisory lock is unnecessary: a `UNIQUE(external_source, external_id)` index plus `INSERT ... ON CONFLICT DO NOTHING` gives the same dedup. Keep SuperPlane's two policies as an option: "never re-import a URL in any state" vs "re-import only if no open task" (useful for reopened tasks).
- The slot formula maps 1:1 to "max 2 agents": `SELECT count(*) FROM runs WHERE state IN ('queued','reserved','running')`, admit `2 - n` oldest pending, inside one `BEGIN IMMEDIATE` transaction.
- Subscription limit pause: SuperPlane's analogue is "requeue to pending and clear ready_at" (fleet unavailable) or "fail at admission" (no credit). A `paused_until` gate on the scheduler plus requeue of the hit run is the closest pattern.
- `lost` as a distinct terminal state (worker vanished) is worth copying for crashed agent processes found at startup.

### Gaps
- No explicit retry count/backoff for runner tasks was found in the files read; retries appear to be "re-run the automation after failed check" at the workflow level (docs, tasks page). Not verified in code.
- How `lost` is detected (heartbeat interval) was not located.

## Task state machine, triggers, and Verify/check gating

### Takeaway
Progress is by stage, not by task state. Each stage has automations triggered by `task_enters_stage` etc.; `auto_advance` decides whether passing automations move the task on. Verify is `auto_advance: false`, so a check automation (or a human) must move it explicitly.

### Cited Findings
- Default board: Backlog, Implement, Verify, Done. "When a task enters a stage, that stage's automations start." auto_advance on: "the task moves to the next stage after the stage's automations pass"; into Done means closed as completed. Off: stays until a person or automation moves it. Verified: https://docs.superplane.com/workspaces/stages/
- "To hold a task until a check passes, turn auto-advance off for that stage and move the task from the automation that runs the check." (paraphrase of docs). Verified: same page.
- Stage order is snapshotted: "Stage changes apply to tasks that leave Backlog afterwards." Verified: same page; matches `stages jsonb` on line dispatches in `repo:db/structure.sql`.
- Code: `FactoryLineStage.AutoAdvance *bool`, checked in `factory_work_order_move.go` line 278 and `factory_work_order_line_dispatch.go` line 1348. Verified.
- Trigger types: `task_enters_stage`, `task_leaves_stage`, `pull_request_updated` (Verify only), manual, `schedule` (cron), `webhook`. "Each trigger starts its own automation run." Verified: https://docs.superplane.com/automations/triggers/
- Production config: Implement `auto_advance: true` with timeout 2h; Verify `auto_advance: false` with automations address-pr-feedback, fix-pull-request-checks, merge-confidence (checks risk, performance, security, correctness, reversibility), review-request with `review_threshold: critical`. Verified: `repo:.superplane/super.yml`.
- Implement step is followed by a bash gate that fails the run if the agent opened no PR (`superplane task pr list | jq '.pull_requests | length'`). Verified: line-implementation template, "Check pull requests" step.
- Docs: "Failed checks go back to the agent for a fix and another automation run." Verified: https://docs.superplane.com/

### Inferences
- For the harness: stages "To do / In progress / Review / Blocked" with a post run gate step (deterministic check of output, like the "no PR, fail" bash step) before moving to Review is a cheap, high value copy.

### Gaps
- Exact run state enum for stage runs (`factory_stage_runs`) not extracted.

## Intake integrations (Jira, Linear, GitHub issues) and external tracker abstraction

### Takeaway
Intake is webhook driven, not polling. A generic `FactoryIntake` row binds a source enum to a canvas that scores items and creates backlog tasks; the only shared mapping is `origin_url` + label.

### Cited Findings
- Sources: `github-issues, sentry-exceptions, pagerduty-incidents, jira-issues, dependabot-alerts, datadog, linear-issues, webhook`; intake has `InitialImportStatus` (pending/completed/failed/skipped) for a one time backfill and `PausedAt`. Comment: "declares that a factory canvas listens to an external source, scores what it receives, and creates backlog work orders. The row owns identity; the canvas graph owns behavior." Verified: `repo:pkg/models/factory_intake.go`.
- Jira and Linear packages contain `webhook_handler.go`, `on_issue.go`, `issue_work_order.go`; Jira refreshes its webhook every 20 days (`webhookRefreshInterval = 20 * 24 * time.Hour`, retry 24h). Verified: `repo:pkg/integrations/jira/`, `repo:pkg/integrations/linear/`.
- GitHub intake in production filters by label `superplane`. Verified: `repo:.superplane/super.yml`.
- Scheduled intake template uses a `schedule` component (daily at 09:00) to have an agent propose a backlog task. Verified: `repo:pkg/grpc/actions/factories/templates/github/scheduled-intake.canvas.yaml`.
- Docs: SuperPlane scores tasks for how likely an agent is to finish; ambiguous ones stay with the team. Verified: https://docs.superplane.com/

### Inferences
- The "generic tracker" abstraction is minimal: (source enum, external URL as identity, paused flag, initial backfill status). A polling MCP harness can use the same shape: `intake(source, paused_at, last_polled_at)` and `tasks(origin_url UNIQUE)`. Label filter equals the user's `agent` tag filter.

### Gaps
- No polling based intake found for Jira/Linear; scoring prompt for readiness not read.

## Prompt templates and agent tool set

### Takeaway
Prompts are YAML templated with `{{ task().title }}`, `{{ task().description }}`, `{{ task().spec }}`; agents get a `superplane task ...` CLI (and MCP tools) to move tasks, report checks, add artifacts and open PRs.

### Cited Findings
- Implement prompt (excerpt): "You are implementing a SuperPlane task ... Task title: {{ task().title }} ... Task description: {{ task().description }}{{ task().spec != "" ? "\n\nSpec:\n" + task().spec : "" }}", then numbered rules: read AGENTS.md/CLAUDE.md/SKILL.md, create a branch, open PR only via tool. Verified: line-implementation template lines 62 to 121.
- Two clauses directly reusable for an unattended harness: rule 7 "Do not invent a token budget, a time budget, a step limit, or a remaining context size ... Do not stop early" and rule 8 "No person reads your replies during the run, and no person can answer a question. Do not ask for approval or stop to wait for input. When the task is not clear, choose the most reasonable interpretation, complete the work, and state your assumptions in the pull request description." Verified: same file.
- Per automation `additional_instructions` appended to built-in prompts (e.g. "Aim to finish your work under 15 minutes"). Verified: `repo:.superplane/super.yml`, `repo:pkg/components/runner/additional_instructions.go` exists.
- Claude Code agent wrapper builds a deterministic procedure prompt (clone, branch, task, commit, push, open PR, final machine readable marker, optional JSON schema). Verified: `repo:pkg/integrations/claude/runcodeagent/prompt.go`.
- Task CLI commands (embedded `task_cli.js`): `members`, `owner suggest|assign`, `list`, `get (--task|--pull-request|--number|--commit|--origin)`, `create --title [--origin URL]`, `import-pull-request`, `close [--result completed|rejected|failed]`, `plan`, `evidence unavailable`, `artifact list|get|add-link|add-markdown|add-file|remove`, `check report --check ID --score N --summary TEXT`, `check list`, `check remove`, `pr open|list`, `move (--stage|--next|--previous)`, `attach`. Verified: `repo:pkg/components/runner/task_cli.js` lines 15 to 198.
- MCP server tools: `list_workspaces, list_tasks, get_task_report, run_merge_confidence, get_task, list_task_artifacts, get_task_agent, send_task_message, create_task, hand_off_task, assign_task, list_members`; scopes `work_orders:read|create|update`. `create_task` schema has only title/description (no origin param). Verified: `repo:pkg/mcpserver/tools.go`, `repo:pkg/mcpserver/origin.go`.

### Inferences
- Origin dedup is in the intake path and in CLI `task create --origin`, not in the MCP `create_task` tool as the brief assumed.
- For the harness, giving the agent a small CLI (`task move`, `task check report`, `task artifact add-markdown`, `task close --result`) instead of letting it call the PM directly keeps state transitions in the harness's control.

### Gaps
- System prompts of `@superplane/task-analysis`, `pr-checks`, `pr-discussion` built-ins not extracted (likely in `repo:pkg/grpc/actions/factories/factory_configuration_builtins.go`).
- License note: repo is Apache 2.0 per README; an `ee/` directory exists whose license was not checked before copying any code.
