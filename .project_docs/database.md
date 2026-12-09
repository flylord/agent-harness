# Baza

SQLite fajl `data/harness.db`, otvara ga `openStore` u `app/packages/harness/src/db/store.ts` preko `node:sqlite`. Uključen je `journal_mode=WAL`. Šema je u `db/schema.ts` i primenjuje se pri svakom pokretanju sa `CREATE TABLE IF NOT EXISTS`.

**Nema sistema migracija.** Promena postojeće kolone ili tabele ne primenjuje se na postojeću bazu sama od sebe. Jedini izuzetak: `openStore` dodaje `in_progress_list_id`, `in_review_list_id` i `blocked_list_id` u `projects` preko `ALTER TABLE` ako ih stara baza nema, i `enabled`, koji pri dodavanju dobija vrednost starog globalnog `settings.enabled`, kao i `phase` u `runs` (stari runovi dobijaju `implement`). Kolona `worktree_path` sada čuva root projekta.

## Tabele

| Tabela | Ključ | Sadržaj |
| --- | --- | --- |
| `projects` | `pm_project_id` | `name`, `repo_path`, `base_branch`, `check_command` (nullable), `in_progress_list_name`, `in_review_list_name`, `in_progress_list_id` i `in_review_list_id` (nullable, NULL kod redova sačuvanih pre uvođenja), `blocked_list_id` (nullable: lista u koju idu neuspeli taskovi), `enabled` (0 ili 1, prekidač agenta za projekat, podrazumevano 0; menja ga samo `setProjectEnabled`, `upsertProject` ga ne dira) |
| `lanes` | `id` autoincrement | `pm_project_id`, `pm_task_list_id`, `name`, `model`, `effort`, `enabled` (0/1) |
| `runs` | `id` autoincrement | `phase` (`plan`, `implement`, `review`; dodaje se `ALTER TABLE` u `openStore`), `lane_id`, `pm_task_id`, `task_name`, `model`, `effort`, `status`, `started_at`, `finished_at`, `error`, `branch`, `worktree_path`, `cost_usd`, `cancel_requested` |
| `run_events` | (`run_id`, `seq`) | `ts`, `kind`, `text`, `raw` (JSON) |
| `blocks` | `pm_task_id` | `run_id`, `reason`, `created_at` |
| `settings` | `key` | `value` (JSON) |

Indeks: `runs_lane_status` na (`lane_id`, `status`). Nema stranih ključeva.

## Pravila

- `runs.model` i `runs.effort` su kopija sa linije u trenutku starta.
- `cancel_requested`: 0 nema, 1 ručno (`manual`), 2 gašenje (`shutdown`).
- `appendEvent` računa sledeći `seq` u `BEGIN IMMEDIATE` transakciji.
- `blocks` ima jedan red po tasku; novi blok prepisuje stari (`ON CONFLICT DO UPDATE`).
- `catalog_jobs`: `pm_project_id` (PK), `status` (`running`, `succeeded`, `failed`), `started_at`, `finished_at`, `error`. Jedan red po projektu, poslednji posao. Pri startu servisa `running` postaje `failed` sa "service restarted".
- `settings` ključevi: `workingHours` (`{start,end}` ili null), `pausedUntil` (unix sekunde ili null).
- Brisanje linije ne briše njene runove.
- Ništa se automatski ne briše: runovi i događaji rastu neograničeno.
