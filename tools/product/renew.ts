// The certificates of a folder of ./tools/up's made anew, ./tools/renew-certificates <folder>: they hold for VALIDITY_DAYS, and the product
// stops at their end. The masker's same keys are certified again from now, before that end or after it (testing/material.ts,
// renewMaterial), the product stopped and the folder held as a start holds it (folder.ts); its database is not asked, its server on or off.
// It says, to a person and to a program that runs it, until when they hold, which clients go on by themselves and which read the anchor
// again, and the command that starts the product, exit 0; or why it did not and what to do, exit 1, all that the folder held still there.

import { invokedAsScript } from '../script.ts';
import { CERTIFIED, UpRefused, commandOn, held, isFirstRun, materialIn, said } from './folder.ts';
import { renewMaterial } from './testing/material.ts';

function renew(path: string): void {
    // Asked before it is held, which would make it.
    if (isFirstRun(path)) throw new UpRefused(`no keys to certify in ${path}: give it the folder ./tools/up is given, once it has started there`);
    const { folder, free } = held(path, process.pid);
    try {
        const until = renewMaterial(folder, Math.floor(Date.now() / 1000));
        for (const line of [
            `the masker's certificates now hold until ${said(until)}: its keys are the same, and nothing else of the folder has changed`,
            `their anchor is a new one, in the same file, ${materialIn(folder, CERTIFIED.anchor)}: what reads that file at each command, as gb and its local MCP server do, goes on by itself; a program that has read it `
                + 'already, or a copy of it, reads that file again, a new client made with what it holds',
            `start the product as you do, on the settings' file you start it on: ${commandOn('up', folder)} --settings <its settings' file>`,
        ]) process.stdout.write(`renew-certificates: ${line}\n`);
    } finally {
        free();
    }
}

if (invokedAsScript(import.meta.filename)) {
    try {
        renew(String(process.argv[2]));
    } catch (error) {
        const why = error instanceof UpRefused ? error.message : `${(error as Error).message}: the folder holds all it held; put that right, and run this again`;
        process.stderr.write(`renew-certificates: ${why}\n`);
        process.exitCode = 1;
    }
}
