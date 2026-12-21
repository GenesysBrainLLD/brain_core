// What a model writes where a tag could stand, on the path that stores it: documents through the client's sealing, the real boundary, the
// masker's server on mTLS and the worker, the models of a version's later stages -- the brief's and each section's records' -- writing into
// every text the stage stores the tags of the version's own source, the tags of the document before it, invented ones, tags copied wrong
// and a lone escape, each section's source read off what its model read, never off what the stage stored. Every generated text goes through
// derived.mask, which alone decides each: a tag the source shows, or a person's or an organisation's the registry knows, stays a tag; any
// other, and a tag copied wrong, is written REDACTED; any other bracket is a literal. The core stores its answer as it stands, a source
// for the stage after it and for an answer; and a text changed outside the masker is refused as one.
// On the NER's double; the stages' models a double of the suite's. The world is testing/world.ts. Needs a server.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { envelopeProof, generateReplyKey } from '../../packages/client/src/index.ts';
import { BRACKET_ESCAPE_PAIRS, ESCAPE, REDACTED, escapeAt, escapeLiterals, parseTags, tagAt } from '../../packages/gbtag/src/index.ts';
import type { DerivedMaskAnswer } from '../../packages/masker-wire/src/index.ts';
import { answerWritten, callWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { providerDouble, CACHE_ON_NO_FAST, TEST_LINEUP, type Attempt } from '../../packages/model-client/src/testing/transport.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { BRIEF_CALLER } from '../../services/core/src/ingest/document/brief.ts';
import { textsOf } from '../../services/core/src/ingest/document/derived.ts';
import { RECORDS_CALLER } from '../../services/core/src/ingest/document/records.ts';
import { SCHEMA_CALLER } from '../../services/core/src/ingest/document/schemaStep.ts';
import { STAGE_BRIEF, STAGE_RECORD, stageAnswer } from '../../services/core/src/ingest/document/testing/stageAnswers.ts';
import { MaskerRefused } from '../../services/core/src/masker/channel.ts';
import { authenticated, derivedMask } from '../../services/masker/src/calls/derivedMask.ts';
import { ingestMask } from '../../services/masker/src/calls/ingestMask.ts';
import { createSessions } from '../../services/masker/src/calls/sessions.ts';
import { MEMORY_ID, SPACE as MASKED_SPACE, WORKSPACE, random, sealedWorld as maskerWorld } from '../../services/masker/src/calls/testing/world.ts';
import { createTurns } from '../../services/masker/src/calls/turns.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { maskedTextEntries } from '../../services/masker/src/tags/vocabulary.ts';
import { PROJECT, SEARCH_TARGET, SPACE, sealedWorld } from './testing/world.ts';
import { UNSET_PROFILE } from '../../packages/masker-wire/src/index.ts';

const WAITS = { timeout: 120_000 };
/** The names the suite's documents hold, as the NER's double reads them. */
const NAMES = [{ surface: 'Zorabel Nuvvik', category: 'person' as const }, { surface: 'Vantoria Holdings', category: 'organization' as const }];
const DOCUMENTS = ['pdf_5a5a5a5a5a5a5a5a', 'pdf_6b6b6b6b6b6b6b6b'];
const INVENTED = ['[PERSON_ffffffffffffffff]', '[AMOUNT_1]', '[ADDRESS_1:comment]'];
const tagsIn = (text: string) => parseTags(text).map((tag) => text.slice(tag.start, tag.end));
const tier12 = (tag: string) => !/^\[(AMOUNT|ADDRESS|DOB)_/.test(tag);
/**
 * The passages' texts a call's prompt shows: a section's each in its block (records.ts, recordsPrompt), the document's pages after its
 * heading (brief.ts, briefPrompt); never the rules' examples of a tag the prompt shows before them.
 */
const shownIn = (prompt: string) => [
    ...[...prompt.matchAll(/<passage ordinal="\d+"[^>]*>\n([\s\S]*?)\n<\/passage>/g)].map((m) => m[1]!),
    /THE DOCUMENT, its pages in order[^\n]*\n([\s\S]*?)\n\nAnswer with one JSON object/.exec(prompt)?.[1] ?? '',
].join('\n');

test('a model\'s tags through the stages, in every text a record and a brief store: its source\'s stay tags, and a name\'s the registry knows; another write\'s value, an invented tag and a form outside the strict grammar REDACTED, a lone escape a bracket -- never a tag nothing vouches for', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: { names: NAMES } });
    const session = await world.signIn();
    // The models: each strict tag of what they read, the tags the records' calls read before, and inventions, in every text.
    const read: string[][] = [];
    const wrote = (own: readonly string[], before: readonly string[]) => `own ${own.join(' ')} | before ${before.join(' ')} | invented ${INVENTED.join(' ')} | alone ⟦`;
    const models = providerDouble((sent: Attempt) => {
        const own = [...new Set(tagsIn(shownIn(sent.prompt)))];
        if (sent.caller.startsWith(RECORDS_CALLER)) {
            const before = [...new Set(read.flat())].filter((tag) => !own.includes(tag));
            read.push(own);
            const text = wrote(own, before);
            const ordinal = Number(/<passage ordinal="(\d+)"/.exec(sent.prompt)?.[1] ?? 1);
            return { text: JSON.stringify({ records: [{
                ...STAGE_RECORD, passage: ordinal, statement: text,
                fields: { ...STAGE_RECORD.fields, name: text, location: text, outcome: text, participants: [...own, ...before, ...INVENTED] },
                // A role within its bound (records.ts, MAX_ROLE): the source's names, the inventions and the escape.
                participants: own.filter(tier12).map((tag) => ({ tag, role: wrote(own.filter(tier12), []), from: null, to: null })),
            }], passages: [] }) };
        }
        if (sent.caller.startsWith(BRIEF_CALLER)) return { text: JSON.stringify({ ...STAGE_BRIEF, summary: wrote(own, []) }) };
        return stageAnswer(sent.caller);
    });
    const worker = await world.worker(t, { concurrency: 1, models: { transport: models, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    const page = (sourceDoc: string) => ({ sourceDoc, pageNumber: '1', docType: 'pdf' });
    assert.equal((await world.ingest(session, 'Met Zorabel Nuvvik, who paid $1,234.56 on 3 March.', { provenance: page(DOCUMENTS[0]!) })).status, 202);
    await worker.ended(3);
    world.h.clock.advance(1);
    assert.equal((await world.ingest(session, 'Vantoria Holdings paid $99.00 the next day.', { provenance: page(DOCUMENTS[1]!) })).status, 202);
    await worker.ended(6);
    assert.deepEqual(worker.endings.map((e) => e.state), Array.from({ length: 6 }, () => 'succeeded'), JSON.stringify(worker.endings));
    assert.equal(read.length, 2, 'one records\' call a version, its one section');
    type Row = { source_doc: string; memory_id: string; content: string; extracted_fields: Record<string, unknown>; tags: string[]; entity_anchors: string[] };
    const rows = await world.h.scratch.sql<Row[]>`SELECT d.source_doc, m.memory_id, m.content, m.extracted_fields, m.tags, m.entity_anchors
        FROM core.memories m JOIN core.documents d ON d.project_id = m.project_id AND d.document_id = m.document_id ORDER BY d.source_doc`;
    assert.deepEqual(rows.map((r) => r.source_doc), DOCUMENTS);
    const roles = await world.h.scratch.sql<Array<{ memory_id: string; role: string }>>`SELECT memory_id, role FROM core.record_participants WHERE role <> 'participants'`;
    const briefs = await world.h.scratch.sql<Array<{ source_doc: string; summary: string }>>`SELECT source_doc, brief ->> 'summary' AS summary FROM core.documents ORDER BY source_doc`;
    for (const [i, row] of rows.entries()) {
        // The source, off what the version's model read: its passages' tags, a Tier 3 tag of its page's write's namespace among them.
        const own = read[i] as string[];
        assert.ok(own.some((tag) => !tier12(tag)) && own.some(tier12), `${row.source_doc}: a source of tags and of Tier 3, the positive control`);
        // What vouches for a tag: the source; and the registry, for a name's -- a person's or an organisation's another document showed.
        const known = new Set([...own, ...read.slice(0, i).flat().filter(tier12)]);
        const foreign = read.slice(0, i).flat().filter((tag) => !tier12(tag));
        const texts: Record<string, string> = {
            statement: row.content, name: String(row.extracted_fields.name), location: String(row.extracted_fields.location), outcome: String(row.extracted_fields.outcome),
            participants: JSON.stringify(row.extracted_fields.participants), role: roles.find((r) => r.memory_id === row.memory_id)?.role ?? '',
        };
        for (const [field, text] of Object.entries(texts)) {
            for (const tag of tagsIn(text)) assert.ok(known.has(tag), `${row.source_doc}, ${field}: ${tag} is no tag of its source nor one the registry knows, and is stored as one`);
            for (const tag of field === 'role' ? own.filter(tier12) : own) assert.ok(text.includes(tag), `${row.source_doc}, ${field}: its source's ${tag} kept a tag`);
            for (const tag of foreign) assert.ok(!text.includes(tag), `${row.source_doc}, ${field}: another write's value ${tag} kept`);
            assert.ok(!text.includes(INVENTED[0]!) && text.includes('[REDACTED]'), `${row.source_doc}, ${field}: an invented tag REDACTED`);
            for (const form of INVENTED.slice(1)) {
                assert.ok(!text.includes(form.slice(1)), `${row.source_doc}, ${field}: ${form}, a tag form outside the strict grammar, written REDACTED`);
            }
        }
        for (const field of ['statement', 'name', 'location', 'outcome', 'role'] as const) assert.ok(texts[field]!.endsWith('alone ['), `${row.source_doc}, ${field}: a lone escape, a bracket and no tag`);
        // The row's handles are its texts': every strict Tier 1 and 2 tag its texts name, once.
        const named = [...new Set(Object.values(texts).flatMap(tagsIn).filter(tier12))].sort();
        assert.deepEqual([[...row.tags].sort(), [...row.entity_anchors].sort()], [named, named], `${row.source_doc}: its tags`);
        // The brief, of the same source: its tags kept, every other REDACTED or a literal.
        const summary = briefs[i]!.summary;
        for (const tag of tagsIn(summary)) assert.ok(own.includes(tag), `${row.source_doc}, the brief: ${tag} stored as a tag`);
        for (const tag of own) assert.ok(summary.includes(tag), `${row.source_doc}, the brief: its source's ${tag} kept a tag`);
    }
    // The second version's records read the first's tags as another document's: its person's a tag the registry knows, its value REDACTED.
    const before = (read[0] as string[]).filter((tag) => !(read[1] as string[]).includes(tag));
    assert.ok(before.some(tier12) && before.some((tag) => !tier12(tag)), JSON.stringify(read));
});

/**
 * What a model writes where a tag could stand, each beside words no other text of its row holds, and what the masker answers: a bracket no tag
 * copied wrong begins, a person's name after one; a tag copied wrong, its end dropped or its bracket another; a value of another write.
 */
const bracketed = (person: string, foreign: string): ReadonlyArray<readonly [written: string, answered: string]> => [
    ['Ledger [LEDGER_7 torn', `Ledger ${ESCAPE}LEDGER_7 torn`], ['see [NOTE_Zorabel Nuvvik] quoined', `see ${ESCAPE}NOTE_${person}] quoined`],
    ['wax [PERSON_12] quilted', `wax ${REDACTED} quilted`], ['cut [PERSON_3f1a9c2e7b6d5a4c pleached', `cut ${REDACTED} pleached`],
    ['a ［AMOUNT_1］ brindled', `a ${REDACTED} brindled`], [`the fee of ${foreign} tessellated`, `the fee of ${REDACTED} tessellated`],
];

// @lesson -- red with a text of a brief or a record changed once the masker answered it (services/core/src/ingest/document/brief.ts, `masked`;
// records.ts, shape's `m`): no entry of its unit vouches for the words beside the change, and the masker refuses the version's third stage,
// or the answer that reads the record, its source, source_unauthentic.
test('@lesson each text a brief, a type and a record store is the masker\'s answer to the character, whatever bracket, tag copied wrong or value of another write its model wrote, and a source as it stands: its version\'s stages commit, no masking more, and an answer reads the brief and the record; a text changed outside the masker is refused as a source, the next stage\'s and an answer\'s, source_unauthentic', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: { names: NAMES } });
    const session = await world.signIn();
    const sql = world.h.scratch.sql;
    let foreign = '[AMOUNT_ffffffffffffffff_1]';
    const models = providerDouble((sent: Attempt) => {
        const written = bracketed('', foreign).map(([text]) => text);
        if (sent.caller.startsWith(BRIEF_CALLER)) return { text: JSON.stringify({ ...STAGE_BRIEF, sections: written }) };
        if (sent.caller.startsWith(SCHEMA_CALLER)) {
            return { text: JSON.stringify({ use: ['event'], create: [{
                name: 'kept_note', standard: null, description: 'A note kept in a [BOOK_7 of notes.', fields: [{ name: 'ledger', type: 'string', description: 'The [BOOK_8 it is kept in.' }],
                succession: 'each', subject: [], unit_key: [], reference: null, personal_values: [], period: null,
            }] }) };
        }
        const person = tagsIn(shownIn(sent.prompt)).find((tag) => tag.startsWith('[PERSON_'));
        return { text: JSON.stringify({ records: [{
            ...STAGE_RECORD, passage: Number(/<passage ordinal="(\d+)"/.exec(sent.prompt)?.[1] ?? 1), statement: 'They met at the [DOOR_2 lintel.',
            fields: { ...STAGE_RECORD.fields, participants: written }, event: { from: null, to: null, label: 'the day of [RITE_4 censer' },
            participants: person === undefined ? [] : [{ tag: person, role: 'guest of the [HALL_3 sconce', from: null, to: null }],
        }], passages: [] }) };
    });
    // derived.mask as the worker asks it: each call, its answer or its refusal; `changing`, a brief's answer changed on its way to the stage.
    let asked: Array<{ readonly call: string; readonly masked: readonly string[]; readonly refusal?: string }> = [];
    let changing = false;
    const masker = { ...world.channel, derivedMask: async (...args: Parameters<typeof world.channel.derivedMask>): Promise<DerivedMaskAnswer> => {
        const call = args[0].call.slice(0, args[0].call.indexOf('_') + 1);
        const answer = await world.channel.derivedMask(...args).catch((error: unknown) => {
            asked.push({ call, masked: [], refusal: error instanceof MaskerRefused ? error.refusal : String(error) });
            throw error;
        });
        asked.push({ call, masked: answer.derived.flatMap((d) => ('masked' in d ? [d.masked] : [])) });
        return !changing || call !== BRIEF_CALLER ? answer : { ...answer, derived: answer.derived.map((d) => ('masked' in d ? { ...d, masked: d.masked.replace('torn', 'shorn') } : d)) };
    } };
    const worker = await world.worker(t, { concurrency: 1, masker, models: { transport: models, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    /** A document of one page through its version's three stages: how each ended, and what each asked the masker, in order. */
    const stagesOf = async (sourceDoc: string, content: string) => {
        const before = worker.endings.length;
        asked = [];
        assert.equal((await world.ingest(session, content, { provenance: { sourceDoc, pageNumber: '1', docType: 'pdf' } })).status, 202);
        await worker.ended(before + 3);
        world.h.clock.advance(1);
        return { states: worker.endings.slice(before).map((e) => e.state), calls: asked.map((one) => one.call), answered: new Set(asked.flatMap((one) => one.masked)), refusals: asked.flatMap((one) => one.refusal ?? []) };
    };
    const COMMITTED = ['succeeded', 'succeeded', 'succeeded'];
    const first = await stagesOf(DOCUMENTS[0]!, 'Vantoria Holdings paid $1,234.56 on 3 March.');
    assert.deepEqual([first.states, first.calls], [COMMITTED, [BRIEF_CALLER, SCHEMA_CALLER, RECORDS_CALLER]], 'a masking of its brief, its type and its section\'s records, each past the first reading the brief');
    const [type] = await sql<Array<{ description: string; ledger: string }>>`SELECT description, fields -> 0 ->> 'description' AS ledger FROM core.record_types WHERE type_name = 'kept_note'`;
    assert.deepEqual(type, { description: `A note kept in a ${ESCAPE}BOOK_7 of notes.`, ledger: `The ${ESCAPE}BOOK_8 it is kept in.` });
    assert.ok(Object.values(type!).every((text) => first.answered.has(text)), 'the type\'s texts, as the masker answered them');
    // The second document's model writes the first's amount, a value of another write.
    const [page] = await sql<Array<{ text: string }>>`SELECT text FROM core.passages`;
    foreign = tagsIn(page!.text).find((tag) => tag.startsWith('[AMOUNT_'))!;
    const second = await stagesOf(DOCUMENTS[1]!, 'Met Zorabel Nuvvik, who paid $99.00 the next day.');
    assert.deepEqual([second.states, second.calls], [COMMITTED, [BRIEF_CALLER, RECORDS_CALLER]], 'its type the first\'s, joined by its name');
    const [document] = await sql<Array<{ brief: { sections: string[] }; person: string }>>`SELECT d.brief, p.tags[1] AS person FROM core.documents d
        JOIN core.passages p ON p.project_id = d.project_id AND p.document_id = d.document_id WHERE d.source_doc = ${DOCUMENTS[1]!}`;
    const [record] = await sql<Array<{ statement: string; fields: { participants: string[] }; label: string; role: string }>>`SELECT m.content AS statement, m.extracted_fields AS fields,
        m.event_period_label AS label, (SELECT r.role FROM core.record_participants r WHERE r.memory_id = m.memory_id AND r.ordinal = 1) AS role
        FROM core.memories m JOIN core.documents d ON d.document_id = m.document_id WHERE d.source_doc = ${DOCUMENTS[1]!}`;
    assert.ok(document !== undefined && record !== undefined, 'its brief and its record written');
    const answers = bracketed(document.person, foreign).map(([, text]) => text);
    assert.deepEqual([document.brief.sections, record.fields.participants], [answers, answers]);
    assert.deepEqual([record.statement, record.role, record.label], [`They met at the ${ESCAPE}DOOR_2 lintel.`, `guest of the ${ESCAPE}HALL_3 sconce`, `the day of ${ESCAPE}RITE_4 censer`]);
    const sourced = [...textsOf(document.brief), { text: record.statement }, ...textsOf(record.fields)].map(({ text }) => text);
    for (const text of [...sourced, record.role, record.label]) assert.ok(second.answered.has(text), `no text the masker answered: ${text}`);

    // An answer whose agent reads the records: the brief and the record among the sources of its last step, each under its unit's entries.
    let sources: readonly string[] = [];
    world.hooks.onCompletion = (request) => { sources = request.source.texts; };
    const ask = async () => {
        let step = 0;
        world.model.script = () => ({ text: JSON.stringify(step++ === 0 ? callWritten('records', { type: 'event' }) : answerWritten('They met.', [1])) });
        const envelope = await world.seal(session.bearer, { question: 'What did Zorabel Nuvvik pay?', spaces: [SPACE], want: 'reason' },
            { operation: 'search', idempotencyKey: undefined, replyKey: (await generateReplyKey()).publicJwk });
        const proof = await envelopeProof(session.key, envelope, { origin: ORIGIN, target: SEARCH_TARGET });
        const answer = await world.post({ bearer: session.bearer, envelope, proof, target: SEARCH_TARGET, idempotencyKey: null });
        return [answer.status, (answer.outcome as { readonly maskerRefusal?: string } | undefined)?.maskerRefusal];
    };
    assert.deepEqual(await ask(), [200, undefined]);
    for (const text of sourced) assert.ok(sources.includes(text), `no source of the answer: ${text}`);

    // The controls: a word changed outside the masker, in the store and back, then on a brief's way to it.
    const change = (from: string, to: string) => sql`UPDATE core.memories SET content = replace(content, ${from}, ${to}) WHERE project_id = ${PROJECT}`;
    await change('lintel', 'jamb');
    assert.deepEqual(await ask(), [503, 'source_unauthentic']);
    await change('jamb', 'lintel');
    assert.deepEqual(await ask(), [200, undefined]);
    changing = true;
    const changed = await stagesOf('pdf_7c7c7c7c7c7c7c7c', 'Vantoria Holdings wrote again.');
    assert.deepEqual([changed.states, changed.calls, changed.refusals], [['succeeded', 'succeeded', 'retried'], [BRIEF_CALLER, RECORDS_CALLER], ['source_unauthentic']]);
});

/** A random generator of its own, so that a text that fails is the same text again. */
function seeded(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
        return state / 2 ** 32;
    };
}

/** The first bracket of a masked text that begins a tag form, read as the escape reads one, and no strict tag: -1 where none does. */
function strayForm(masked: string): number {
    for (let i = 0; i < masked.length;) {
        const escape = escapeAt(masked, i);
        const end = tagAt(masked, i)?.end ?? i + (escape?.length ?? 1);
        if (end === i + 1 && escape === null && escapeLiterals(masked.slice(i)).startsWith(ESCAPE)) return i;
        i = end;
    }
    return -1;
}

// @lesson -- red with a derived text written back without its escape (services/masker/src/pipeline/derived.ts, writeSegment): a bracket of an
// answer begins a tag form the core would store; red with a value kept that no source shows (derived.ts, keeps): one of another write is stored.
test('@lesson what derived.mask answers is fit to store as it stands, over random texts of brackets, tag forms, escapes, names, values and tags: no bracket of it begins a tag form but a strict tag\'s, its every value is its source\'s or its own write\'s, and its entries vouch for each of its words', async () => {
    const world = await maskerWorld();
    const deps = { custody: world.custody, clock: world.clock, ner: nerDouble({ names: NAMES }), random, turns: createTurns(1, 8), sessions: createSessions(world.clock) };
    const signal = new AbortController().signal;
    const content = 'Zorabel Nuvvik signs for Vantoria Holdings. The fee is $48,250.00, due on 4 March 2025.';
    const { answer: source } = await ingestMask(world.maskCall({ envelope: world.envelope({ payload: { memoryId: MEMORY_ID, content } }) }), deps, signal);
    const keys = world.custody.openRoot(WORKSPACE, world.root);
    const { vocabulary, uncounted } = maskedTextEntries(keys, source.masked);
    const asked = (texts: readonly string[]) => derivedMask({
        workspace: WORKSPACE, space: MASKED_SPACE, family: 'fedcba9876543210fedcba9876543210', currentEpoch: world.epoch.counter, roots: [world.root], epochKeys: [world.epoch],
        sourceKeys: [world.epoch], knownIdentities: [], vetoes: { pairs: [], past: false }, registryGeneration: 0, profile: UNSET_PROFILE, call: 'extract.records:7', derived: texts.map((text) => ({ text })),
        source: {
            texts: [source.masked], writes: [{ memoryId: MEMORY_ID, namespace: source.namespace, space: MASKED_SPACE, dictionary: source.dictionary }],
            macs: [[...vocabulary.entries, ...uncounted]], macOf: [0],
        },
    }, deps, signal);
    const next = seeded(20_261_210);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
    const bits = [
        ...BRACKET_ESCAPE_PAIRS.flat(), ESCAPE, ']', '］', '〕', '_', '*', ':', '-', ' ', ' ', ' ', '\n', '7', '12', 'ab', 'torn', '語', String.fromCodePoint(0x200b), String.fromCodePoint(0x301), 'ＬＥＤ_', 'ⓁⒺⒹ_4',
        'LEDGER_7', 'PERSON_', 'person_', 'CARD_*', 'AMOUNT_', '0123456789abcdef', '3F1A9C2E7B6D5A4C', 'Zorabel Nuvvik', 'Vantoria Holdings', '$5,000.00', '4 March 2025', 'a@b.example',
        ...tagsIn(source.masked), REDACTED, '[PERSON_0123456789abcdef]', '[AMOUNT_0123456789abcdef_1]', '[PERSON_12]', '[LEDGER_7 torn', '[PERSON_3f1a9c2e7b6d5a4c signed', '[NOTE_Zorabel Nuvvik',
    ];
    let forms = 0;
    for (let call = 0; call < 60; call++) {
        const texts = Array.from({ length: 20 }, () => Array.from({ length: 1 + Math.floor(next() * 9) }, () => pick(bits)).join(pick(['', '', ' '])));
        const { answer } = await asked(texts);
        answer.derived.forEach((derived, i) => {
            const masked = 'masked' in derived ? derived.masked : '';
            const about = `${JSON.stringify(texts[i])}, answered ${JSON.stringify(masked)}`;
            if (strayForm(texts[i]!) >= 0) forms += 1;
            assert.equal(strayForm(masked), -1, `a bracket that begins a tag form: ${about}`);
            for (const tag of parseTags(masked)) {
                const written = masked.slice(tag.start, tag.end);
                assert.ok(tag.kind !== 'tier3' || tag.namespace === answer.namespace || source.masked.includes(written), `a value neither its source's nor its own write's: ${about}`);
            }
            assert.doesNotThrow(() => authenticated({ texts: [masked], macs: [[...derived.vocabulary.entries, ...derived.keptEntries]], macOf: [0] }, keys), `a word its entries do not vouch for: ${about}`);
        });
    }
    assert.ok(forms > 200, `the control: ${forms} texts hold a tag form as their model wrote them`);
});
