// `./tools/emit-surface` -- writes the surface's emissions (packages/surface/emitted/) from its declaration.
//
// The declaration in packages/surface/src/ is the source; the seven files are its rendering, and
// packages/surface/src/emission.ts is the one place that renders them: the core's, the edge's and the internal plane's
// OpenAPI documents, the documents the core and the edge serve (the declaration projected on the units built), and the
// CLI's and MCP's views. Run it after any change to the declaration and commit what it writes: ./tools/check-surface refuses a
// committed emission that is not this output, byte for byte (tools/surface/gate.ts, G0). Deterministic: the same
// declaration gives the same bytes. A declaration the emitter refuses -- the projection among them -- writes nothing.
// The folder holds the seven and nothing else: a file there the emitter does not write is removed, and ./tools/check-surface
// refuses one left there (tools/surface/check.ts). A directory is not removed: the emitter refuses it, and says so.

import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { canonical, describe, emit, EMISSIONS, EMISSIONS_DIRECTORY, SURFACE } from '../../packages/surface/src/index.ts';
import { invokedAsScript } from '../script.ts';

/** The repository the declaration's module is in. */
export const REPO = join(import.meta.dirname, '..', '..');

/** What the declaration emits, by the path it is committed at. */
export function emitted(): Map<string, string> {
    const documents = emit(describe(SURFACE));
    return new Map(EMISSIONS.map((name) => [`${EMISSIONS_DIRECTORY}/${name}`, canonical(documents[name])]));
}

/**
 * The emissions written into `repo`'s folder, and every other file of the folder removed: what it wrote, with its bytes,
 * and what it removed. Throws, once the seven are written, for a directory in the folder, which it does not remove.
 */
export function writeEmissions(repo: string = REPO): { readonly wrote: ReadonlyArray<readonly [string, number]>; readonly removed: readonly string[] } {
    const files = emitted();
    const folder = join(repo, EMISSIONS_DIRECTORY);
    mkdirSync(folder, { recursive: true });
    const wrote: Array<readonly [string, number]> = [];
    for (const [file, text] of files) {
        writeFileSync(join(repo, file), text, 'utf8');
        wrote.push([file, Buffer.byteLength(text, 'utf8')]);
    }
    const emissions: ReadonlySet<string> = new Set(EMISSIONS);
    const removed: string[] = [];
    for (const entry of readdirSync(folder, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
        if (emissions.has(entry.name)) continue;
        if (entry.isDirectory()) throw new Error(`${EMISSIONS_DIRECTORY}/${entry.name} is a directory, which the emitter does not write: remove it`);
        rmSync(join(folder, entry.name));
        removed.push(`${EMISSIONS_DIRECTORY}/${entry.name}`);
    }
    return { wrote, removed };
}

if (invokedAsScript(import.meta.filename)) {
    const { wrote, removed } = writeEmissions();
    for (const [file, bytes] of wrote) process.stdout.write(`emit-surface: wrote ${file} (${bytes} bytes)\n`);
    for (const file of removed) process.stdout.write(`emit-surface: removed ${file}, which the declaration does not emit\n`);
}
