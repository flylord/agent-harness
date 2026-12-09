import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findCatalogPage } from './findPage.js';

function catalog(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'catalog-'));
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(join(dir, name, '..'), { recursive: true });
    writeFileSync(join(dir, name), body);
  }
  return dir;
}

const page = (path: string): string => `# b2b\n<!-- auto:start -->\n**Putanja:** \`${path}\`\n\n**Stack:** react\n`;

describe('findCatalogPage', () => {
  it('returns the page whose Putanja matches repoPath', () => {
    const dir = catalog({ 'b2b.md': page('/p/b2b'), 'other.md': page('/p/other') });
    expect(findCatalogPage(dir, '/p/b2b')).toEqual({ file: 'b2b.md', markdown: page('/p/b2b') });
  });

  it('ignores trailing slash on either side', () => {
    expect(findCatalogPage(catalog({ 'b2b.md': page('/p/b2b/') }), '/p/b2b')?.file).toBe('b2b.md');
    expect(findCatalogPage(catalog({ 'b2b.md': page('/p/b2b') }), '/p/b2b/')?.file).toBe('b2b.md');
  });

  it('skips pages without Putanja and non md files', () => {
    const dir = catalog({ '!index.md': '# Index\n/p/b2b\n', '.data/projects.json': '{"path":"/p/b2b"}' });
    expect(findCatalogPage(dir, '/p/b2b')).toBeNull();
  });

  it('returns null when dir does not exist', () => {
    expect(findCatalogPage('/nonexistent/catalog', '/p/b2b')).toBeNull();
  });
});
