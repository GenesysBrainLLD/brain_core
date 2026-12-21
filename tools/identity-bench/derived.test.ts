// The measurement on derived text (derived.ts, summaries.ts, drive.ts): a brief's names against its pages' measured mentions and every other
// span, on invented rows; what a completion's source leaves out and why, through the core's own sourceWithin; the briefs' file and the order
// the masker reads a brief's strings in; and one invented project through the product on the masker's model double, its brief written apart
// answered to its second stage, read back and measured, its first search replayed. Every name here is invented; the last needs a server.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DerivedSourceWrite } from '../../packages/masker-wire/src/index.ts';
import { sourceWithin, type SourceText } from '../../services/core/src/answer/source.ts';
import { shownKey, type ShownRow } from '../../services/core/src/answer/reads.ts';
import { textsOf } from '../../services/core/src/ingest/document/derived.ts';
import type { Project } from './corpus.ts';
import { FIRST_COMPLETION_BOUNDS, briefOutcomes, briefsOf, firstCompletion, firstShown } from './derived.ts';
import { driveProject } from './drive.ts';
import { KINDS, align, type Kind, type Mention, type PageRead } from './score.ts';
import { BRIEF_TEXT_MOST, briefAnswer, briefText, readSummaries, runBriefs, type Summary } from './summaries.ts';

const page = (doc: string, label: string, spans: ReadonlyArray<readonly [number, number, string | null]>): PageRead => ({
    project: 'P', doc, page: label, spans: spans.map(([start, end, identity], i) => ({ start, end, identity, key: `P/${doc}/${label}/${i}` })),
});
const truthOf = (doc: string, label: string, rows: ReadonlyArray<readonly [number, number, string, Kind?]>): Mention[] =>
    rows.map(([start, end, entity, kind]) => ({ project: 'P', doc, page: label, start, end, entity, kind: kind ?? 'PERSON' }));

test('@lesson a brief\'s name joins its entity where a measured mention of its pages holds its identity, merges it where only another\'s do, and else parts it or stands for an entity no page measures, each counted under its kind', () => {
    // @lesson -- red with a brief's name read as joined where its identity holds any page mention: a name under another entity's identity,
    // the merge a brief's rule makes, would count as kept; or with a name counted under another kind than its own.
    const pages = [page('d1', '1', [[0, 4, 'A'], [10, 14, 'B']])];
    const pageRows = align(truthOf('d1', '1', [[0, 4, 'ann'], [10, 14, 'bob', 'ORGANIZATION']]), pages).rows;
    const brief = page('d1', 'brief', [[0, 3, 'A'], [5, 8, 'B'], [10, 13, 'C'], [15, 18, 'D'], [20, 23, null], [25, 40, 'E']]);
    const truth = truthOf('d1', 'brief', [[0, 3, 'ann'], [5, 8, 'ann'], [10, 13, 'ann'], [15, 18, 'cyd', 'LOCATION'], [20, 23, 'ann'], [25, 30, 'ann'], [32, 40, 'bob', 'ORGANIZATION'],
        [42, 45, 'ann']]);
    const unread = truthOf('d2', 'brief', [[0, 3, 'ann']]);
    const { items, counts } = briefOutcomes([...truth, ...unread], [brief], pageRows);
    assert.deepEqual(items.map((x) => x.outcome), ['joined', 'merged', 'parted', 'absent', 'no_identity', 'several', 'several', 'clear', 'unread']);
    const none = { unread: 0, clear: 0, no_identity: 0, several: 0, joined: 0, merged: 0, absent: 0, parted: 0 };
    assert.deepEqual(counts, {
        PERSON: { ...none, unread: 1, clear: 1, no_identity: 1, several: 1, joined: 1, merged: 1, parted: 1 }, ORGANIZATION: { ...none, several: 1 },
        LOCATION: { ...none, absent: 1 }, all: { unread: 1, clear: 1, no_identity: 1, several: 2, joined: 1, merged: 1, absent: 1, parted: 1 },
    });
    for (const o of Object.keys(none) as Array<keyof typeof none>) assert.equal(KINDS.reduce((n, k) => n + counts[k][o], 0), counts.all[o], `${o}: the kinds' sum`);
});

