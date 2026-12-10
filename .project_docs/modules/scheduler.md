# Scheduler

## Odgovornost

Odlučuje kada i za koju liniju se pokreće run, bira task iz liste i oporavlja runove prekinute padom procesa. Ne radi sam run.

## Ključni fajlovi

- `app/packages/harness/src/orchestrator/scheduler.ts`: `Scheduler`, `isActive`, `recoverLostRuns`
- `app/packages/harness/src/scheduler/pickTask.ts`: `pickTask`
- `app/packages/harness/src/scheduler/cronDue.ts`: `cronDue`, `isValidCron` (paket `cron-parser`)
- `app/packages/harness/src/orchestrator/runSchedule.ts`: `runScheduleOnce`, cron run sa ledgerom i draft PR-om

## Tok

- `Scheduler.start()` pokreće `setInterval` na 120 s; prvi tick je posle 120 s, osim kad `PUT /api/projects/:id/enabled` uključi projekat (odmah zove `tick()`).
- `tick()`: ako je zaustavljen ili `isActive` vraća false, ne radi ništa. Inače za svaku liniju koja je `enabled`, čiji je projekat uključen (`projects.enabled`), nije u `inFlight`, nema `running` run u bazi i čiji projekat nema aktivan run, zove `launch`. Cron linije se obilaze pre `pm_list` linija, pa dospela cron linija zauzima projekat za taj tick. U jednom ticku po projektu kreće najviše jedan run.
- Cron linija (`source === 'cron'`) prvo pita `cronDue(cron, now, lastCronFire, 2 * intervalMs)`. Dospeli termin se odmah upisuje u `setLastCronFire`, i kad se run preskoči, pa se propušten termin ne nadoknađuje. Neispravan izraz se loguje (`console.error`) i linija se preskače.
- Cron termini se računaju u lokalnoj vremenskoj zoni servisa.
- `launch` za `pm_list` skuplja ID-jeve taskova svih aktivnih runova kao zauzete i pokreće `runLaneOnce`, a za `cron` `runScheduleOnce(deps, lane, termin)`, bez čekanja; greška se samo loguje.
- `runNow(laneId)` pokreće jedan run linije odmah, bez cron rasporeda i bez `workingHours`: vraća `missing` za nepoznatu liniju, `busy` kad linija ili projekat već radi ili je scheduler zaustavljen, inače `started`. Radi i za `pm_list` linije. Ostala pravila preskakanja (otvoren PR, prljav root) proverava `runScheduleOnce`.
- `stop()` zaustavlja interval i čeka sve `inFlight` obećanja.

## `isActive`

Vraća false ako je sada pre `pausedUntil`, ili je lokalno vreme van `workingHours`. Prozor `start > end` prelazi ponoć; `start == end` znači uvek.

## `pickTask`

1. Uzima liste projekta i nalazi listu linije; ako je nema, nema taska.
2. Sortira taskove po `position`.
3. Preskače blokirane i zauzete.
4. Za svaki kandidat čita task i proverava da su svi `predecessorIds` završeni (`isFinished`). Greška pri čitanju prethodnika znači "nije završen".
5. Vraća prvi koji prođe.

## `cronDue(expr, now, lastFired, windowMs)`

Vraća poslednji termin `<= now` ako je noviji od `lastFired` i nije stariji od `windowMs`, inače `null`. Za neispravan izraz baca grešku. Vreme je lokalno vreme servisa.

## `runScheduleOnce`

1. Preskače tiho (samo `console.log`, bez reda u `runs`, bez bloka) kad projekat ima aktivan run, kad ledger unos sa `prState: 'OPEN'` i dalje ima otvoren PR, ili kad root nije čist. Pre toga osvežava stanje PR-a za svaki `OPEN` unos preko `pullRequestState` i upisuje `MERGED` ili `CLOSED` u ledger; greška `gh` se loguje (`console.error`) svaki put, `prState` ostaje isti i računa se kao otvoren PR, osim kad je unos stariji od 7 dana: tada se stanje smatra nepoznatim i run ne preskače.
2. Pravi granu `cronBranchName(workflow.name, termin)` od bazne grane i zove `runWorkflow` sa `source: 'cron'` (uputstvo linije i poslednjih 10 ledger unosa), `pmTaskId: null` i `taskName` = ime workflowa.
3. Posle `done` pushuje granu i otvara draft PR. Ishod ide u ledger: `pr` (sa URL-om i `prState: 'OPEN'`), `no_work`, `questions`, `not_ready` (NOT READY posle poslednjeg ciklusa) ili `error`; `summary` je prvih 500 znakova izveštaja.
4. Root se vraća na baznu granu kao kod taska (`backToBase`). `limited` postavlja `pausedUntil`. Cron nikad ne zove `pm.moveTask`, `pm.addComment` ni `store.block`.

## `recoverLostRuns`

Pri startu: svaki `running` run postaje `lost` sa greškom "harness restartovan". Run bez `pmTaskId` (cron) se samo tako završava. Inače se task blokira, i ako linija još postoji, task se vraća u listu linije uz komentar. Greška PM-a se loguje, oporavak ide dalje.

## Testovi

`orchestrator/scheduler.test.ts`, `orchestrator/runSchedule.test.ts`, `scheduler/pickTask.test.ts`, `scheduler/cronDue.test.ts`.
