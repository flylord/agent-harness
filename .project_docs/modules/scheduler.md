# Scheduler

## Odgovornost

Odlučuje kada i za koju liniju se pokreće run, bira task iz liste i oporavlja runove prekinute padom procesa. Ne radi sam run.

## Ključni fajlovi

- `app/packages/harness/src/orchestrator/scheduler.ts`: `Scheduler`, `isActive`, `recoverLostRuns`
- `app/packages/harness/src/scheduler/pickTask.ts`: `pickTask`

## Tok

- `Scheduler.start()` pokreće `setInterval` na 120 s; prvi tick je posle 120 s, osim kad `PUT /api/projects/:id/enabled` uključi projekat (odmah zove `tick()`).
- `tick()`: ako je zaustavljen ili `isActive` vraća false, ne radi ništa. Inače za svaku liniju koja je `enabled`, čiji je projekat uključen (`projects.enabled`), nije u `inFlight` i nema `running` run u bazi, zove `launch`.
- `launch` skuplja ID-jeve taskova svih aktivnih runova kao zauzete i pokreće `runLaneOnce` bez čekanja; greška se samo loguje.
- `stop()` zaustavlja interval i čeka sve `inFlight` obećanja.

## `isActive`

Vraća false ako je sada pre `pausedUntil`, ili je lokalno vreme van `workingHours`. Prozor `start > end` prelazi ponoć; `start == end` znači uvek.

## `pickTask`

1. Uzima liste projekta i nalazi listu linije; ako je nema, nema taska.
2. Sortira taskove po `position`.
3. Preskače blokirane i zauzete.
4. Za svaki kandidat čita task i proverava da su svi `predecessorIds` završeni (`isFinished`). Greška pri čitanju prethodnika znači "nije završen".
5. Vraća prvi koji prođe.

## `recoverLostRuns`

Pri startu: svaki `running` run postaje `lost` sa greškom "harness restartovan", task se blokira, i ako linija još postoji, task se vraća u listu linije uz komentar. Greška PM-a se loguje, oporavak ide dalje.

## Testovi

`orchestrator/scheduler.test.ts`, `scheduler/pickTask.test.ts`.
