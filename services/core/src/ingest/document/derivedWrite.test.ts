// The masking port a stage binds on the masker's channel (derivedWrite.ts), on a channel double that answers as derived.mask does: each
// text masked, with the keys of the names it keeps in clear; and the source a stage weighs before its model, in public counts alone.
// Every value is invented; nothing is reached.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tier3Tag } from '../../../../../packages/gbtag/src/index.ts';
import {
    MAX_CONTENT_UNITS, MAX_DICTIONARY_PIECES, MAX_DICTIONARY_PIECE_BYTES, MAX_SOURCE_UNITS, MAX_SOURCE_WRITES, VETOES_CARRIED_MOST, bodyBytesOf, type DerivedMaskAnswer,
    type DerivedMaskRequest, type MaskerRefusal, UNSET_PROFILE,
} from '../../../../../packages/masker-wire/src/index.ts';
import { MaskerRefused } from '../../masker/channel.ts';
import { refusalAnswer } from '../../masker/refusals.ts';
import type { DerivedMaterial } from '../../repositories/documentStages.ts';
import { KNOWN_IDENTITIES_BOUND } from '../../repositories/sealedIngestFacts.ts';
import { GBC_FIXED_BYTES } from '../../schema/masking-registry.ts';
import { STAGE_CALL_OTHERS_BYTES, derivedMasker, withinSourceBudget } from './derivedWrite.ts';
import { DerivedPastBounds } from './types.ts';
import { PROFILE_VERSION_MOST, SWITCHABLE_CATEGORIES } from '../../../../../packages/masker-wire/src/index.ts';

const NAME = 'TEST Velmira Norquell';
const EK = `ek1_${'1'.repeat(64)}`;
const PK = `ec1_${'2'.repeat(64)}`;
const SOURCE_NS = 'a1'.repeat(8);
const MATERIAL: DerivedMaterial = {
    currentEpoch: 0, roots: [], epochKeys: [], sourceKeys: [], known: [], vetoes: { pairs: [], past: false }, registryGeneration: 0, profile: UNSET_PROFILE,
    writes: new Map([[SOURCE_NS, { ns: SOURCE_NS, memoryId: 'TEST_source', space: 'TEST_space', pieces: [], sources: [] }]]),
};

/** derived.mask as a double: a text that holds the name keeps it, with its keys; a list of identifiers holding it says so, with its key. */
const channel = {
    async derivedMask(request: DerivedMaskRequest): Promise<DerivedMaskAnswer> {
        return {
            derived: request.derived.map((d) => ('text' in d
                ? { masked: d.text, erasureKeys: d.text.includes(NAME) ? [EK] : [], pieceKeys: d.text.includes(NAME) ? [PK] : [], vocabulary: { entries: [], ids: [] }, keptEntries: [] }
                : { identifiers: d.identifiers.map((i) => ({ holdsMasked: false, holdsClear: i.includes('norquell') })), erasureKeys: d.identifiers.some((i) => i.includes('norquell')) ? [EK] : [], pieceKeys: [], vocabulary: { entries: [], ids: [] }, keptEntries: [] })),
            namespace: 'd1'.repeat(8), anchors: [], identities: [], tier3Tags: [], dictionary: [], values: [], epoch: 0, maskedBy: 'TEST',
            provenance: { call: request.call, sources: [] }, redactedLarge: 0,
        };
    },
};

// @lesson -- red with each result rebuilt of its text alone (derivedWrite.ts, the port's results): the keys derived.mask hands back for
// the text that keeps the name in clear, and for the list of identifiers holding it, are dropped before any row can store them.
test('each derived text\'s keys, as derived.mask hands them back, reach the port\'s results: a prose text that keeps a name in clear, and a list of identifiers', async () => {
    const port = derivedMasker(channel, { projectId: 'TEST_project', clusterId: 'TEST_space' }, MATERIAL, new AbortController().signal, async () => ({}));
    const { results } = await port('TEST_family', 'TEST_call', [{ text: `${NAME} TEST signed.` }, { text: 'TEST A note.' }, { identifiers: ['test_norquell_note', 'note'] }],
        { texts: [`${NAME} TEST signed a note.`], writes: [SOURCE_NS], macs: [[]] });
    assert.deepEqual(results, [
        { masked: `${NAME} TEST signed.`, erasureKeys: [EK], pieceKeys: [PK], vocabulary: [], kept: [] },
        { masked: 'TEST A note.', erasureKeys: [], pieceKeys: [], vocabulary: [], kept: [] },
        { identifiers: [{ holdsMasked: false, holdsClear: true }, { holdsMasked: false, holdsClear: false }], erasureKeys: [EK], pieceKeys: [], vocabulary: [], kept: [] },
    ], 'the second, the control: a text that keeps no name has no key');
});

