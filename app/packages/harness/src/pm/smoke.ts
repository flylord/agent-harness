import { join } from 'node:path';
import { loadConfig } from '../config.js';
import { createMcpPmClient } from './mcpClient.js';

const config = loadConfig(join(import.meta.dirname, '../../../../../data'));
const projects = await createMcpPmClient(config.pmUrl, config.pmToken).listProjects();
console.log(`projects: ${projects.length}`);
process.exit(0);
