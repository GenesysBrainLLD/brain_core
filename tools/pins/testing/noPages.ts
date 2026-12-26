// Loaded first into a program of tools/pins that a lesson runs as a process of its own (`ranAlone`, projects.ts), in the place of the network:
// an address of this machine's is asked as ever, and every other answers that it has no such page -- GitHub's, asked with no token, that its
// limit is passed. Each address asked is written to the fourth stream that `ranAlone` opens, a line each.

import { writeSync } from 'node:fs';

const asked = globalThis.fetch;

globalThis.fetch = (address, init) => {
    writeSync(3, `${String(address)}\n`);
    const { hostname } = new URL(String(address));
    if (hostname === '127.0.0.1') return asked(address, init);
    const signed = new Headers(init?.headers).has('authorization');
    return Promise.resolve(new Response('', { status: hostname === 'api.github.com' && !signed ? 403 : 404 }));
};