// @lesson -- red with the request built without the material's generation (derivedWrite.ts, the port's request): no call names the
// generation its material was read at, the one a derived write's stamp names as the registry it is masked against.
test('every derived masking names the registry\'s generation its stage\'s material was read at: a brief, a type proposal, each records write', async () => {
    const asked: DerivedMaskRequest[] = [];
    const recording = { derivedMask: async (request: DerivedMaskRequest) => { asked.push(request); return channel.derivedMask(request); } };
    const portAt = (registryGeneration: number) => derivedMasker(recording, { projectId: 'TEST_project', clusterId: 'TEST_space' }, { ...MATERIAL, registryGeneration },
        new AbortController().signal, async () => ({}));
    const [seven, twelve] = [portAt(7), portAt(12)];
    const source = { texts: ['TEST A note.'], writes: [SOURCE_NS], macs: [[]] };
    await seven('TEST_brief', 'TEST_brief_call', [{ text: 'TEST A brief.' }], source);
    await seven('TEST_type', 'TEST_schema_call', [{ identifiers: ['test_note'] }, { text: 'TEST A kind of note.' }], source);
    await seven('TEST_records_0', 'TEST_records_call', [{ text: 'TEST A record.' }], source);
    await seven('TEST_records_1', 'TEST_records_call', [{ text: 'TEST Another record.' }], source);
    await twelve('TEST_records_2', 'TEST_records_call', [{ text: 'TEST A record of another read.' }], source);
    assert.deepEqual(asked.map((request) => [request.call, request.registryGeneration]), [
        ['TEST_brief_call', 7], ['TEST_schema_call', 7], ['TEST_records_call', 7], ['TEST_records_call', 7], ['TEST_records_call', 12],
    ], 'the last, the control: another material\'s, its own');
});

// @lesson -- red with the masker's refusals handed on as they come (derivedWrite.ts, the port's catch): a write refused past a bound a
// smaller one may hold is a MaskerRefused the records step throws as any other, where it would send its texts in smaller writes.
test('a write the masker refuses past a bound a smaller write may hold is the port\'s DerivedPastBounds, its refusal named; any other refusal passes as it came', async () => {
    const refusing = (refusal: MaskerRefusal) => derivedMasker({ derivedMask: async () => { throw new MaskerRefused(refusal); } },
        { projectId: 'TEST_project', clusterId: 'TEST_space' }, MATERIAL, new AbortController().signal, async () => ({}));
    const call = (refusal: MaskerRefusal) => refusing(refusal)('TEST_family', 'TEST_call', [{ text: 'TEST A note.' }], { texts: [], writes: [SOURCE_NS], macs: [] });
    for (const refusal of ['content_too_long', 'content_too_complex', 'too_many_identities', 'dictionary_too_large', 'answer_too_large'] as const) {
        await assert.rejects(call(refusal), (error: unknown) => error instanceof DerivedPastBounds && error.refusal === refusal && error.cause instanceof MaskerRefused, refusal);
    }
    for (const refusal of ['source_too_large', 'masker_busy', 'material_scope_mismatch'] as const) {
        await assert.rejects(call(refusal), (error: unknown) => error instanceof MaskerRefused && error.refusal === refusal, `${refusal}, as it came`);
    }
});