test('@lesson a brief\'s name reaches every entity an identity it carries holds a span of on the pages, its own and each other apart: a measured mention\'s, a span of several entities\', a part\'s, through its own span or a part of it', () => {
    // @lesson -- red with the reach read on measured mentions alone, a part or a span of several entities left out on either side, a name's
    // own entity among the others, or a name counted as reaching its entity where only another's is reached: a name under an identity that
    // also holds a part of another entity's mention reads as kept, and one whose entity a span of several holds reads as standing for none.
    const pages = [page('d1', '1', [[0, 4, 'A'], [10, 15, 'B'], [16, 20, 'A'], [30, 40, 'C'], [50, 55, 'E']])];
    const pageTruth = truthOf('d1', '1', [[0, 4, 'ann'], [10, 20, 'bob'], [30, 34, 'cyd'], [36, 40, 'dan'], [50, 55, 'eve']]);
    const brief = page('d1', 'brief', [[0, 3, 'A'], [5, 8, 'C'], [10, 13, 'B'], [20, 26, 'E'], [27, 30, 'A']]);
    const truth = truthOf('d1', 'brief', [[0, 3, 'ann'], [5, 8, 'cyd', 'LOCATION'], [10, 13, 'bob'], [20, 30, 'eve']]);
    const { items, links } = briefsOf(truth, [brief], pageTruth, pages);
    assert.deepEqual(items.map((x) => [x.entity, x.outcome, x.right, x.others]), [
        ['ann', 'joined', true, ['bob']], ['cyd', 'absent', true, ['dan']], ['bob', 'joined', true, []], ['eve', 'joined', true, ['ann', 'bob']],
    ]);
    assert.deepEqual([links.all, links.PERSON, links.LOCATION, links.ORGANIZATION], [
        { right: 4, other: 3, others: 4 }, { right: 3, other: 2, others: 3 }, { right: 1, other: 1, others: 1 }, { right: 0, other: 0, others: 0 }]);
    const [right] = briefsOf(truthOf('d1', 'brief', [[10, 13, 'ann']]), [brief], pageTruth, pages).items;
    assert.deepEqual([right!.outcome, right!.right, right!.others], ['merged', false, ['bob']], 'another\'s reached, not its own');
});

const ns = (k: number) => k.toString(16).padStart(16, '0');

/** A brief's row naming `named` past its own write, and the writes, each of the dictionary given. */
function briefNaming(named: readonly string[], dictionary: readonly string[] = ['x']) {
    const own = ns(0);
    const writes = new Map<string, DerivedSourceWrite>([own, ...named].map((n) => [n, { memoryId: `m${n}`, namespace: n, space: 'S', dictionary: n === own ? ['x'] : [...dictionary] }]));
    const row: ShownRow = { kind: 'brief', documentId: 'doc_1' };
    return { own, writes, row, texts: new Map<string, readonly SourceText[]>([[shownKey(row), [{ text: 'A brief.', entries: [], namespaces: [own], named, clear: false }]]]) };
}

test('@lesson past its writes\' cap a completion\'s source leaves out the writes a shown brief names that do not fit, by the cap, and the forms and classes only those hold', () => {
    // @lesson -- red with the writes left out counted on the brief's own write, a form a kept write holds counted as lost, or the writes'
    // cap not told from the other bounds and from a text kept already.
    const named = Array.from({ length: 70 }, (_, k) => ns(k + 1));
    const { writes, row, texts } = briefNaming(named);
    // Each page write holds a person of its own; the last kept one and the first left out write one form of one class too.
    const forms = new Map(named.map((n, k) => [n, new Map([[`id${k}`, [`Name ${k}`]], ...(k === 62 || k === 63 ? [['shared', ['Shared Name']] as const] : [])])]));
    assert.deepEqual(firstCompletion([row], texts, writes, 'q', forms, (id) => id),
        { named: 71, kept: FIRST_COMPLETION_BOUNDS.writes, left: 7, cap: 7, size: 0, sameText: 0, forms: 7, classes: 7, capForms: 7, capClasses: 7 });
});

test('@lesson a source near the bytes\' bound keeps the writes that fit it less the continuation at its most: the others left out by its size', () => {
    // @lesson -- red with the continuation's reserve left on the bound, which keeps one write more than a completion carries, or with the
    // writes left out by their size counted as the cap's.
    const named = Array.from({ length: 14 }, (_, k) => ns(k + 1));
    const { writes, row, texts } = briefNaming(named, Array(106).fill('A'.repeat(24_000)));
    const forms = new Map(named.map((n, k) => [n, new Map([[`id${k}`, [`Name ${k}`]]])]));
    assert.deepEqual(firstCompletion([row], texts, writes, 'q', forms, (id) => id),
        { named: 15, kept: 13, left: 2, cap: 0, size: 2, sameText: 0, forms: 2, classes: 2, capForms: 0, capClasses: 0 });
});

