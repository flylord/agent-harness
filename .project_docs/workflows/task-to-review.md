# Od taska do pregleda

Tok kroz scheduler, run, git, Claude i PM, za podrazumevani workflow projekta (Planer, pa petlja Developer i Attack reviewer). Drugi workflow menja korake, ne okvir. Detalji su u modulima na koje se upućuje.

```mermaid
sequenceDiagram
  participant S as Scheduler
  participant R as runLaneOnce
  participant PM as PM (MCP)
  participant G as git i gh
  participant C as claude
  S->>R: tick, linija slobodna
  R->>PM: list_task_lists, get_task (prethodnici)
  R->>PM: list_comments, move_task u "u radu"
  R->>G: currentBranch, hasChanges (root)
  R->>G: startTaskBranch, protectedSnapshot, ensureGitignoreLine
  R->>C: claude -p, planiranje
  alt pitanja
    R->>PM: add_comment sa pitanjima, task blokiran
  else plan
    R->>PM: add_comment sa planom
    loop do 3 ciklusa, do READY
      R->>C: claude -p, razvoj (plan ili nalazi reviewa), agent commituje
      R->>G: protectedChanges, runCheck, commitIfChanged
      R->>C: claude -p, /attack-review nad granom
    end
    alt READY ili READY WITH MINOR IMPROVEMENTS
      R->>G: git push -u origin, gh pr create
      R->>PM: move_task u "u pregledu", add_comment sa PR linkom
    else NOT READY posle 3 ciklusa ili neuspeh
      R->>PM: move_task u listu za blokirane, add_comment, task blokiran
    end
  end
  R->>G: switchBranch na baznu granu (ako je root čist)
```

## Koraci

1. **Uslovi** ([../modules/scheduler.md](../modules/scheduler.md)): harness uključen, nije pauziran, u radnom vremenu, linija uključena i bez aktivnog runa.
2. **Izbor**: prvi task po poziciji koji nije blokiran, nije zauzet i čiji su prethodnici završeni.
3. **Preuzimanje**: task ide u listu "u radu" projekta.
4. **Grana**: root mora biti čist; harness pravi granu `agent/task-<id>-<slug>` od bazne grane projekta ili nastavlja postojeću.
5. **Planiranje** ([../modules/run-lifecycle.md](../modules/run-lifecycle.md), [../modules/claude-runner.md](../modules/claude-runner.md)): agent bez izmena fajlova vraća pitanja ili plan.
6. **Razvoj** ([../modules/git-workspace.md](../modules/git-workspace.md)): agent radi po planu i commituje, pa ide provera projekta, a harness commituje ono što je ostalo.
7. **Review**: skill `attack-review` nad commitima grane, izveštaj u `docs/reviews/` (u `.gitignore`).
8. **Ispravke**: dok presuda nije `READY` i ima ciklusa (najviše 3), agent ispravlja sve nalaze izveštaja i commituje, pa ide novi review.
9. **Predaja**: harness pushuje granu, otvara pull request prema baznoj grani i premešta task u "u pregledu" sa linkom PR-a. Merge radi Human.

## Posle neuspeha

Task je blokiran i nalazi se u listi za blokirane ako je projekat ima (`blockedListId`), inače u listi linije. Odblokiranje ga vraća u listu linije. Human pročita komentar ili log runa, po potrebi očisti root projekta (sledeće preuzimanje odbija root sa nekomitovanim izmenama), pa odblokira task na stranici Podešavanja. Sledeće preuzimanje kreće ponovo od planiranja, na istoj grani taska, sa njenim dosadašnjim commitima.

## Posle pitanja

Agent koji ima pitanje u planiranju ili implementaciji, ili zna da prvo mora drugi task, ne nagađa nego piše pitanja u bloku `<questions>`. Pitanja idu kao komentar na task, task je blokiran kao posle neuspeha, a run ima status `blocked` (u monitoru "Needs answer"). Human odgovori komentarom u PM i odblokira task; sledeći run čita sve komentare.

## Posle limita

`pausedUntil` zaustavlja sve linije do vremena resetovanja; task nije blokiran i biće ponovo uzet.