test('@lesson the port hands on the Tier 3 marks of derived.mask\'s answer: each tag of the write\'s own the masker marked a person\'s, and no other', async () => {
    const [born, paid] = [tier3Tag('DOB', 'd1'.repeat(8), 1), tier3Tag('AMOUNT', 'd1'.repeat(8), 2)];
    const marking = (tier3Tags: DerivedMaskAnswer['tier3Tags']) => derivedMasker({ derivedMask: async (request: DerivedMaskRequest) => ({ ...await channel.derivedMask(request), tier3Tags }) },
        { projectId: 'TEST_project', clusterId: 'TEST_space' }, MATERIAL, new AbortController().signal, async () => ({}));
    const call = (tier3Tags: DerivedMaskAnswer['tier3Tags']) => marking(tier3Tags)('TEST_family', 'TEST_call', [{ text: `TEST Born on ${born}, paid ${paid}.` }],
        { texts: ['TEST A note.'], writes: [SOURCE_NS], macs: [[]] });
    assert.deepEqual((await call([{ tag: born, personal: true }, { tag: paid, personal: false }])).write.personal, [born]);
    assert.deepEqual((await call([{ tag: born, personal: false }, { tag: paid, personal: false }])).write.personal, [], 'the control: no mark a person\'s, none');
});

test('@lesson the port hands on each derived text\'s vocabulary as derived.mask answered it, its entries in their order, its ids left to the rows\' tags', async () => {
    const entries = (n: number) => [`1TEST${String(n).padStart(16, 'a')}`, `2TEST${String(n).padStart(16, 'b')}`];
    const answering = derivedMasker({
        derivedMask: async (request: DerivedMaskRequest) => {
            const answer = await channel.derivedMask(request);
            return { ...answer, derived: answer.derived.map((d, i) => ({ ...d, vocabulary: { entries: entries(i), ids: ['0123456789abcdef'] }, keptEntries: [] })) };
        },
    }, { projectId: 'TEST_project', clusterId: 'TEST_space' }, MATERIAL, new AbortController().signal, async () => ({}));
    const { results } = await answering('TEST_family', 'TEST_call', [{ text: 'TEST A note.' }, { identifiers: ['test_note'] }], { texts: ['TEST A note.'], writes: [SOURCE_NS], macs: [[]] });
    assert.deepEqual(results.map((r) => r.vocabulary), [entries(0), entries(1)]);
});

// @lesson -- red with the sources sent with no MAC, or every text with one list (derivedWrite.ts, macsOf): derived.mask refuses every
// stage's call, or authenticates a passage by another page's entries.
test('@lesson the port sends each source text\'s MAC as its unit\'s entries: each unit\'s list once, each text naming its own, in the texts\' order', async () => {
    const asked: DerivedMaskRequest[] = [];
    const recording = { derivedMask: async (request: DerivedMaskRequest) => { asked.push(request); return channel.derivedMask(request); } };
    const port = derivedMasker(recording, { projectId: 'TEST_project', clusterId: 'TEST_space' }, MATERIAL, new AbortController().signal, async () => ({}));
    const [page1, page2, brief] = [['1TESTaaaaaaaaaaaaaaaa'], ['1TESTbbbbbbbbbbbbbbbb', '2TESTbbbbbbbbbbbbbbbb'], ['3TESTcccccccccccccccc']];
    await port('TEST_family', 'TEST_call', [{ text: 'TEST A record.' }], {
        texts: ['TEST passage one.', 'TEST passage two.', 'TEST page two.', 'TEST leaf one.', 'TEST leaf two.'], writes: [SOURCE_NS],
        macs: [page1, page1, page2, brief, brief],
    });
    const { macs, macOf } = asked[0]!.source;
    assert.deepEqual(macOf.map((at) => macs[at]), [page1, page1, page2, brief, brief]);
    assert.equal(macs.length, 3, 'each unit\'s list once');
});

