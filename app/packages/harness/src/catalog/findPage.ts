import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface CatalogPage {
  markdown: string;
  file: string;
}

const PATH_LINE = /^\*\*Putanja:\*\* `([^`]+)`/m;

function normalize(path: string): string {
  return path.replace(/\/+$/, '');
}

function listPages(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
      .map((entry) => entry.name);
  } catch (err) {
    if (err instanceof Error && 'code' in err && err.code === 'ENOENT') {
      return [];
    }
    throw err;
  }
}

export function findCatalogPage(dir: string, repoPath: string): CatalogPage | null {
  const wanted = normalize(repoPath);
  for (const file of listPages(dir).sort()) {
    const markdown = readFileSync(join(dir, file), 'utf8');
    const found = PATH_LINE.exec(markdown)?.[1];
    if (found !== undefined && normalize(found) === wanted) {
      return { markdown, file };
    }
  }
  return null;
}
