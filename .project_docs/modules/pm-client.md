# PM klijent

## Odgovornost

Tipiziran pristup project manageru preko MCP alata.

## Ključni fajlovi

- `app/packages/harness/src/pm/client.ts`: interfejs `PmClient`, tipovi `PmTaskList`, `PmTask`, `PmComment`
- `app/packages/harness/src/pm/mcpClient.ts`: implementacija
- `app/packages/harness/src/pm/fakeClient.ts`: implementacija u memoriji za testove

## Slojevi u `mcpClient.ts`

1. `createReconnectingCaller`: drži jednu MCP sesiju; na grešku je zatvara i ponavlja poziv jednom sa novom sesijom.
2. `createMcpCaller`: spaja tekstualne delove odgovora, `isError` pretvara u izuzetak, pokušava `JSON.parse`, inače vraća tekst.
3. `createPmClientFromCaller`: mapira alate na metode i proverava tipove polja (pogrešan tip je izuzetak sa imenom alata i polja).

## Mapiranje

| Metoda | Alat | Napomena |
| --- | --- | --- |
| `listProjects` | `list_projects` | |
| `listTaskLists(projectId)` | `list_task_lists` | `finishedTask`, taskovi sa `position` (podrazumevano 0) |
| `getTask(id)` | `get_task` | `taskListId` ili `taskList.id`; `project.id`; `predecessorIds`; `isFinished` |
| `listComments(taskId)` | `list_comments` | autor iz `author.displayName`, `author.name` ili `createdBy.displayName`, sortirano po `createdAt` |
| `moveTask(taskId, listId)` | `move_task` | argumenti `{ id: listId, taskId }` |
| `addComment(taskId, content)` | `add_comment` | sadržaj skraćen na 5000 znakova |

## Testovi

`pm/mcpClient.test.ts`.
