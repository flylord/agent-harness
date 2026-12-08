import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

function dirWith(config: unknown): string {
  const dir = mkdtempSync(join(tmpdir(), 'harness-cfg-'));
  writeFileSync(join(dir, 'config.json'), JSON.stringify(config));
  return dir;
}

describe('loadConfig', () => {
  it('applies defaults', () => {
    const dir = dirWith({ pmUrl: 'http://pm', pmToken: 't' });
    expect(loadConfig(dir)).toEqual({ pmUrl: 'http://pm', pmToken: 't', port: 4780, dataDir: dir, claudeBin: 'claude' });
  });

  it('honours overrides', () => {
    const dir = dirWith({ pmUrl: 'http://pm', pmToken: 't', port: 1234, claudeBin: '/x/claude' });
    expect(loadConfig(dir)).toMatchObject({ port: 1234, claudeBin: '/x/claude' });
  });

  it('names the missing pmToken', () => {
    expect(() => loadConfig(dirWith({ pmUrl: 'http://pm' }))).toThrow(/pmToken/);
  });

  it('names the missing pmUrl', () => {
    expect(() => loadConfig(dirWith({ pmToken: 't' }))).toThrow(/pmUrl/);
  });
});
