import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface HarnessConfig {
  pmUrl: string;
  pmToken: string;
  port: number;
  dataDir: string;
  claudeBin: string;
}

export function loadConfig(dataDir: string): HarnessConfig {
  const raw = JSON.parse(readFileSync(join(dataDir, 'config.json'), 'utf8')) as Record<string, unknown>;
  for (const field of ['pmUrl', 'pmToken']) {
    if (typeof raw[field] !== 'string' || raw[field] === '') {
      throw new Error(`config.json is missing required field: ${field}`);
    }
  }
  return {
    pmUrl: raw.pmUrl as string,
    pmToken: raw.pmToken as string,
    port: typeof raw.port === 'number' ? raw.port : 4780,
    dataDir,
    claudeBin: typeof raw.claudeBin === 'string' ? raw.claudeBin : 'claude',
  };
}
