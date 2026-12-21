// A child process's draws seeded from its start, where the lesson that starts it names a seed (GB_TEST_SEEDED_DRAWS): the two worlds'
// CLI and local MCP draw the same ids in the same order (tools/clients/mcp.test.ts). Imported first, by NODE_OPTIONS' --import.

import { seededDraws } from './draws.ts';

const seed = process.env.GB_TEST_SEEDED_DRAWS;
if (seed !== undefined && seed !== '') seededDraws(seed);
