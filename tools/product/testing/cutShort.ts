// TEST MATERIAL ONLY. Preloaded by the lessons of the certificates' renewal (tools/product/renew.test.ts), of a start's database
// (tools/product/database.test.ts) and of what a start writes itself (tools/product/up.refused.test.ts) into the program of each: each
// change that program makes to a file is noted, in its order, and at the one the lesson names it is cut short -- KILLED, by a signal nothing
// answers, a text half written, any other change not made; the disk FULL from there on, where a text is half written and nothing new is made,
// linked, moved or brought to the disk, while what is there may still be taken away; or a text LOST in part, half of it held, and nothing
// said. What a call refuses of itself is no change, nor is a file opened to be read: a file or a link to be made where there is one, or taken
// away where there is none.

import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';

/** What the preload reads of the environment: the change to cut at, from 1, 0 for none; how; and the file the changes are noted in. */
export const CUT_SHORT = 'GB_TEST_CUT_SHORT';
export type CutShort = { readonly at: number; readonly how: 'killed' | 'full' | 'lost'; readonly log: string };

const given = process.env[CUT_SHORT];
if (given !== undefined) {
    const { at, how, log } = JSON.parse(given) as CutShort;
    const { openSync, rmSync, writeFileSync, renameSync, symlinkSync, fchmodSync, fsyncSync } = fs;
    const notes = openSync(log, 'a');
    const opened = new Map<number, string>();
    const isThere = (path: string | number) => typeof path === 'string' && fs.lstatSync(path, { throwIfNoEntry: false }) !== undefined;
    let changes = 0;
    /** A text's file opened by the write itself: one change, the write's. */
    let writing = false;
    const written = (file: string | number, text: string, options?: fs.WriteFileOptions) => {
        writing = true;
        try {
            writeFileSync(file, text, options);
        } finally {
            writing = false;
        }
    };
    /** Notes a change, and cuts it short where it is its turn: `half` leaves the half of it, and a full disk takes what needs no `room`. Whether it is still to be made. */
    const change = (what: string, path: string | number, room: boolean, half: () => void = () => {}): boolean => {
        changes += 1;
        fs.writeSync(notes, `${what} ${typeof path === 'number' ? opened.get(path) : path}\n`);
        if (at === 0 || changes < at || (how === 'full' && !room) || (how === 'lost' && changes > at)) return true;
        half();
        if (how === 'lost') return false;
        if (how === 'killed') process.kill(process.pid, 'SIGKILL');
        throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' });
    };
    const reads = (flags: string | number) => (typeof flags === 'number' ? (flags & (fs.constants.O_WRONLY | fs.constants.O_RDWR | fs.constants.O_CREAT)) === 0 : flags === 'r');
    fs.openSync = ((path: string, flags: string | number, mode?: number) => {
        if (!reads(flags) && !writing && !(flags === 'wx' && isThere(path))) change('make', path, true);
        const file = openSync(path, flags, mode);
        opened.set(file, path);
        return file;
    }) as typeof openSync;
    fs.writeFileSync = ((file: string | number, text: string, options?: fs.WriteFileOptions) => {
        const refused = (options as fs.WriteFileOptions & { readonly flag?: string } | undefined)?.flag === 'wx' && isThere(file);
        if (refused || change('write', file, true, () => written(file, text.slice(0, text.length / 2), options))) written(file, text, options);
    }) as typeof writeFileSync;
    fs.symlinkSync = ((text: string, path: string) => { if (!isThere(path)) change('link', path, true); symlinkSync(text, path); }) as typeof symlinkSync;
    fs.renameSync = ((from: string, to: string) => { change('move', to, true); renameSync(from, to); }) as typeof renameSync;
    fs.fsyncSync = ((file: number) => { change('settle', file, true); fsyncSync(file); }) as typeof fsyncSync;
    fs.fchmodSync = ((file: number, mode: number) => { change('permit', file, false); fchmodSync(file, mode); }) as typeof fchmodSync;
    fs.rmSync = ((path: string, options?: fs.RmOptions) => { if (isThere(path)) change('remove', path, false); rmSync(path, options); }) as typeof rmSync;
    syncBuiltinESMExports();
}
