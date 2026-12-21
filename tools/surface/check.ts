// GATE 16 -- the surface's declaration and its committed emissions hold the surface's contract (tools/surface/gate.ts
// says what it checks). This runs it on the tree: the declaration (packages/surface/src/), the seven files committed in
// packages/surface/emitted/, and the worker's outcomes (tools/surface/workerOutcomes.ts); and prints each problem, one
// a line, then a count. Red on any problem, and on an emission missing.
//
// THE FOLDER IS READ WHOLE, AND AS BYTES. It holds the seven emissions and nothing else: another file there is G0's, as an
// emission missing is, and ./tools/emit-surface removes it (tools/surface/emission.ts). And an emission's bytes are
// decoded strictly: decoded as text, an invalid UTF-8 sequence becomes U+FFFD, which compared equal where the emitter
// writes U+FFFD, so a committed file that is not UTF-8 is G0's too. A byte order mark is kept, not stripped, as the
// bytes are what is compared.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, EMISSIONS, EMISSIONS_DIRECTORY, SURFACE, type DeclarationDocument } from '../../packages/surface/src/index.ts';
import { invokedAsScript } from '../script.ts';
import { checkSurface } from './gate.ts';
import { WORKER_OUTCOMES } from './workerOutcomes.ts';

/** The repository the declaration's module is in. */
export const REPO = join(import.meta.dirname, '..', '..');

/** UTF-8 as the emitter writes it: an invalid sequence refused, a byte order mark kept as the character it is. */
const STRICT_UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/**
 * The emissions' folder as committed: each emission's text, by file name, a missing one absent; and G0's problems with
 * the folder itself, a file that is no emission and an emission whose bytes are not UTF-8 (whose text, decoded loosely,
 * is handed on all the same, so that the gate reads the rest of it).
 */
export function committedFolder(repo: string = REPO): { readonly committed: Record<string, string>; readonly problems: readonly string[] } {
    const folder = join(repo, EMISSIONS_DIRECTORY);
    const committed: Record<string, string> = {};
    const problems: string[] = [];
    const emissions: ReadonlySet<string> = new Set(EMISSIONS);
    if (existsSync(folder)) {
        for (const entry of readdirSync(folder).sort()) {
            if (!emissions.has(entry)) problems.push(`G0: ${entry} is in ${EMISSIONS_DIRECTORY} and is no emission of the declaration: ./tools/emit-surface removes it`);
        }
    }
    for (const name of EMISSIONS) {
        const file = join(folder, name);
        if (!existsSync(file)) continue;
        const bytes = readFileSync(file);
        try {
            committed[name] = STRICT_UTF8.decode(bytes);
        } catch {
            committed[name] = bytes.toString('utf8');
            const loose = Buffer.from(committed[name], 'utf8');
            let at = 0;
            while (at < Math.min(bytes.length, loose.length) && bytes[at] === loose[at]) at++;
            problems.push(`G0: ${name} is not UTF-8: an invalid sequence at byte ${at}`);
        }
    }
    return { committed, problems };
}

/** The problems of the tree's surface, one a line: the folder's own, then the gate's, of `declaration` (the tree's own unless given). */
export function checkTree(repo: string = REPO, declaration: DeclarationDocument = describe(SURFACE)): readonly string[] {
    const { committed, problems } = committedFolder(repo);
    return [...problems, ...checkSurface({ declaration, committed, outcomes: WORKER_OUTCOMES })];
}

if (invokedAsScript(import.meta.filename)) {
    const problems = checkTree();
    for (const line of problems) process.stdout.write(`${line}\n`);
    const operations = (describe(SURFACE).operations as unknown[]).length;
    process.stdout.write(`check-surface: ${problems.length} problem(s), ${operations} operations declared, ${EMISSIONS.length} emissions checked\n`);
    process.exit(problems.length === 0 ? 0 : 1);
}
