import type { Project } from '@harness/shared';
import type { PmComment, PmTask } from '../pm/client.js';

export const SYSTEM_APPEND = [
  'Radiš bez nadzora. Niko neće odgovoriti na pitanja.',
  'Izaberi najrazumnije tumačenje zadatka i radi dalje. Na kraju navedi pretpostavke koje si napravio.',
  'Ne staj ranije nego što je posao gotov. Ne izmišljaj budžet vremena ili tokena.',
  'Pravila za git: ne commituj, ne pushuj i ne koristi SSH. Commit radi harness.',
  'Ne menjaj ništa van radnog direktorijuma.',
  'Na kraju napiši kratak izveštaj: šta je urađeno, kako je provereno i šta nije urađeno.',
].join('\n');

function formatComments(comments: PmComment[]): string {
  if (comments.length === 0) return 'Nema komentara.';
  return [...comments]
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((c) => `Autor: ${c.author}\nDatum: ${c.createdAt}\n${c.content}`)
    .join('\n\n');
}

export function buildPrompt(task: PmTask, comments: PmComment[], project: Project): string {
  return [
    `Radiš na tasku iz projektnog menadžera.`,
    `Naslov: ${task.name}`,
    `ID taska: ${task.id}`,
    `Projekat: ${project.name} (ID ${project.pmProjectId})`,
    `Grana: agent/task-${task.id}. Radiš u njenom worktree direktorijumu, a osnovna grana je ${project.baseBranch}.`,
    `Dokumenti projekta mogu da se čitaju preko pm MCP alata.`,
    `Opis taska:`,
    task.description?.trim() ? task.description : 'Nema opisa.',
    `Komentari, od najstarijeg do najnovijeg:`,
    formatComments(comments),
  ].join('\n\n');
}
