# Od taska do pregleda

Tok kroz scheduler, run, git, Claude i PM. Detalji su u modulima na koje se upućuje.

```mermaid
sequenceDiagram
  participant S as Scheduler
  participant R as runLaneOnce
  participant PM as PM (MCP)
  participant G as git
  participant C as claude
  S->>R: tick, linija slobodna
  R->>PM: list_task_lists, get_task (prethodnici)
  R->>PM: list_comments, move_task u "u radu"
  R->>G: currentBranch, hasChanges, protectedSnapshot (root)
  R->>C: claude -p, planiranje
  R->>G: protectedChanges, hasChanges
  alt pitanja
    R->>PM: add_comment sa pitanjima, task blokiran
  else plan
    R->>PM: add_comment sa planom
    R->>C: claude -p, implementacija
    R->>G: protectedChanges, hasChanges, runCheck, protectedChanges
    R->>G: ensureGitignoreLine docs/reviews/
    R->>C: claude -p, /attack-review
    R->>G: protectedChanges
    alt READY ili READY WITH MINOR IMPROVEMENTS
      R->>G: commitAll, protectedChanges
      R->>PM: move_task u "u pregledu", add_comment
    else NOT READY ili neuspeh
      R->>PM: move_task u listu za blokirane, add_comment, task blokiran
    end
  end
```

## Koraci

1. **Uslovi** ([../modules/scheduler.md](../modules/scheduler.md)): harness uključen, nije pauziran, u radnom vremenu, linija uključena i bez aktivnog runa.
2. **Izbor**: prvi task po poziciji koji nije blokiran, nije zauzet i čiji su prethodnici završeni.
3. **Preuzimanje**: task ide u listu "u radu" projekta.
4. **Planiranje** ([../modules/run-lifecycle.md](../modules/run-lifecycle.md), [../modules/claude-runner.md](../modules/claude-runner.md)): root projekta mora biti čist; agent bez izmena fajlova vraća pitanja ili plan.
5. **Implementacija** ([../modules/git-workspace.md](../modules/git-workspace.md)): agent radi u root-u po planu, pa ide provera projekta.
6. **Review**: skill `attack-review`, izveštaj u `docs/reviews/` (u `.gitignore`).
7. **Predaja**: posle `READY` ili `READY WITH MINOR IMPROVEMENTS` commit ide na granu checkout-ovanu u root-u, a task u "u pregledu" sa komentarom.

## Posle neuspeha

Task je blokiran i nalazi se u listi za blokirane ako je projekat ima (`blockedListId`), inače u listi linije. Odblokiranje ga vraća u listu linije. Human pročita komentar ili log runa, po potrebi očisti root projekta (sledeće preuzimanje odbija root sa nekomitovanim izmenama), pa odblokira task na stranici Podešavanja. Sledeće preuzimanje kreće ponovo od planiranja.

## Posle pitanja

Agent koji ima pitanje u planiranju ili implementaciji, ili zna da prvo mora drugi task, ne nagađa nego piše pitanja u bloku `<questions>`. Pitanja idu kao komentar na task, task je blokiran kao posle neuspeha, a run ima status `blocked` (u monitoru "Needs answer"). Human odgovori komentarom u PM i odblokira task; sledeći run čita sve komentare.

## Posle limita

`pausedUntil` zaustavlja sve linije do vremena resetovanja; task nije blokiran i biće ponovo uzet.