test('@lesson under its cap a completion\'s source keeps the writes of a text it sends already, each where it fits: none left out, the same text\'s none', () => {
    // @lesson -- red with a copy's writes left out with its text, so that the forms only they hold leave the source, counted as left even
    // with every bound lifted.
    const [w1, w2] = [ns(1), ns(2)];
    const writes = new Map<string, DerivedSourceWrite>([w1, w2].map((n) => [n, { memoryId: `m${n}`, namespace: n, space: 'S', dictionary: ['x'] }]));
    const rows: ShownRow[] = [{ kind: 'passage', documentId: 'doc_1', ordinal: 1 }, { kind: 'passage', documentId: 'doc_2', ordinal: 1 }];
    const texts = new Map<string, readonly SourceText[]>(rows.map((r, k) => [shownKey(r), [{ text: 'The same page.', entries: [], namespaces: [[w1, w2][k]!], clear: false }]]));
    const forms = new Map([[w1, new Map([['p', ['A. Quill']]])], [w2, new Map([['p', ['Ann Quill']]])]]);
    assert.deepEqual(firstCompletion(rows, texts, writes, 'q', forms, (id) => id),
        { named: 2, kept: 2, left: 0, cap: 0, size: 0, sameText: 0, forms: 0, classes: 0, capForms: 0, capClasses: 0 });
});

test('@lesson the rows the agent\'s first completion reads are its question\'s found rows, then its first context\'s briefs, the newest: a brief the search did not show takes the writes first', () => {
    // @lesson -- red with the first context left out, which leaves no page of the shown document out, or shown before the found rows, which
    // leaves out the other document's pages in its place.
    const ns = (doc: number, k: number) => `${doc}`.padStart(8, '0') + k.toString(16).padStart(8, '0');
    const pages = (doc: number) => Array.from({ length: 40 }, (_, k) => ns(doc, k + 1));
    const [own1, own2] = [ns(1, 0), ns(2, 0)];
    const writes = new Map<string, DerivedSourceWrite>([own1, own2, ...pages(1), ...pages(2)].map((n) => [n, { memoryId: `m${n}`, namespace: n, space: 'S', dictionary: ['x'] }]));
    const texts = new Map<string, readonly SourceText[]>([
        [shownKey({ kind: 'passage', documentId: 'doc_1', ordinal: 1 }), [{ text: 'A page.', entries: [], namespaces: [pages(1)[0]!], clear: false }]],
        [shownKey({ kind: 'brief', documentId: 'doc_1' }), [{ text: 'The first brief.', entries: [], namespaces: [own1], named: pages(1), clear: false }]],
        [shownKey({ kind: 'brief', documentId: 'doc_2' }), [{ text: 'The second brief.', entries: [], namespaces: [own2], named: pages(2), clear: false }]],
    ]);
    const found = [{ documentId: 'doc_1', ordinal: 1, brief: { title: 'x' } }] as unknown as Parameters<typeof firstShown>[0];
    const shown = firstShown(found, ['doc_2']);
    assert.deepEqual(shown.rows.map((r) => (r.kind === 'brief' || r.kind === 'passage' ? `${r.kind} ${r.documentId}` : r.kind)), ['passage doc_1', 'brief doc_1', 'brief doc_2']);
    const keptOf = (rows: readonly ShownRow[]) => new Set(sourceWithin(rows, texts, writes, [], 'q', FIRST_COMPLETION_BOUNDS).writes.map((w) => w.namespace));
    const left = (kept: ReadonlySet<string>, doc: number) => pages(doc).filter((n) => !kept.has(n)).length;
    const kept = keptOf(shown.rows);
    assert.deepEqual([kept.size, left(kept, 1), left(kept, 2)], [FIRST_COMPLETION_BOUNDS.writes, 18, 0], 'the context\'s brief takes the writes first');
    const alone = keptOf(firstShown(found, []).rows);
    assert.deepEqual([alone.size, left(alone, 1)], [41, 0], 'the found rows alone leave none of its pages out');
});