// @lesson -- red with the refusal read as a bound a smaller write may pass, or as the masker unavailable: a stage would send its texts
// again in halves, or wait for a masker that refuses the same source every time, where its source is a defect of the core's.
test('@lesson a source derived.mask finds unauthentic is a defect of the core\'s: the port hands the refusal on as it came, and the refusal\'s map answers it as one', async () => {
    const refusing = derivedMasker({ derivedMask: async () => { throw new MaskerRefused('source_unauthentic'); } },
        { projectId: 'TEST_project', clusterId: 'TEST_space' }, MATERIAL, new AbortController().signal, async () => ({}));
    await assert.rejects(refusing('TEST_family', 'TEST_call', [{ text: 'TEST A note.' }], { texts: ['TEST A note.'], writes: [SOURCE_NS], macs: [[]] }),
        (error: unknown) => error instanceof MaskerRefused && error.refusal === 'source_unauthentic');
    assert.deepEqual(refusalAnswer('source_unauthentic'), { kind: 'defect' });
});

// @lesson -- red with a stage's source weighed by its writes' dictionaries at the store's most whatever their shapes (withinSourceBudget): a
// brief or a section over a document of a few ordinary pages is unread, every page's dictionary counted at MAX_DICTIONARY_PIECES pieces;
// and red with its writes weighed up to the masker's: a write saved naming MAX_SOURCE_WRITES is one no later call can carry beside its own.
test('@lesson a stage weighs its derived write\'s source in public counts alone, as an agent\'s search packs one: each write\'s dictionary as stored, two maps under the same tags alike; MAX_SOURCE_WRITES - 1 pages within and one more past, the units at the masker\'s bound within and one more past; writes of the store\'s most past the body', () => {
    const namespaces = Array.from({ length: MAX_SOURCE_WRITES + 1 }, (_, i) => (i + 1).toString(16).padStart(16, '0'));
    const material = (bytes: number, pieces: number, letter = 'A'): DerivedMaterial => ({
        ...MATERIAL, writes: new Map(namespaces.map((ns) => [ns, { ns, memoryId: 'f'.repeat(32), space: 'TEST_space', pieces: Array<string>(pieces).fill(letter.repeat(Math.ceil((bytes * 4) / 3))), sources: [] }])),
    });
    // Pages of two pieces, the values of one map and of another under the same tags: the same pieces' lengths, the shapes' alone.
    const [one, other] = [material(MAX_DICTIONARY_PIECE_BYTES, 2, 'A'), material(MAX_DICTIONARY_PIECE_BYTES, 2, 'Z')];
    const source = (writes: number, units = 20) => ({ texts: ['x'.repeat(units)], writes: namespaces.slice(0, writes), macs: [['2TESTentry']] });
    for (const [writes, units, within] of [[MAX_SOURCE_WRITES - 1, 20, true], [MAX_SOURCE_WRITES, 20, false], [8, MAX_SOURCE_UNITS, true], [8, MAX_SOURCE_UNITS + 1, false]] as const) {
        assert.deepEqual([withinSourceBudget(one, source(writes, units)), withinSourceBudget(other, source(writes, units))], [within, within], `${writes} writes, ${units} units`);
    }
    // The store's most a write: as many as the call's body holds of them, weighed as they are.
    const most = material(MAX_DICTIONARY_PIECE_BYTES, MAX_DICTIONARY_PIECES);
    assert.deepEqual([withinSourceBudget(most, source(8)), withinSourceBudget(most, source(16))], [true, false], 'eight of the store\'s most within the body, sixteen past it');
    // A write named twice is one write, as the port sends it.
    assert.equal(withinSourceBudget(one, { ...source(MAX_SOURCE_WRITES), writes: [...namespaces.slice(0, MAX_SOURCE_WRITES - 1), namespaces[0]!] }), true, 'a write named twice counted once');
});

