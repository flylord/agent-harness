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
  R->>G: prepareWorktree agent/task-id
  R->>G: protectedChanges
  R->>C: claude -p (45 min)
  C-->>R: stream-json događaji
  R->>G: protectedChanges, hasChanges, runCheck
  R->>G: commitAll, protectedChanges
  alt uspeh
    R->>PM: move_task u "u pregledu", add_comment
  else neuspeh
    R->>PM: move_task u listu linije, add_comment, task blokiran
  end
```

## Koraci

1. **Uslovi** ([../modules/scheduler.md](../modules/scheduler.md)): harness uključen, nije pauziran, u radnom vremenu, linija uključena i bez aktivnog runa.
2. **Izbor**: prvi task po poziciji koji nije blokiran, nije zauzet i čiji su prethodnici završeni.
3. **Preuzimanje**: task ide u listu "u radu" projekta.
4. **Rad** ([../modules/git-workspace.md](../modules/git-workspace.md), [../modules/claude-runner.md](../modules/claude-runner.md)): worktree `.agent-worktrees/task-<id>`, Claude bez nadzora, događaji idu u bazu i GUI.
5. **Presuda** ([../modules/run-lifecycle.md](../modules/run-lifecycle.md)): provera, commit, zaštita konfiguracije.
6. **Predaja**: uspeh ide u "u pregledu" sa komentarom; Human pregleda granu i radi merge.

## Posle neuspeha

Task je blokiran i nalazi se u listi za blokirane ako je projekat ima (`blockedListId`), inače u listi linije. Odblokiranje ga vraća u listu linije. Human pročita komentar ili log runa, po potrebi očisti worktree, pa odblokira task na stranici Podešavanja. Sledeći run koristi isti worktree i granu.

## Posle pitanja

Agent koji ima pitanje, ili zna da prvo mora drugi task, ne nagađa nego piše pitanja u bloku `<questions>`. Pitanja idu kao komentar na task, task je blokiran kao posle neuspeha, a run ima status `blocked` (u monitoru "Needs answer"). Human odgovori komentarom u PM i odblokira task; sledeći run čita sve komentare.

## Posle limita

`pausedUntil` zaustavlja sve linije do vremena resetovanja; task nije blokiran i biće ponovo uzet.