test('@lesson a run given briefs is judged against no base and records none: the briefs\' names it registers move its report', () => {
    // @lesson -- red with a run given briefs judged against a base or recording one, or with a run given none refused.
    const dir = mkdtempSync(join(tmpdir(), 'summaries-'));
    try {
        const file = join(dir, 's.jsonl');
        writeFileSync(file, `${JSON.stringify(summary)}\n`);
        assert.doesNotThrow(() => runBriefs(undefined, { base: 'base.json', record: 'base.json' }), 'a run given no briefs is any run');
        assert.equal(runBriefs(undefined, { base: 'base.json', record: 'base.json' }), null);
        assert.deepEqual([...runBriefs(file, { base: 'none', record: null })!.keys()], ['P']);
        assert.throws(() => runBriefs(file, { base: 'base.json', record: null }), /GB_IDENTITY_BASE=none/);
        assert.throws(() => runBriefs(file, { base: 'none', record: 'base.json' }), /GB_IDENTITY_RECORD/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

const summary: Summary = {
    project: 'P', document: 'd1', title: 'A lease of Ann Quill', kind: 'lease', summary: 'Ann Quill signed. Quill paid.', sections: ['Terms', 'Bob Marr'],
    mentions: [
        { field: 'title', index: 0, start: 11, end: 20, entity: 'ann', kind: 'PERSON' }, { field: 'summary', index: 0, start: 0, end: 9, entity: 'ann', kind: 'PERSON' },
        { field: 'summary', index: 0, start: 18, end: 23, entity: 'ann', kind: 'PERSON' }, { field: 'section', index: 1, start: 0, end: 8, entity: 'bob', kind: 'PERSON' },
    ],
};

test('@lesson a brief\'s strings are read in the order the core\'s masker reads its answer\'s, each name placed in their text where it stands', () => {
    // @lesson -- red with the strings in the answer's own order: a brief's names placed on another string than the one the masker read.
    const { strings, text, truth } = briefText(summary);
    assert.deepEqual(strings, textsOf(briefAnswer(summary)).map((t) => t.text));
    assert.deepEqual(truth.map((m) => text.slice(m.start, m.end)), ['Bob Marr', 'Ann Quill', 'Quill', 'Ann Quill']);
});

test('the briefs\' file holds a brief\'s texts to the stage\'s own bounds, which the stage does not export', () => {
    const stage = readFileSync(new URL('../../services/core/src/ingest/document/brief.ts', import.meta.url), 'utf8');
    const declared = (name: string) => Number(new RegExp(`\\nconst ${name} = ([0-9_]+);\\n`).exec(stage)?.[1]?.replaceAll('_', ''));
    assert.deepEqual({ short: declared('SHORT_TEXT'), summary: declared('SUMMARY_TEXT') }, BRIEF_TEXT_MOST);
});

test('a briefs\' file is read by project and document, and a line that names a document twice, a mention past its field, a kind not counted or no JSON refused by its number', () => {
    const dir = mkdtempSync(join(tmpdir(), 'summaries-'));
    try {
        const file = join(dir, 's.jsonl');
        const line = (s: unknown) => JSON.stringify(s);
        writeFileSync(file, `${line(summary)}\n${line({ ...summary, document: 'd2' })}\n`);
        assert.deepEqual([...readSummaries(file).get('P')!.keys()], ['d1', 'd2']);
        const refused = (text: string, n: number) => {
            writeFileSync(file, text);
            assert.throws(() => readSummaries(file), (e: Error) => e.message.includes(`line ${n}`) && !e.message.includes('Quill'));
        };
        refused(`${line(summary)}\n${line(summary)}\n`, 2);
        refused(`${line({ ...summary, mentions: [{ ...summary.mentions[0], end: 99 }] })}\n`, 1);
        refused(`${line({ ...summary, mentions: [{ ...summary.mentions[0], kind: 'DATE' }] })}\n`, 1);
        refused('{"project":\n', 1);
        // A brief the stage would not keep as written, its read never placing its names.
        refused(`${line({ ...summary, title: 'T'.repeat(201), mentions: [] })}\n`, 1);
        refused(`${line({ ...summary, summary: 'S'.repeat(2_001), mentions: [] })}\n`, 1);
        refused(`${line({ ...summary, title: 'A lease\u0000', mentions: [] })}\n`, 1);
        refused(`${line({ ...summary, kind: 'a lease of land', mentions: [] })}\n`, 1);
        refused(`${line({ ...summary, kind: 'a  lease', mentions: [] })}\n`, 1);
        refused(`${line({ ...summary, kind: 'K'.repeat(201), mentions: [] })}\n`, 1);
        refused(`${line({ ...summary, sections: Array.from({ length: 16 }, (_, k) => `Part ${k}`), mentions: [] })}\n`, 1);
        refused(`${line({ ...summary, sections: ['Terms', ' '], mentions: [] })}\n`, 1);
        refused(`${line({ ...summary, sections: ['P'.repeat(201)], mentions: [] })}\n`, 1);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('@lesson a document\'s brief written apart is its second stage\'s answer, read back placed as the masker masked it, each name measured; and its first search replayed', async (t) => {
    // @lesson -- red with the stage answered by the double: the brief names no one and none of its names is read.
    const text = 'Dana Whitfield Corran signed the lease for a flat in Brightmoor. Brightmoor Holdings is the landlord.';
    const at = (s: string, name: string, from = 0) => [s.indexOf(name, from), s.indexOf(name, from) + name.length] as const;
    const project: Project = { id: 'derived', group: 'G1', documents: [{ id: 'derived-d1', pages: [{ label: '1', text }] }],
        questions: [{ id: 'derived-q1', text: 'Who signed the lease in Brightmoor?' }] };
    const truth: Mention[] = [
        { project: 'derived', doc: 'derived-d1', page: '1', start: at(text, 'Dana Whitfield Corran')[0], end: at(text, 'Dana Whitfield Corran')[1], entity: 'dana', kind: 'PERSON' },
        { project: 'derived', doc: 'derived-d1', page: '1', start: at(text, 'Brightmoor')[0], end: at(text, 'Brightmoor')[1], entity: 'town', kind: 'LOCATION' },
        { project: 'derived', doc: 'derived-d1', page: '1', start: at(text, 'Brightmoor Holdings')[0], end: at(text, 'Brightmoor Holdings')[1], entity: 'holdings', kind: 'ORGANIZATION' },
    ];
    const s = 'Dana Whitfield Corran signed a lease in Brightmoor. Corran paid the deposit. Dana Whitfield kept a copy for Lorna Vale. Brightmoor is the landlord.';
    const m = (name: string, entity: string, kind: Mention['kind'], from = 0) => ({ field: 'summary' as const, index: 0, start: at(s, name, from)[0], end: at(s, name, from)[1], entity, kind });
    const brief: Summary = {
        project: 'derived', document: 'derived-d1', title: 'A lease of a flat', kind: 'lease', summary: s, sections: ['Brightmoor'],
        mentions: [{ field: 'section', index: 0, start: 0, end: 10, entity: 'town', kind: 'LOCATION' }, m('Dana Whitfield Corran', 'dana', 'PERSON'),
            m('Brightmoor', 'town', 'LOCATION'), m('Corran', 'dana', 'PERSON', s.indexOf('Corran paid')), m('Dana Whitfield', 'dana', 'PERSON', s.indexOf('Dana Whitfield kept')),
            m('Lorna Vale', 'lorna', 'PERSON'), m('Brightmoor', 'holdings', 'ORGANIZATION', s.indexOf('Brightmoor is'))],
    };
    const names = [
        ...['Dana Whitfield Corran', 'Dana Whitfield', 'Corran', 'Lorna Vale'].map((surface) => ({ surface, category: 'person' as const })),
        { surface: 'Brightmoor', category: 'city' as const }, { surface: 'Brightmoor Holdings', category: 'organization' as const },
    ];
    const run = await driveProject(t, project, 'forward', { double: { names }, truth, summaries: new Map([['derived-d1', brief]]) });
    assert.deepEqual([run.derived?.briefs.read, run.derived?.briefs.unaligned], [1, 0]);
    const from = briefText(brief).text.indexOf(s);
    assert.deepEqual(run.derived?.briefs.items.slice(1).map((x) => [s.slice(x.start - from, x.end - from), x.entity, x.outcome]), [
        ['Dana Whitfield Corran', 'dana', 'joined'], ['Brightmoor', 'town', 'joined'], ['Corran', 'dana', 'joined'], ['Dana Whitfield', 'dana', 'parted'],
        ['Lorna Vale', 'lorna', 'absent'], ['Brightmoor', 'holdings', 'merged'],
    ], 'the section first, then the summary: a part of her name without her surname parted, the town\'s form a landlord\'s merge');
    assert.equal(run.derived?.briefs.items[0]?.outcome, 'joined', 'the section');
    const [search] = run.derived?.searches ?? [];
    assert.ok(search !== undefined && search.found > 0 && search.briefs === 1 && search.leftOut.left === 0 && search.leftOut.named >= 2, JSON.stringify(search));
});
