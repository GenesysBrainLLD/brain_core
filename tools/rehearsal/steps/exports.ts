// What `gb export` writes on the writer's key, held to what the run knows that key reads: the folder whole and settled, its Spaces, each
// document that stands in them with every page the run read, each type's units, and the writer's own threads, message for message. Its lines
// are among the step's replies (replies.ts), so that a file holds no more than a reply may.

import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { check, oneLine, sameJson, sameSet, type Check } from '../checks.ts';
import { asJson, listOf, type Json } from '../contracts.ts';
import type { Own, Rehearsal } from '../rehearsal.ts';

type File = { readonly name: string; readonly sha256: string; readonly lines: readonly Json[] };

/** An export's folder: its manifest, and each other file whole. */
function folderRead(folder: string): { readonly manifest: Json; readonly files: readonly File[] } {
    const files = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry): File => {
        const path = join(entry.parentPath, entry.name);
        const bytes = readFileSync(path);
        const text = bytes.toString();
        return { name: relative(folder, path), sha256: createHash('sha256').update(bytes).digest('hex'), lines: entry.name.endsWith('.jsonl') ? text.split('\n').slice(0, -1).map((line) => asJson(JSON.parse(line))) : [asJson(JSON.parse(text))] };
    });
    return { manifest: files.find(({ name }) => name === 'manifest.json')?.lines[0] ?? {}, files: files.filter(({ name }) => name !== 'manifest.json') };
}

/** Whether a document's line has every passage of each page the run read of it, in its order. */
const pagesHold = (line: Json, own: Own): boolean => own.pages.every((read) => {
    const passages = listOf(listOf(line.pages).find((page) => page.page === read.page)?.passages);
    return sameJson(passages.map((p) => [p.passage, oneLine(String(p.text))]), read.passages.map((p) => [p.ordinal, oneLine(p.text)]));
});

/** The writer's export, masked, of the run's project; `listed` its conversations as the CLI lists them, `threads` those the run read again, by their ids. */
export async function exportHolds(r: Rehearsal, checks: Check[], listed: readonly Json[], threads: Readonly<Record<string, readonly Json[]>>): Promise<void> {
    const folder = r.file('export');
    try {
        const { files: count, ...printed } = r.ok(await r.key('writer', ['export', '--out', folder]), 'the export');
        const { manifest: { files: counted, ...manifest }, files } = folderRead(folder);
        r.reached.replies.push({ call: 'a file of gb export', by: r.keyFile('writer'), clear: false, marks: [], spaces: null, held: files.map(({ lines }) => lines) });
        checks.push(check('gb export runs whole on a key: its folder is a finished export, and its manifest says what it holds', {
            'settled, each file counted and digested, no other there, and printed so': manifest.settled === true && sameJson(printed, manifest) && count === files.length
                && sameJson(counted, Object.fromEntries(files.map(({ name, sha256, lines }) => [name, { lines: lines.length, sha256 }]))),
        }, { printed, manifest, files: files.map(({ name }) => name) }));

        const of = (name: string): readonly Json[] => files.find((file) => file.name === name)?.lines ?? [];
        const [spaces, types] = [['alpha', 'beta'] as const, of('types.jsonl').map((type) => String(type.name))];
        const documents = spaces.flatMap((space) => of(`documents/${r.need(space)}.jsonl`));
        const standing = spaces.flatMap((space) => r.writtenIn(space)).filter((id) => r.made.own[id]?.gone === false);
        const units = types.flatMap((type) => of(`records/${type}.jsonl`));
        const said = units.flatMap((unit) => Object.values(asJson(unit.front)).flatMap(listOf).flatMap((value) => listOf(value.said_by)));
        checks.push(check("it holds what the writer's key reads, whole and masked: its Spaces, its documents, their records and its own threads", {
            'the Spaces it reads': sameSet(of('spaces.jsonl').map((space) => space.spaceId), spaces.map((space) => r.need(space))),
            'each document that stands there, every page read of it': sameSet(documents.map((line) => line.document), standing) && documents.every((line) => pagesHold(line, r.made.own[String(line.document)] as Own)),
            'units of its types, each value read from one of those documents': said.length > 0 && said.every((by) => standing.includes(String(by.document))),
            'its conversations as they are listed, each thread as it was read again': sameSet(files.flatMap(({ name }) => /^conversations\/(.*)\.jsonl$/.exec(name)?.[1] ?? []), listed.map((c) => c.conversationId))
                && listed.every((c) => sameJson(of(`conversations/${String(c.conversationId)}.jsonl`)[0], c))
                && Object.entries(threads).every(([id, thread]) => sameJson(of(`conversations/${id}.jsonl`).slice(1), thread)),
        }, { spaces: of('spaces.jsonl').length, documents: documents.map((line) => line.document), standing, types, said: said.length, conversations: listed.length }));
    } finally {
        rmSync(folder, { recursive: true, force: true });
    }
}
