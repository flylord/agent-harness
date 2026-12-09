# Faza planiranja i rad u root-u projekta

## Problem

Task 569 ("CLI app koji load na lokalnom kompu", bez opisa) je završen umesto blokiran. Agent je sam izabrao jezik, OS i direktorijum, jer `SYSTEM_APPEND` kaže "Pick the most reasonable reading of the task and keep going". Rezultat je ostao u worktree-u `.agent-worktrees/task-569` na grani `agent/task-569`, a Human ga je tražio u root-u projekta.

## Odluke

- Agent radi u `repo_path` projekta, na grani koja je tamo checkout-ovana. Worktree i grane `agent/task-<id>` se ukidaju.
- Putanje iz teksta taska računaju se od root-a projekta. Bez navedene putanje agent radi u root-u.
- Svaki task prolazi kroz fazu planiranja pre implementacije.
- Plan bez otvorenih pitanja ide u implementaciju bez čekanja odobrenja.
- Posle implementacije uvek ide review skillom `attack-review`, pre commita.

## Tok jednog preuzimanja taska

1. Harness preuzima task kao i danas i premešta ga u "In Progress".
2. Provera root-a: radni direktorijum mora biti čist (`git status --porcelain` prazan) i bez izmena zaštićenih fajlova. Inače blokada sa razlogom.
3. **Run planiranja** (`phase = 'plan'`): isti `claude` CLI, `cwd = repo_path`, bez `Edit` i `Write` alata. Prompt traži primenu `superpowers:brainstorming` prilagođenu radu bez nadzora: sva pitanja odjednom, svako sa predloženim odgovorom, samo za ono što se ne vidi iz taska, komentara, dokumenata projekta ni koda. Izlaz je ili `<questions>` blok ili `<plan>` blok.
4. Posle runa planiranja root mora ostati čist. Ako nije, blokada.
5. Ima pitanja: komentar sa pitanjima, task blokiran. Human odgovara komentarom i pušta task u monitoru, pa sledeće preuzimanje ponovo kreće od planiranja.
6. Nema pitanja: komentar sa planom, pa odmah **run implementacije** (`phase = 'implement'`) sa planom u promptu. Prompt kaže: radi po planu, a za sve što plan ne pokriva vrati `<questions>` umesto da pogađaš.
7. Posle implementacije: provera projekta i zaštićeni fajlovi kao danas.
8. **Run reviewa** (`phase = 'review'`): harness pre runa osigurava da `.gitignore` u root-u postoji i sadrži `docs/reviews/`. Prompt počinje sa `/attack-review implementation`, uz napomenu da je run bez nadzora i da izveštaj ide u `docs/reviews/`. Run dobija `Agent` alat. Review gleda nekomitovane izmene, zato ide pre commita.
9. Harness čita presudu iz izveštaja. `NOT READY` ili izveštaj bez presude: task blokiran, komentar sa 🔴 nalazima i putanjom izveštaja, ništa se ne commituje. Inače commit na trenutnu granu u root-u (sa izmenom `.gitignore`), komentar sa presudom i 🟡 nalazima, "In Review".

## Serijalizacija

U jednom projektu radi najviše jedan run u isto vreme, jer svi dele root. Scheduler preskače liniju ako neka druga linija istog projekta ima run u toku.

## Zaštićeni fajlovi

`protectedChanges` se poziva nad root-om. Umesto poređenja sa `merge-base` osnovne grane, poredi se sa `HEAD` zabeleženim na početku runa, tako da stari commitovi u istoriji projekta ne smetaju.

## Baza

- `runs.phase TEXT NOT NULL DEFAULT 'implement'`.
- `runs.branch` i `runs.worktree_path` ostaju i dobijaju trenutnu granu i `repo_path`.

## Komentari

- Zaglavlje komentara navodi fazu, direktorijum i granu umesto `agent/task-<id>`.
- Novi komentar sa planom: "The agent planned the task", pa plan.

## Van obima

- Brisanje postojećih worktree-a (task 569 se ignoriše).
- Odobravanje plana od strane Human-a.
- `grilling` skill.

## Review

- Ide za svaki task, bez prekidača.
- Veličinu reviewa bira skill sam (mali diff: dva Sonnet reviewera), bez `lean` i `deep`.
- Da `claude -p` pokreće korisnički skill sa `disable-model-invocation: true` preko `/attack-review` mora se proveriti pre implementacije. Ako ne radi, run reviewa se ne može napraviti ovim putem i Human odlučuje dalje.

## Rizici

- Review troši najviše po tasku: Opus Architect plus Sonnet revieweri.
- Agent izmišlja pitanja i kad je task jasan. Prompt to izričito zabranjuje, a pitanja moraju imati predložen odgovor.
- Bash u runu planiranja može da piše fajlove. Provera čistog root-a posle runa to hvata i blokira task.
- Human menja fajlove u projektu dok agent radi: commit bi pokupio i te izmene. Provera čistog root-a pre runa smanjuje rizik, ali ga ne uklanja za izmene tokom runa.
