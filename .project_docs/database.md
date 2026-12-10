# Baza

SQLite fajl `data/harness.db`, otvara ga `openStore` u `app/packages/harness/src/db/store.ts` preko `node:sqlite`. Uključen je `journal_mode=WAL`. Šema je u `db/schema.ts` i primenjuje se pri svakom pokretanju sa `CREATE TABLE IF NOT EXISTS`.

**Nema opšteg sistema migracija.** Promena postojeće kolone ili tabele ne primenjuje se na postojeću bazu sama od sebe. Jedini izuzetak: `openStore` dodaje `in_progress_list_id`, `in_review_list_id` i `blocked_list_id` u `projects` preko `ALTER TABLE` ako ih stara baza nema, i `enabled`, koji pri dodavanju dobija vrednost starog globalnog `settings.enabled`, kao i `phase` u `runs` (stari runovi dobijaju `implement`). Kolona `worktree_path` sada čuva root projekta.

Jedina verzionisana migracija je `migrateV2` (`db/migrateV2.ts`, `PRAGMA user_version = 2`), jedna transakcija pri prvom pokretanju: pravi `agents`, `workflows`, `workflow_steps` i `ledger`, ubacuje tri podrazumevana agenta (Planer, Developer, Attack reviewer, model i effort najčešćeg para sa starih linija), pravi workflow "Podrazumevani" po projektu (Planer, pa petlja Developer i Attack reviewer kao kapija) i prepisuje `lanes` i `runs` u nov oblik uz zadržane ID-jeve. Ponovljeno pokretanje ne radi ništa.

## Tabele

| Tabela | Ključ | Sadržaj |
| --- | --- | --- |
| `projects` | `pm_project_id` | `name`, `repo_path`, `base_branch`, `check_command` (nullable), `in_progress_list_name`, `in_review_list_name`, `in_progress_list_id` i `in_review_list_id` (nullable, NULL kod redova sačuvanih pre uvođenja), `blocked_list_id` (nullable: lista u koju idu neuspeli taskovi), `enabled` (0 ili 1, prekidač agenta za projekat, podrazumevano 0; menja ga samo `setProjectEnabled`, `upsertProject` ga ne dira) |
| `agents` | `id` autoincrement | `name`, `instructions`, `model`, `effort`, `skill` (nullable), `mode` (`read` ili `write`); globalni, bez projekta |
| `workflows` | `id` autoincrement | `pm_project_id`, `name`, `max_loops` (podrazumevano 3) |
| `workflow_steps` | `id` autoincrement | `workflow_id`, `position`, `agent_id`, `in_loop`, `is_gate`, `post_comment`, `save_report` (0/1); indeks (`workflow_id`, `position`) |
| `lanes` | `id` autoincrement | okidač projekta: `pm_project_id`, `name`, `enabled` (0/1), `workflow_id`, `source` (`pm_list` ili `cron`), `pm_task_list_id` (nullable, za `pm_list`), `cron` i `cron_instructions` (nullable, za `cron`) |
| `ledger` | `id` autoincrement | dnevnik cron linije: `lane_id`, `run_id`, `created_at`, `outcome` (`pr`, `no_work`, `questions`, `not_ready`, `error`), `summary`, `pr_url`, `pr_state` (`OPEN`, `MERGED`, `CLOSED`, nullable); indeks (`lane_id`, `id`) |
| `runs` | `id` autoincrement | `phase` (`read` ili `write`, režim agenta koraka; stari redovi `plan`, `implement`, `review`), `lane_id`, `step_id` i `step_name` (nullable, korak workflowa i ime agenta), `pm_task_id` (nullable, NULL za cron run), `task_name`, `model`, `effort`, `status`, `started_at`, `finished_at`, `error`, `branch`, `worktree_path`, `cost_usd`, `cancel_requested` |
| `run_events` | (`run_id`, `seq`) | `ts`, `kind`, `text`, `raw` (JSON) |
| `blocks` | `pm_task_id` | `run_id`, `reason`, `created_at` |
| `settings` | `key` | `value` (JSON) |

Indeks: `runs_lane_status` na (`lane_id`, `status`). Nema stranih ključeva.

## Pravila

- `runs.model` i `runs.effort` su kopija sa agenta koraka u trenutku starta.
- `cancel_requested`: 0 nema, 1 ručno (`manual`), 2 gašenje (`shutdown`).
- `appendEvent` računa sledeći `seq` u `BEGIN IMMEDIATE` transakciji.
- `blocks` ima jedan red po tasku; novi blok prepisuje stari (`ON CONFLICT DO UPDATE`).
- `catalog_jobs`: `pm_project_id` (PK), `status` (`running`, `succeeded`, `failed`), `started_at`, `finished_at`, `error`. Jedan red po projektu, poslednji posao. Pri startu servisa `running` postaje `failed` sa "service restarted".
- `settings` ključevi: `workingHours` (`{start,end}` ili null), `pausedUntil` (unix sekunde ili null).
- Brisanje linije ne briše njene runove.
- Ništa se automatski ne briše: runovi i događaji rastu neograničeno.