// @lesson -- red with the writes a source's derived writes name added after its own, as many as the call still holds (derivedWrite.ts,
// sourceWrites): a stage reads a section whose call leaves its brief's page out, and a form of a name only that page holds splits from it.
test('@lesson a stage weighs a source with every write its derived writes name, and the port sends each of them once and saves the write naming them all: a brief and its page within MAX_SOURCE_WRITES - 1 together, past it with one page more though its own writes hold', async () => {
    const [page, brief, unread] = ['b1'.repeat(8), 'b2'.repeat(8), 'b3'.repeat(8)];
    const own = Array.from({ length: MAX_SOURCE_WRITES - 1 }, (_, i) => (i + 1).toString(16).padStart(16, '0'));
    const writeOf = (ns: string, sources: readonly string[] = []) => [ns, { ns, memoryId: 'f'.repeat(32), space: 'TEST_space', pieces: ['AAAA'], sources }] as const;
    const material: DerivedMaterial = { ...MATERIAL, writes: new Map([writeOf(SOURCE_NS), writeOf(page), writeOf(brief, [page, unread, SOURCE_NS]), ...own.map((ns) => writeOf(ns))]) };
    const sent: DerivedMaskRequest[] = [];
    const port = derivedMasker({ derivedMask: async (request: DerivedMaskRequest) => { sent.push(request); return channel.derivedMask(request); } },
        { projectId: 'TEST_project', clusterId: 'TEST_space' }, material, new AbortController().signal, async () => ({}));
    const { write } = await port('TEST_family', 'TEST_call', [{ text: 'TEST A note.' }], { texts: ['TEST A note.'], writes: [SOURCE_NS, brief, SOURCE_NS], macs: [[]] });
    assert.deepEqual(sent[0]!.source.writes.map((w) => w.namespace), [SOURCE_NS, brief, page], 'its own, then the page the brief names; a write the stage did not read, none');
    assert.deepEqual(write.sources, [SOURCE_NS, brief, page]);
    // A section of pages and the brief: at MAX_SOURCE_WRITES - 1 with the brief's page, within and sent whole; one page more, past.
    const section = (pages: number) => ({ texts: ['TEST A note.'], writes: [SOURCE_NS, ...own.slice(0, pages), brief], macs: [[]] });
    assert.deepEqual([withinSourceBudget(material, section(MAX_SOURCE_WRITES - 4)), withinSourceBudget(material, section(MAX_SOURCE_WRITES - 3))], [true, false]);
    const full = await port('TEST_family', 'TEST_call', [{ text: 'TEST A note.' }], section(MAX_SOURCE_WRITES - 4));
    assert.deepEqual([sent[1]!.source.writes.length, full.write.sources], [MAX_SOURCE_WRITES - 1, [SOURCE_NS, ...own.slice(0, MAX_SOURCE_WRITES - 4), brief, page]]);
});

test('a stage\'s call holds beside its source no more than STAGE_CALL_OTHERS_BYTES: its derived texts and its context at MAX_CONTENT_UNITS each, escaped at their longest, KNOWN_IDENTITIES_BOUND known names, VETOES_CARRIED_MOST vetoes, its wraps and its ids', () => {
    const escaped = '\u0001'.repeat(MAX_CONTENT_UNITS);
    const wrap = (space: string | null, counter: number) => ({ purpose: 2 as const, space, counter, kid: 'k'.repeat(64), blob: 'B'.repeat(512) });
    const call: DerivedMaskRequest = {
        workspace: 'p'.repeat(115), space: 's'.repeat(128), currentEpoch: 2 ** 31 - 1, family: 'f'.repeat(32), roots: Array.from({ length: 16 }, (_, i) => wrap(null, i)),
        epochKeys: Array.from({ length: 16 }, (_, i) => wrap('s'.repeat(128), i)), sourceKeys: Array.from({ length: 4 * MAX_SOURCE_WRITES }, (_, i) => wrap('s'.repeat(128), i)),
        knownIdentities: Array.from({ length: KNOWN_IDENTITIES_BOUND }, (_, i) => ({ id: i.toString(16).padStart(16, '0'), type: 'ORGANIZATION' as const })),
        vetoes: { pairs: Array.from({ length: VETOES_CARRIED_MOST }, (_, i) => [i.toString(16).padStart(16, '0'), (i + VETOES_CARRIED_MOST).toString(16).padStart(16, '0')] as const), past: false },
        registryGeneration: 2 ** 31 - 1, profile: { version: PROFILE_VERSION_MOST, off: SWITCHABLE_CATEGORIES }, call: `extract.records:${'d'.repeat(64)}`,
        source: { texts: [], writes: [], context: escaped, macs: [], macOf: [] }, derived: [{ text: escaped }, { identifiers: [escaped] }],
    };
    assert.ok(bodyBytesOf(call) <= STAGE_CALL_OTHERS_BYTES, `${bodyBytesOf(call)} bytes`);
});
