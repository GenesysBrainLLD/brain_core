// The channel's members as the masker reads them, strict (packages/masker-wire): a document's session -- its id of SESSION_ID's grammar,
// the project's erasure mark a count, `last` true where present, no other member --, optional, read only where it stands; the registry's
// generation, a count, and the project's masking profile, of the wire's form, members every masking call names; a question's summary of
// entries and ids within every bound its contract states; a completion's body, and a release's within its summary's bound on the first
// context's list; the bodies of a person's erasure, exactly
// their members, each of its grammar, an identity once; a slice's budget a count a timer can wait; a list's call exactly, its pairs as many as
// its page says; anything else a MalformedCall.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MalformedCall } from '../calls/refusal.ts';
import { identify } from '../tags/identity.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { VOCABULARY_MOST_ENTRIES, VOCABULARY_MOST_IDS, VOCABULARY_MOST_KEYS, VOCABULARY_NAMES_FIRST, vocabularyBytes, vocabularyKeysRoom } from '../../../../packages/gbtag/src/index.ts';
import {
    AGENT_MOST_STEPS, CONTEXT_DOCUMENTS, LISTED_SET, LIST_BODY_MOST_BYTES, LIST_PAIRS_MOST, MASKED_ALWAYS, MASKING_CATEGORIES, MAX_ERASURE_IDENTITIES, NAME_ERASURE_KEYS,
    KEY_VALUES_MOST, PROFILE_VERSION_MOST, SWITCHABLE_CATEGORIES, alone, MAX_TEXT_ENTRIES, shownKey,
} from '../../../../packages/masker-wire/src/index.ts';
import type { IdentityStepRequest } from '../../../../packages/masker-wire/src/identity.ts';
import {
    readCompletion, readCompute, readDerivedMask, readEpochReseal, readErasureForget, readErasureHandles, readErasureKeep, readErasureKeepPart, readErasureOthers, readErasureReseal, readErasureRewrite, readIdentityList, readIdentityStage,
    readIdentityStep, readIngestMask, readQuestionMask, readRelease, readTurnMask,
} from './readers.ts';

/** An entry of the vocabulary's grammar, invented: what a MAC lists, its meaning the masker's alone. */
const ENTRY = '1AbCdEfGhIjKlMnOpQrS_';

const INGEST = {
    envelope: 'e', proof: 'p', roots: [], epochKeys: [], knownIdentities: [], vetoes: { pairs: [], past: false }, registryGeneration: 0, profile: { version: 0, off: [] },
    context: {
        subject: 's', workspace: 'prj_a', spaces: ['space_a'], operation: 'ingest', phase: 'create', sid: 'a'.repeat(64), currentEpoch: 0,
        clientKey: { kty: 'EC', crv: 'P-256', x: 'x', y: 'y' },
    },
};
const DERIVED = {
    workspace: 'prj_a', space: 'space_a', family: '0'.repeat(32), currentEpoch: 0, roots: [], epochKeys: [], sourceKeys: [], knownIdentities: [], vetoes: { pairs: [], past: false },
    registryGeneration: 0, profile: { version: 0, off: [] }, call: 'brief:1', source: { texts: ['A text.'], writes: [], macs: [[ENTRY]], macOf: [0] }, derived: [{ text: 'A brief.' }],
};
const SESSION = { id: '0123456789abcdef0123456789abcdef', erasureMark: 3 };

test('@lesson a session is read where it stands, and nothing where it does not; a registry\'s generation is read as each call names it', () => {
    const plain = readIngestMask(INGEST);
    assert.ok(!('session' in plain));
    assert.equal(plain.registryGeneration, 0);
    const named = readIngestMask({ ...INGEST, registryGeneration: 12, session: SESSION });
    assert.deepEqual([named.registryGeneration, named.session], [12, SESSION]);
    assert.deepEqual(readIngestMask({ ...INGEST, session: { ...SESSION, last: true } }).session, { ...SESSION, last: true });
    assert.equal(readDerivedMask({ ...DERIVED, registryGeneration: Number.MAX_SAFE_INTEGER }).registryGeneration, Number.MAX_SAFE_INTEGER);
    assert.equal(readDerivedMask(DERIVED).registryGeneration, 0);
});

// @lesson -- red with what the core says of a key's rows read loosely (readers.ts, contractOf): values that a bound cut taken for all of them,
// or more than the wire carries of a field the type has none of.
test('@lesson a contract\'s key is read exactly: fields of its type, their values as told and within their bound, and what was cut of them, tags or words; any other a malformed call', () => {
    const contract = { typeId: `typ_${'0'.repeat(24)}`, version: 1, typeName: 'lease_note', fields: [{ name: 'tenant', type: 'string', required: true }] };
    const read = (key: unknown) => readIngestMask({ ...INGEST, contract: { ...contract, key } }).contract!.key;
    const told = { field: 'tenant', stored: ['Ada', 'Bertil'] };
    for (const key of [[], [told], [{ ...told, cut: 'tags' }], [{ ...told, cut: 'words' }], [{ ...told, stored: Array.from({ length: KEY_VALUES_MOST }, String) }]]) assert.deepEqual(read(key), key);
    for (const key of [{ ...told, cut: 'all' }, { ...told, cut: null }, { ...told, more: true }, { ...told, field: 'rent' }, { ...told, stored: [1] },
        { ...told, stored: Array.from({ length: KEY_VALUES_MOST + 1 }, String) }]) assert.throws(() => read([key]), MalformedCall, JSON.stringify(key).slice(0, 80));
});

test('@lesson a masking call that names no registry\'s generation is a malformed call, as one missing any other member: ingest.mask\'s, derived.mask\'s and question.mask\'s', () => {
    const { registryGeneration: _ingest, ...ingest } = INGEST;
    const { registryGeneration: _derived, ...derived } = DERIVED;
    const { registryGeneration: _question, ...question } = QUESTION;
    assert.throws(() => readIngestMask(ingest), MalformedCall, 'ingest.mask');
    assert.throws(() => readDerivedMask(derived), MalformedCall, 'derived.mask');
    assert.throws(() => readQuestionMask(question), MalformedCall, 'question.mask');
    assert.equal(readQuestionMask({ ...QUESTION, registryGeneration: 7 }).registryGeneration, 7);
    const { knownIdentities: _known, ...unknown } = INGEST;
    assert.throws(() => readIngestMask(unknown), MalformedCall, 'the control: another member missing');
    // The vetoes the same: every masking call names the project's, none at all a malformed call.
    for (const [read, body] of [[readIngestMask, INGEST], [readDerivedMask, DERIVED], [readQuestionMask, QUESTION]] as const) {
        const { vetoes: _vetoes, ...vetoless } = body;
        assert.throws(() => (read as (b: unknown) => unknown)(vetoless), MalformedCall, 'no vetoes');
    }
});

test('@lesson a session or a generation of no grammar is a malformed call, never a session or a count', () => {
    const counts = [-1, 1.5, '3', null, Number.MAX_SAFE_INTEGER + 1, Number.NaN, true];
    for (const registryGeneration of counts) {
        assert.throws(() => readIngestMask({ ...INGEST, registryGeneration }), MalformedCall, String(registryGeneration));
        assert.throws(() => readDerivedMask({ ...DERIVED, registryGeneration }), MalformedCall, String(registryGeneration));
        assert.throws(() => readQuestionMask({ ...QUESTION, registryGeneration }), MalformedCall, String(registryGeneration));
    }
    const sessions: unknown[] = [
        null, [], 'session', {}, { id: SESSION.id }, { erasureMark: 3 }, { ...SESSION, id: SESSION.id.toUpperCase() }, { ...SESSION, id: 'a'.repeat(31) },
        { ...SESSION, id: 'a'.repeat(33) }, { ...SESSION, id: `${'a'.repeat(31)}g` }, { ...SESSION, last: false }, { ...SESSION, last: 'true' }, { ...SESSION, last: null },
        { ...SESSION, extra: 1 }, ...counts.map((erasureMark) => ({ ...SESSION, erasureMark })),
    ];
    for (const session of sessions) assert.throws(() => readIngestMask({ ...INGEST, session }), MalformedCall, JSON.stringify(session));
    assert.throws(() => readDerivedMask({ ...DERIVED, session: SESSION }), MalformedCall, 'a derived masking names no session');
});

const QUESTION = {
    envelope: 'e', proof: 'p', roots: [], knownIdentities: [], vetoes: { pairs: [], past: false }, registryGeneration: 0, profile: { version: 0, off: [] }, vocabulary: { entries: ['1AAAAAAAAAAAAAAAAAAAA'], keys: ['2wordAAAAAAAAAAAAAAAA'], ids: ['0123456789abcdef'], types: 'O' },
    context: { ...INGEST.context, operation: 'search', policy: { locale: 'en', forbidden: [], released: [], key: null, app: null, host: null } },
};
/** An entry of the grammar from a number: a word count, then 20 base64url characters. */
const entry = (n: number) => `${1 + (n % 3)}${n.toString(36).padStart(20, 'A')}`;
const id = (n: number) => n.toString(16).padStart(16, '0');

// @lesson -- red with question.mask carrying `asker` (packages/masker-wire): the core's word that a person asked let the masker read the
// name the payload sealed as that person's, a name nothing tied to the subject the core authenticated.
test('@lesson question.mask carries no asker: a request naming one, whatever it says, is the core\'s defect', () => {
    assert.equal(readQuestionMask(QUESTION).envelope, 'e', 'the control: the request as the wire holds it');
    for (const asker of [{ kind: 'subject' }, { kind: 'none' }]) assert.throws(() => readQuestionMask({ ...QUESTION, asker }), MalformedCall, JSON.stringify(asker));
});

test('@lesson a question\'s summary is read within every bound its contract states: its entries\', its keys\' and its ids\' counts, and so its bytes; one past any count refused', () => {
    const at = { entries: Array.from({ length: VOCABULARY_MOST_ENTRIES }, (_, n) => entry(n)), keys: Array.from({ length: VOCABULARY_MOST_KEYS }, (_, n) => entry(n)), ids: Array.from({ length: VOCABULARY_MOST_IDS }, (_, n) => id(n)), types: '-'.repeat(VOCABULARY_MOST_IDS) };
    const read = readQuestionMask({ ...QUESTION, vocabulary: at });
    assert.deepEqual([read.vocabulary.entries.size, read.vocabulary.keys.size, read.vocabulary.ids.size], [VOCABULARY_MOST_ENTRIES, VOCABULARY_MOST_KEYS, VOCABULARY_MOST_IDS]);
    // Every entry and id of one length, the summary at its bounds is vocabularyBytes of JSON: its bytes follow from the counts read.
    const bytes = [at.entries, at.keys, at.ids, at.types].reduce((sum, list) => sum + new TextEncoder().encode(JSON.stringify(list)).length, 0);
    assert.equal(bytes, vocabularyBytes(VOCABULARY_MOST_ENTRIES, VOCABULARY_MOST_KEYS, VOCABULARY_MOST_IDS));
    assert.throws(() => readQuestionMask({ ...QUESTION, vocabulary: { ...at, entries: [...at.entries, entry(VOCABULARY_MOST_ENTRIES)] } }), MalformedCall, 'an entry past its count');
    assert.throws(() => readQuestionMask({ ...QUESTION, vocabulary: { ...at, keys: [...at.keys, entry(VOCABULARY_MOST_KEYS)] } }), MalformedCall, 'a key\'s entry past its count');
    const few = { ...at, entries: at.entries.slice(0, 7), keys: Array.from({ length: vocabularyKeysRoom(7) }, (_, n) => entry(n)) };
    assert.equal(readQuestionMask({ ...QUESTION, vocabulary: few }).vocabulary.keys.size, VOCABULARY_MOST_KEYS + VOCABULARY_MOST_ENTRIES - 7, 'and what fewer phrases leave of their count');
    assert.throws(() => readQuestionMask({ ...QUESTION, vocabulary: { ...few, keys: [...few.keys, entry(few.keys.length)] } }), MalformedCall);
    assert.throws(() => readQuestionMask({ ...QUESTION, vocabulary: { ...at, ids: [...at.ids, id(VOCABULARY_MOST_IDS)], types: `${at.types}-` } }), MalformedCall, 'an id past its count');
    // A summary past the bytes the bounds allow, in long phrases where the entries go: no entry of the grammar, refused whatever its count.
    const phrases = Array.from({ length: 12_000 }, (_, n) => `${'q'.repeat(250)}${String(n).padStart(5, '0')}`);
    assert.ok(new TextEncoder().encode(JSON.stringify(phrases)).length > vocabularyBytes(VOCABULARY_MOST_ENTRIES, 0, 0));
    assert.throws(() => readQuestionMask({ ...QUESTION, vocabulary: { entries: phrases, keys: [], ids: [], types: '' } }), MalformedCall, 'phrases in place of entries');
});

test('@lesson a question\'s summary of another form is a malformed call: an entry or an id of another grammar or twice, phrases, a member more or missing; a well-formed one read', () => {
    const { entries, keys, ids, names } = readQuestionMask(QUESTION).vocabulary;
    assert.deepEqual([[...entries], [...keys], [...ids], [...names!.types]], [['1AAAAAAAAAAAAAAAAAAAA'], ['2wordAAAAAAAAAAAAAAAA'], ['0123456789abcdef'], [['0123456789abcdef', 'ORGANIZATION']]]);
    const none = { entries: [], keys: [], ids: [], types: '' };
    const lists = [['1AAAAAAAAAAAAAAAAAAAA', '1AAAAAAAAAAAAAAAAAAAA'], ['0AAAAAAAAAAAAAAAAAAAA'], ['4AAAAAAAAAAAAAAAAAAAA'], ['1AAAAAAAAAAAAAAAAAAA'], ['1AAAAAAAAAAAAAAAAAAAAA'], ['1AAAAAAAAAAAAAAAAAAA+'], ['depot'], [7]];
    const odd: unknown[] = [
        ...(['entries', 'keys'] as const).flatMap((member) => lists.map((list) => ({ ...none, [member]: list }))), { ...none, ids: ['0123456789ABCDEF'], types: '-' }, { ...none, ids: [id(1), id(1)], types: '--' },
        { ...none, entries: undefined, phrases: ['depot'] }, { ...none, phrases: [] }, ...['entries', 'keys', 'ids', 'types'].map((member) => Object.fromEntries(Object.entries(none).filter(([name]) => name !== member))), [], 'depot', null,
    ];
    for (const vocabulary of odd) assert.throws(() => readQuestionMask({ ...QUESTION, vocabulary }), MalformedCall, JSON.stringify(vocabulary));
    assert.throws(() => readQuestionMask({ ...QUESTION, extra: 1 }), MalformedCall, 'a member the call does not name');
});

// @lesson -- red with the question's policy read without the names it releases (readers.ts, questionContextOf; packages/masker-wire,
// isExitPolicy): a policy releasing a family that is no name's, out of its order or twice, or none at all, reached the call.
test('@lesson a question\'s policy is read exactly: the names it releases each once, in their order, a name\'s family alone; a member missing or more, the core\'s defect', () => {
    const { policy } = QUESTION.context;
    const read = readQuestionMask({ ...QUESTION, context: { ...QUESTION.context, policy: { ...policy, released: ['PERSON', 'LOCATION'] } } });
    assert.deepEqual(read.context.policy.released, ['PERSON', 'LOCATION'], 'the control');
    const { released: _released, ...none } = policy;
    for (const odd of [none, { ...policy, released: ['EMAIL'] }, { ...policy, released: ['PERSON', 'CARD'] }, { ...policy, released: ['LOCATION', 'PERSON'] },
        { ...policy, released: ['PERSON', 'PERSON'] }, { ...policy, released: null }, { ...policy, released: 'PERSON' }, { ...policy, more: [] }]) {
        assert.throws(() => readQuestionMask({ ...QUESTION, context: { ...QUESTION.context, policy: odd } }), MalformedCall, JSON.stringify(odd));
    }
});

// @lesson -- red with a call's profile read loosely or left out (readers.ts, profileOfCall): a profile of the floor, of no order or of no
// version masked under, or a call of none masked under every category as if the project had set none.
test('@lesson every masking call names the project\'s masking profile, read exactly: a version from 0, the categories it leaves in clear each once in their order, none of the floor, none at version 0; anything else, or none, a malformed call', () => {
    const profile = { version: 4, off: ['person', 'city', 'other_reference'] };
    const TURN = { ...QUESTION, epochKeys: [], anchors: [], context: { ...QUESTION.context, operation: 'chat' } };
    for (const [read, body] of [[readIngestMask, INGEST], [readDerivedMask, DERIVED], [readQuestionMask, QUESTION], [readCompletion, COMPLETION], [readTurnMask, TURN]] as const) {
        assert.deepEqual((read as (b: unknown) => { profile: unknown })({ ...body, profile }).profile, profile, 'the control: a profile of the wire\'s form, read');
        const { profile: _profile, ...none } = body as typeof body & { profile: unknown };
        assert.throws(() => read(none as never), MalformedCall, 'no profile');
        for (const odd of [[], ['person'], null, { version: 1 }, { version: 1, off: ['city', 'person'] }, { version: 1, off: ['person', 'person'] },
            { version: 1, off: ['card'] }, { version: 1, off: ['town'] }, { version: 0, off: ['person'] }, { version: -1, off: [] }, { version: 1.5, off: [] },
            { version: 2 ** 31, off: [] }, { version: 1, off: [], more: true }]) {
            assert.throws(() => read({ ...body, profile: odd } as never), MalformedCall, JSON.stringify(odd));
        }
    }
});

// @lesson -- red with the version's bound read exclusive, or a category of the floor left out of the wire's check (packages/masker-wire,
// isMaskingProfile): the column's largest version refused, or a profile switching that category off read.
test('@lesson a profile\'s version is read up to the column\'s largest, int4\'s, and none past it; each of the floor\'s eight categories is refused in its list, alone or among others', () => {
    const at = (version: number, off: readonly string[]) => readIngestMask({ ...INGEST, profile: { version, off } }).profile;
    const outcome = (version: number, off: readonly string[]) => { try { return at(version, off); } catch (error) { return (error as Error).name; } };
    assert.deepEqual(outcome(PROFILE_VERSION_MOST, ['person']), { version: PROFILE_VERSION_MOST, off: ['person'] }, 'the largest, read');
    assert.throws(() => at(PROFILE_VERSION_MOST + 1, ['person']), MalformedCall, 'one past it');
    assert.equal(MASKED_ALWAYS.length, 8);
    for (const floor of MASKED_ALWAYS) {
        assert.throws(() => at(1, [floor]), MalformedCall, floor);
        const among = MASKING_CATEGORIES.filter((c) => c === 'person' || c === 'amount' || c === floor);
        assert.throws(() => at(1, among), MalformedCall, `${floor} among others`);
    }
    // The control: every switchable category, in its order, read.
    assert.deepEqual(at(1, SWITCHABLE_CATEGORIES).off, [...SWITCHABLE_CATEGORIES]);
});

// @lesson -- red with the source's MAC read loosely (readers.ts, readDerivedMask): a source of no MAC, or of lists no text names, reached
// the call, which had no entry to authenticate a text by.
test('@lesson each source text\'s MAC is read exactly: both lists named, each entry of its grammar and once, at most one text\'s entries, each text naming one list in range and every list named; anything else a MalformedCall', () => {
    const read = readDerivedMask({ ...DERIVED, source: { texts: ['A text.', 'Another.', 'A third.'], writes: [], macs: [[ENTRY], []], macOf: [0, 1, 0] } });
    assert.deepEqual([read.source.macs, read.source.macOf], [[[ENTRY], []], [0, 1, 0]]);
    const other = ENTRY.replace('1', '2');
    const wrong: unknown[] = [
        { texts: ['A text.'], writes: [] }, { texts: ['A text.'], writes: [], macs: [[ENTRY]] }, { texts: ['A text.'], writes: [], macOf: [0] },
        { texts: ['A text.'], writes: [], macs: [['A text.']], macOf: [0] }, { texts: ['A text.'], writes: [], macs: [[ENTRY, ENTRY]], macOf: [0] },
        { texts: ['A text.'], writes: [], macs: [[ENTRY]], macOf: [1] }, { texts: ['A text.'], writes: [], macs: [[ENTRY]], macOf: [] },
        { texts: ['A text.'], writes: [], macs: [[ENTRY], [other]], macOf: [0] }, { texts: ['A text.'], writes: [], macs: [[ENTRY]], macOf: ['0'] },
        { texts: ['A text.'], writes: [], macs: [ENTRY], macOf: [0] }, { texts: ['A text.'], writes: [], macs: [Array.from({ length: MAX_TEXT_ENTRIES + 1 }, (_, i) => `1${String(i).padStart(20, 'A')}`)], macOf: [0] },
    ];
    for (const source of wrong) assert.throws(() => readDerivedMask({ ...DERIVED, source }), MalformedCall, JSON.stringify(source).slice(0, 120));
    assert.equal(readDerivedMask({ ...DERIVED, source: { texts: ['A text.'], writes: [], macs: [Array.from({ length: MAX_TEXT_ENTRIES }, (_, i) => `1${String(i).padStart(20, 'A')}`)], macOf: [0] } })
        .source.macs[0]?.length, MAX_TEXT_ENTRIES, 'the control: at the bound, read');
});

const COMPLETION = {
    workspace: 'prj_a', space: 'space_a', roots: [], sourceKeys: [], knownIdentities: [], vetoes: { pairs: [], past: false }, registryGeneration: 0, profile: { version: 0, off: [] },
    request: { continuation: 'a.b.c.d', question: 'Did [PERSON_0123456789abcdef] sign?' }, source: { texts: ['A text.'], writes: [], macs: [[ENTRY]], macOf: [0] },
    model: { purpose: 'reason', prompt: 'The steps so far:', cacheBreaks: [4, 9], project: { id: 'prj_a', incarnation: '1' } }, catalog: [{ type: 'event', fields: ['amount'] }],
};

// @lesson -- red with no reader of completion (readers.ts): an answer's completion is no call the masker reads.
test('@lesson a completion\'s body is read exactly: its scope, wraps and registry, the request\'s continuation and question, its source as a derived masking\'s, the model\'s purpose, prompt, rising breaks and project, the catalog where a step may read it and none for the direct answer; anything else a malformed call', () => {
    const read = readCompletion(COMPLETION);
    assert.deepEqual([read.request, read.model, [...read.catalog!.entries()].map(([type, fields]) => [type, [...fields]])],
        [COMPLETION.request, COMPLETION.model, [['event', ['amount']]]]);
    assert.equal(readCompletion({ ...COMPLETION, model: { ...COMPLETION.model, purpose: 'answer' }, catalog: null }).catalog, null, 'the direct answer reads no catalog');
    const { catalog: _catalog, ...uncatalogued } = COMPLETION;
    const wrong: unknown[] = [
        { ...COMPLETION, extra: 1 }, uncatalogued, { ...COMPLETION, request: { ...COMPLETION.request, extra: 1 } }, { ...COMPLETION, request: { continuation: 'a.b.c.d' } },
        { ...COMPLETION, request: { ...COMPLETION.request, continuation: 'not a capability' } }, { ...COMPLETION, request: { ...COMPLETION.request, question: 7 } },
        { ...COMPLETION, model: { ...COMPLETION.model, purpose: 'extraction' } }, { ...COMPLETION, model: { ...COMPLETION.model, cacheBreaks: [9, 4] } },
        { ...COMPLETION, model: { ...COMPLETION.model, cacheBreaks: [4, 4] } }, { ...COMPLETION, model: { ...COMPLETION.model, cacheBreaks: [-1] } },
        { ...COMPLETION, model: { ...COMPLETION.model, project: { id: 'prj_a' } } }, { ...COMPLETION, model: { ...COMPLETION.model, temperature: 0 } },
        { ...COMPLETION, catalog: null }, { ...COMPLETION, model: { ...COMPLETION.model, purpose: 'answer' } },
        { ...COMPLETION, catalog: [{ type: 'event', fields: ['amount', 'amount'] }] }, { ...COMPLETION, catalog: [{ type: 'event', fields: [] }, { type: 'event', fields: [] }] },
        { ...COMPLETION, source: { texts: ['A text.'], writes: [] } },
        { ...COMPLETION, model: { ...COMPLETION.model, values: false } }, { ...COMPLETION, model: { ...COMPLETION.model, values: 'true' } },
        { ...COMPLETION, model: { ...COMPLETION.model, purpose: 'answer', values: true }, catalog: null },
    ];
    for (const body of wrong) assert.throws(() => readCompletion(body), MalformedCall, JSON.stringify(body).slice(0, 160));
    assert.equal(readCompletion({ ...COMPLETION, model: { ...COMPLETION.model, values: true } }).model.values, true, 'the control: an agent\'s step that offers it');
});

// @lesson -- red with a release's summary read whatever its list holds (readers.ts, readRelease; packages/masker-wire, isLedgerSummary): a
// core broken into lists more documents than the first context may, and the release names as many back beside its one bit.
test('@lesson a release\'s body is read with a summary of at most CONTEXT_DOCUMENTS reads of the first context\'s list: as many read whole, one more a malformed call, never cut', () => {
    const tag = '[PERSON_0123456789abcdef]';
    const entry = (n: number) => ({ step: 0, tool: 'records', set: LISTED_SET, why: 'cut', whole: false, values: [], twice: { units: [], more: [] }, inClear: false,
        rows: [shownKey({ kind: 'brief', documentId: `doc_${n.toString(16).padStart(32, '0')}` })] });
    const release = (n: number) => ({ ...COMPLETION, model: { ...COMPLETION.model, purpose: 'release' }, release: {
        tags: [tag], ledger: { reads: Array.from({ length: n }, (_, i) => entry(i)), computations: [], first: [], shown: [] },
        candidates: { tags: [tag], restsOn: [], partialReads: [], unitsStatedTwice: [], handles: [] }, reply: { edge: true } } });
    assert.equal(readRelease(release(CONTEXT_DOCUMENTS)).release.ledger.reads.length, CONTEXT_DOCUMENTS, 'as many as the list may hold, read whole');
    assert.throws(() => readRelease(release(CONTEXT_DOCUMENTS + 1)), MalformedCall, 'one more: a malformed call, refused whole');
});

// @lesson -- red with a step's place read unbounded or out of order (readers.ts, readCompletion): a step written past the prompt, inside a
// character, or before another it follows.
test('@lesson an agent\'s steps as written are read each at its place, in their order within the prompt, none inside a character, each of the sealing\'s form, as many as its steps at the most, none for the direct answer; anything else a malformed call', () => {
    const STEP = `TEST.${'A'.repeat(16)}.${'C'.repeat(8)}.${'B'.repeat(22)}`;
    const prompt = 'Step 1. Your call: \nStep 2. Your call: \u{1F600}.';
    const model = (written: unknown, over: object = {}) => ({ ...COMPLETION, model: { ...COMPLETION.model, prompt, written, ...over } });
    const placed = [{ at: 19, step: STEP }, { at: prompt.length, step: STEP }];
    assert.deepEqual(readCompletion(model(placed)).model.written, placed, 'the control: two places, the last at the prompt\'s end');
    assert.equal(readCompletion(model([])).model.written?.length, 0, 'none placed');
    const wrong: ReadonlyArray<ReturnType<typeof model>> = [
        model([placed[1], placed[0]]), model([placed[0], placed[0]]), model([{ at: prompt.length + 1, step: STEP }]), model([{ at: prompt.indexOf('\u{1F600}') + 1, step: STEP }]),
        model([{ at: -1, step: STEP }]), model([{ at: 1.5, step: STEP }]), model([{ at: 19, step: 'not sealed' }]), model([{ at: 19 }]), model([{ at: 19, step: STEP, extra: 1 }]),
        model([STEP]), model(Array.from({ length: AGENT_MOST_STEPS + 1 }, (_, i) => ({ at: i, step: STEP }))), model(placed, { purpose: 'answer' }),
    ];
    for (const body of wrong) assert.throws(() => readCompletion({ ...body, ...(body.model.purpose === 'answer' ? { catalog: null } : {}) }), MalformedCall, JSON.stringify(body.model.written).slice(0, 160));
});

const COMPUTE = { workspace: 'prj_a', continuation: 'a.b.c.d', currentEpoch: 0, epochKeys: [], sourceKeys: [], writes: [], results: [], counter: 1, plan: { op: 'sum', values: ['1'] } };

// @lesson -- red with no reader of compute (readers.ts): a computation's body is no call the masker reads.
test('@lesson a computation\'s body is read exactly: the scope, the wraps, the writes as a source\'s, each earlier result its handle, kind, size, the families it read and sealed bytes, a count, and a plan an object whose form the call reads; anything else a malformed call', () => {
    const read = readCompute(COMPUTE);
    assert.deepEqual([read.workspace, read.counter, read.plan, read.results, read.currentEpoch], ['prj_a', 1, { op: 'sum', values: ['1'] }, [], 0]);
    const result = { handle: '[RESULT_0123456789abcdef_1]', kind: 'rows', of: 3, families: ['AMOUNT'], sealed: 'AAAA' };
    assert.deepEqual(readCompute({ ...COMPUTE, results: [result] }).results.map((r) => [r.handle, r.kind, r.of, r.families, r.sealed.length]), [[result.handle, 'rows', 3, ['AMOUNT'], 3]]);
    assert.equal(readCompute({ ...COMPUTE, currentEpoch: -1 }).currentEpoch, undefined, 'an epoch of no grammar: the call\'s own refusal');
    // The plan's members are no shape of the body's: its form is the call's to read, plan_malformed.
    assert.deepEqual(readCompute({ ...COMPUTE, plan: { op: 'median' } }).plan, { op: 'median' });
    const { plan: _plan, ...planless } = COMPUTE;
    const wrong: unknown[] = [
        { ...COMPUTE, extra: 1 }, planless, { ...COMPUTE, plan: [] }, { ...COMPUTE, plan: 'sum' }, { ...COMPUTE, plan: null }, { ...COMPUTE, counter: -1 }, { ...COMPUTE, counter: '1' },
        { ...COMPUTE, workspace: 'prj a' }, { ...COMPUTE, continuation: 7 }, { ...COMPUTE, results: [{ ...result, handle: '[RESULT_1]' }] }, { ...COMPUTE, results: [{ ...result, kind: 'table' }] },
        { ...COMPUTE, results: [{ ...result, of: -1 }] }, { ...COMPUTE, results: [{ ...result, sealed: 'not base64url!' }] }, { ...COMPUTE, results: [{ ...result, note: 1 }] },
        { ...COMPUTE, results: [{ ...result, families: ['MONEY'] }] }, { ...COMPUTE, results: [{ ...result, families: ['DOB', 'AMOUNT'] }] }, { ...COMPUTE, results: [{ handle: result.handle, kind: 'rows', of: 3, sealed: 'AAAA' }] },
        { ...COMPUTE, writes: [{ memoryId: 'x', namespace: '0123456789abcdef', space: 's', dictionary: [] }] }, { ...COMPUTE, epochKeys: [{}] },
    ];
    for (const body of wrong) assert.throws(() => readCompute(body), (e: unknown) => e instanceof MalformedCall || (e as { code?: string }).code === 'wrap_malformed', JSON.stringify(body).slice(0, 100));
});

test('a forgetting\'s body is its workspace alone, of a scope\'s grammar; anything else a malformed call', () => {
    assert.deepEqual(readErasureForget({ workspace: 'prj_a' }), { workspace: 'prj_a' });
    for (const body of [{}, { workspace: 'prj a' }, { workspace: '' }, { workspace: 7 }, { workspace: 'prj_a', space: 'space_a' }, ['prj_a'], 'prj_a', null]) {
        assert.throws(() => readErasureForget(body), MalformedCall, JSON.stringify(body));
    }
});

const IDENTITY = { id: '0123456789abcdef', type: 'PERSON', commitment: 'c'.repeat(64), space: 'space_a', value: 'AAAA', wraps: [] };
const HANDLES = { workspace: 'prj_a', roots: [], identities: [IDENTITY] };
/** As many identities as asked, each of an id of its own. */
const identitiesOf = (n: number) => Array.from({ length: n }, (_, i) => ({ ...IDENTITY, id: i.toString(16).padStart(16, '0') }));

/** An erasure's operation, as its core mints it: a version 4 UUID. */
const OPERATION = '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f';
/** A keeping's registration: a confirmation's body under its operation, its part 0, no key nor text. */
const REGISTERING = { ...HANDLES, operation: OPERATION, part: 0, keys: [], texts: [] };
/** A keeping's part from 1: the keys of the project's texts, a name's and a piece's, and its administrators' texts, no root nor name. */
const KEEPING = { workspace: 'prj_a', operation: OPERATION, part: 1, roots: [], identities: [], keys: [`ek1_${'a'.repeat(64)}`, `ec1_${'b'.repeat(64)}`], texts: ['TEST Ledger of Avery Quill', ''] };

test('a confirmation\'s body, and a keeping\'s registration alike, is read exactly: the workspace, the roots, and MAX_ERASURE_IDENTITIES identities at the most, each its six members in their grammars; anything else a malformed call', () => {
    const both = [[readErasureHandles, HANDLES], [readErasureKeepPart, REGISTERING]] as const;
    for (const [read, body] of both) {
        assert.deepEqual(read(body), body);
        assert.equal(read({ ...body, identities: identitiesOf(MAX_ERASURE_IDENTITIES) }).identities.length, MAX_ERASURE_IDENTITIES, 'at the bound, read');
        for (const type of ['PERSON', 'ORGANIZATION', 'LOCATION', 'EMAIL', 'PHONE', 'IDENTIFIER', 'DOMAIN']) {
            assert.equal(read({ ...body, identities: [{ ...IDENTITY, type }] }).identities[0]!.type, type);
        }
    }
    const { value: _value, ...valueless } = IDENTITY;
    const wrong = (body: Readonly<Record<string, unknown>>): unknown[] => [
        { ...body, identities: identitiesOf(MAX_ERASURE_IDENTITIES + 1) }, { ...body, extra: 1 }, (({ identities: _none, ...rest }) => rest)(body),
        { ...body, workspace: 'prj a' }, { ...body, identities: {} }, { ...body, identities: [valueless] }, { ...body, identities: [{ ...IDENTITY, canonical: 'avery quill' }] },
        ...[{ id: '0123' }, { id: '0123456789ABCDEF' }, { type: 'AMOUNT' }, { type: 'person' }, { commitment: 'c'.repeat(63) }, { commitment: 'C'.repeat(64) },
            { space: '' }, { space: 'space a' }, { value: 7 }, { wraps: {} }].map((over) => ({ ...body, identities: [{ ...IDENTITY, ...over }] })),
    ];
    for (const [read, body] of both) {
        for (const one of wrong(body)) assert.throws(() => read(one), MalformedCall, JSON.stringify(one).slice(0, 120));
        // A wrap out of its grammar is the custody's own code, as every reader's wraps.
        assert.throws(() => read({ ...body, identities: [{ ...IDENTITY, wraps: [{}] }] }), (e: unknown) => (e as { code?: string }).code === 'wrap_malformed');
    }
    // A keeping's part's keys, each a name's or a piece's of its grammar, each once; a confirmation names none.
    assert.deepEqual(readErasureKeepPart(KEEPING), KEEPING);
    assert.deepEqual(readErasureKeepPart({ ...KEEPING, keys: [] }).keys, []);
    for (const keys of [undefined, 'ek1_', [7], [`ek1_${'A'.repeat(64)}`], [`ek1_${'a'.repeat(63)}`], [`ec2_${'a'.repeat(64)}`], [KEEPING.keys[0], KEEPING.keys[0]]]) {
        assert.throws(() => readErasureKeepPart({ ...KEEPING, keys }), MalformedCall, JSON.stringify(keys));
    }
    // Its administrators' texts, each a text.
    assert.deepEqual(readErasureKeepPart({ ...KEEPING, texts: [] }).texts, []);
    for (const texts of [undefined, 'TEST Ledger', [7], [null]]) assert.throws(() => readErasureKeepPart({ ...KEEPING, texts }), MalformedCall, JSON.stringify(texts));
    assert.throws(() => readErasureHandles(REGISTERING), MalformedCall);
});

// @lesson -- red with a keeping's part read whatever its operation or its place (readers.ts, readErasureKeepPart, operationOf, partOf), or a last call whatever
// its count (readErasureKeep): a part of no operation the core minted, a registration that carries keys, or a part that carries names, held for it.
test('@lesson a keeping\'s part names its operation, a version 4 UUID, and its place, 0 to STEP_PARTS_MOST: part 0 its names and roots alone, a part from 1 its keys and texts alone; its last call its workspace, its operation and how many parts from 1 it sent, exactly', () => {
    assert.equal(readErasureKeepPart({ ...KEEPING, part: 65_536 }).part, 65_536, 'at the bound, read');
    const wrongPart: unknown[] = [
        { ...KEEPING, operation: OPERATION.toUpperCase() }, { ...KEEPING, operation: OPERATION.replace('-4f0f-', '-1f0f-') }, { ...KEEPING, operation: 'op' },
        { ...KEEPING, part: -1 }, { ...KEEPING, part: 1.5 }, { ...KEEPING, part: '1' }, { ...KEEPING, part: 65_537 }, (({ part: _p, ...rest }) => rest)(KEEPING),
        (({ operation: _o, ...rest }) => rest)(KEEPING), { ...KEEPING, identities: HANDLES.identities }, { ...KEEPING, roots: [{}] },
        { ...REGISTERING, keys: KEEPING.keys }, { ...REGISTERING, texts: ['TEST Ledger'] },
    ];
    for (const body of wrongPart) assert.throws(() => readErasureKeepPart(body), (e: unknown) => e instanceof MalformedCall || (e as { code?: string }).code === 'wrap_malformed', JSON.stringify(body).slice(0, 120));
    const last = { workspace: 'prj_a', operation: OPERATION, parts: 3 };
    assert.deepEqual([readErasureKeep(last), readErasureKeep({ ...last, parts: 0 }).parts], [last, 0]);
    for (const body of [{ ...last, parts: -1 }, { ...last, parts: 65_537 }, { ...last, parts: '3' }, { ...last, operation: 'op' }, { ...last, workspace: 'prj a' }, { ...last, keys: [] },
        (({ parts: _p, ...rest }) => rest)(last), KEEPING]) {
        assert.throws(() => readErasureKeep(body), MalformedCall, JSON.stringify(body).slice(0, 120));
    }
});

// @lesson -- red with a kept canonical read beside a value, its Space or its wraps (readers.ts, herIdentityOf): which of the two her keys came
// from is said by no one.
test('@lesson a confirmation\'s identity is read with its value or with its kept canonical, four members exactly, never both; a keeping\'s alike', () => {
    const { space: _s, value: _v, wraps: _w, ...registered } = IDENTITY;
    const kept = { ...registered, kept: 'AAAA' };
    const one = (identity: unknown) => ({ ...HANDLES, identities: [identity] });
    assert.deepEqual(readErasureHandles(one(kept)), one(kept));
    assert.deepEqual(readErasureHandles({ ...HANDLES, identities: [kept, { ...IDENTITY, id: 'f'.repeat(16) }] }).identities.map((i) => 'kept' in i), [true, false], 'each in its own form');
    for (const wrong of [{ ...kept, value: 'AAAA' }, { ...kept, space: 'space_a' }, { ...kept, wraps: [] }, { ...IDENTITY, kept: 'AAAA' }, { ...kept, kept: 7 }, { ...kept, kept: null },
        { ...kept, id: '0123' }, { ...kept, type: 'AMOUNT' }, { ...kept, commitment: 'C'.repeat(64) }, registered, null, 'AAAA']) {
        assert.throws(() => readErasureHandles(one(wrong)), MalformedCall, JSON.stringify(wrong));
    }
    let keeping: unknown;
    assert.doesNotThrow(() => { keeping = readErasureKeepPart({ ...one(kept), operation: OPERATION, part: 0, keys: [], texts: [] }); }, 'a keeping reads a kept one, which the deletions\' runner checks again');
    assert.deepEqual(keeping, { ...one(kept), operation: OPERATION, part: 0, keys: [], texts: [] });
    assert.throws(() => readErasureKeepPart({ ...one({ ...kept, value: 'AAAA' }), operation: OPERATION, part: 0, keys: [], texts: [] }), MalformedCall);
});

// @lesson -- red with a confirmation's body read whatever ids it names twice (readers.ts, readErasureHandles): her name as a person and as a
// company, one identity of one canonical, or one identity twice, answers two lists of keys that share all but her pieces', and the keys the
// core keeps once each count MOST_PIECES and her pieces.
test('@lesson a confirmation\'s body naming one identity twice is a malformed call: her canonical as a PERSON and as an ORGANIZATION, one id, or one identity twice as one type; two ids, each once, read', () => {
    const person = identify(TEST_KEYS, 'PERSON', 'ines varga');
    assert.equal(identify(TEST_KEYS, 'ORGANIZATION', 'ines varga').id, person.id, 'one canonical, one identity, whatever its type');
    const hers = { ...IDENTITY, id: person.id, commitment: person.commitment };
    for (const twice of [[hers, { ...hers, type: 'ORGANIZATION' }], [hers, hers], [hers, IDENTITY, { ...hers, space: 'space_b' }]]) {
        assert.throws(() => readErasureHandles({ ...HANDLES, identities: twice }), MalformedCall, twice.map((identity) => identity.type).join());
    }
    const company = identify(TEST_KEYS, 'ORGANIZATION', 'varga ines');
    const read = readErasureHandles({ ...HANDLES, identities: [hers, { ...IDENTITY, type: 'ORGANIZATION', id: company.id, commitment: company.commitment }] });
    assert.deepEqual(read.identities.map((identity) => identity.id), [person.id, company.id], 'the control: her two identities, each once');
});

const EK = `ek1_${'a'.repeat(64)}`;
const OTHER = `ek1_${'b'.repeat(64)}`;
const PLACE = { before: 'Signed by ', text: 'Avery Quill', after: ' on the 12.' };
const REWRITE = { workspace: 'prj_a', roots: [], erasureKeys: [EK], names: 1, others: [OTHER], unkeyed: true, texts: [PLACE, alone('')], staged: null };

test('a rewrite\'s body is read exactly: the workspace, the roots, 1 to NAME_ERASURE_KEYS erasure keys of their grammar for each of her names, which it counts, 1 to MAX_ERASURE_IDENTITIES, each once, the other names\' keys of it, each once and none of hers, whether the texts are unkeyed, and the texts, each with what stands beside it; anything else a malformed call', () => {
    assert.deepEqual(readErasureRewrite(REWRITE), REWRITE);
    assert.equal(readErasureRewrite({ ...REWRITE, unkeyed: false }).unkeyed, false);
    assert.deepEqual(readErasureRewrite({ ...REWRITE, others: [] }).others, [], 'no other name');
    const keys = Array.from({ length: NAME_ERASURE_KEYS * MAX_ERASURE_IDENTITIES + 1 }, (_, i) => `ek1_${i.toString(16).padStart(64, '0')}`);
    let atTheBound = 0;
    assert.doesNotThrow(() => { atTheBound = readErasureRewrite({ ...REWRITE, erasureKeys: keys.slice(1), names: MAX_ERASURE_IDENTITIES }).erasureKeys.length; }, 'at the bound, read');
    assert.equal(atTheBound, NAME_ERASURE_KEYS * MAX_ERASURE_IDENTITIES);
    // A text's length is the call's to read: content_too_long, a refusal of the closed set.
    assert.equal(readErasureRewrite({ ...REWRITE, texts: [alone('a'.repeat(40_000))] }).texts[0]!.text.length, 40_000);
    const wrong: unknown[] = [
        { ...REWRITE, erasureKeys: [] }, { ...REWRITE, erasureKeys: keys, names: MAX_ERASURE_IDENTITIES }, { ...REWRITE, erasureKeys: [EK, EK] }, { ...REWRITE, erasureKeys: [`ec1_${'a'.repeat(64)}`] },
        { ...REWRITE, erasureKeys: [`ek1_${'A'.repeat(64)}`] }, { ...REWRITE, erasureKeys: EK }, { ...REWRITE, texts: [7] }, { ...REWRITE, texts: ['Avery Quill'] }, { ...REWRITE, texts: [{ text: 'Avery Quill' }] }, { ...REWRITE, texts: [{ ...PLACE, after: null }] },
        { ...REWRITE, texts: [{ ...PLACE, page: 1 }] }, { ...REWRITE, texts: PLACE },
        { ...REWRITE, workspace: 'prj a' }, { ...REWRITE, extra: 1 }, (({ texts: _t, ...rest }) => rest)(REWRITE),
        (({ others: _o, ...rest }) => rest)(REWRITE), { ...REWRITE, others: [OTHER, OTHER] }, { ...REWRITE, others: [EK] }, { ...REWRITE, others: OTHER },
        { ...REWRITE, others: [`ec1_${'b'.repeat(64)}`] }, { ...REWRITE, unkeyed: 'true' }, (({ unkeyed: _u, ...rest }) => rest)(REWRITE),
        (({ staged: _s, ...rest }) => rest)(REWRITE),
    ];
    for (const body of wrong) assert.throws(() => readErasureRewrite(body), MalformedCall, JSON.stringify(body).slice(0, 120));
    // @lesson -- red with her names read whatever her keys (readers.ts, readErasureRewrite): a core that named none, or more or fewer than her keys stand for, had
    // the line count her pieces' keys by what it said.
    const two = [EK, `ek1_${'c'.repeat(64)}`, `ek1_${'d'.repeat(64)}`];
    assert.deepEqual([readErasureRewrite({ ...REWRITE, erasureKeys: two, names: 2 }).names, readErasureRewrite({ ...REWRITE, erasureKeys: two.slice(0, 2), names: 2 }).names], [2, 2],
        'two names, their keys two to four');
    for (const body of [{ ...REWRITE, names: 0 }, { ...REWRITE, names: -1 }, { ...REWRITE, names: 1.5 }, { ...REWRITE, names: '1' }, { ...REWRITE, names: null },
        { ...REWRITE, names: MAX_ERASURE_IDENTITIES + 1 }, { ...REWRITE, erasureKeys: two, names: 1 }, { ...REWRITE, erasureKeys: [EK], names: 2 }, (({ names: _n, ...rest }) => rest)(REWRITE)]) {
        assert.throws(() => readErasureRewrite(body), MalformedCall, JSON.stringify(body).slice(0, 160));
    }
    // A reading's rewrite: its operation and how many parts from 1 it sent, no text nor other name of its own.
    const staged = { ...REWRITE, others: [], texts: [], staged: { operation: OPERATION, parts: 2 } };
    assert.deepEqual(readErasureRewrite(staged), staged);
    for (const body of [{ ...staged, texts: [PLACE] }, { ...staged, others: [OTHER] }, { ...staged, staged: { operation: 'op', parts: 2 } }, { ...staged, staged: { operation: OPERATION, parts: -1 } },
        { ...staged, staged: { operation: OPERATION } }, { ...staged, staged: { operation: OPERATION, parts: 2, part: 1 } }, { ...staged, staged: OPERATION }]) {
        assert.throws(() => readErasureRewrite(body), MalformedCall, JSON.stringify(body).slice(0, 120));
    }
});

/** A reading's registration, its texts each with what stands beside it, and a part of it from 1, some of the names' erasure keys. */
const READING = { workspace: 'prj_a', operation: OPERATION, part: 0, roots: [], texts: [PLACE, alone('')], keys: [] };
const OTHERS = { ...READING, part: 1, texts: [], keys: [EK, OTHER] };

test('a reading of the other names\' part is read exactly: the workspace, its operation and its place; part 0 the roots and the texts, each with what stands beside it, a part from 1 the names\' erasure keys of their grammar, each once; a piece\'s key, anything else, a malformed call', () => {
    assert.deepEqual([readErasureOthers(READING), readErasureOthers(OTHERS)], [READING, OTHERS]);
    assert.deepEqual(readErasureOthers({ ...OTHERS, keys: [] }).keys, [], 'no name');
    const wrong: unknown[] = [
        { ...OTHERS, keys: [EK, EK] }, { ...OTHERS, keys: [`ec1_${'a'.repeat(64)}`] }, { ...OTHERS, keys: [`ek1_${'A'.repeat(64)}`] }, { ...OTHERS, keys: EK },
        { ...READING, texts: ['Avery Quill'] }, { ...READING, texts: [{ ...PLACE, after: null }] }, { ...READING, texts: PLACE }, { ...OTHERS, workspace: 'prj a' },
        { ...OTHERS, extra: 1 }, (({ keys: _k, ...rest }) => rest)(OTHERS), (({ texts: _t, ...rest }) => rest)(OTHERS), { ...READING, keys: [EK] }, { ...OTHERS, texts: [PLACE] },
        { ...OTHERS, operation: 'op' }, { ...OTHERS, part: -1 }, (({ part: _p, ...rest }) => rest)(OTHERS),
    ];
    for (const body of wrong) assert.throws(() => readErasureOthers(body), MalformedCall, JSON.stringify(body).slice(0, 120));
    assert.throws(() => readErasureOthers({ ...OTHERS, roots: [{}] }), (e: unknown) => e instanceof MalformedCall || (e as { code?: string }).code === 'wrap_malformed');
});

const NS = '0123456789abcdef';
const RESEAL = {
    workspace: 'prj_a', space: 'space_a', family: '0'.repeat(32), namespace: NS, currentEpoch: 1, from: [], to: [], dictionary: ['AAAA'],
    identities: ['a1a1a1a1a1a1a1a1'], tier3Tags: [`[AMOUNT_${NS}_2]`, `[DOB_${NS}_2]`], again: [`[AMOUNT_${NS}_3]`],
};

test('an erasure\'s reseal is read exactly: a rotation\'s members, her ids of their grammar each once, MAX_ERASURE_IDENTITIES at the most, and her values\' tags, each strict, of the call\'s namespace, once, read into their type and counter; anything else a malformed call', () => {
    const { identities: _i, tier3Tags: _t, again: _a, ...scope } = RESEAL;
    assert.deepEqual(readErasureReseal(RESEAL), { ...scope, identities: RESEAL.identities, tier3: [{ type: 'AMOUNT', counter: 2 }, { type: 'DOB', counter: 2 }],
        again: [{ type: 'AMOUNT', counter: 3 }] });
    assert.equal(readErasureReseal({ ...RESEAL, currentEpoch: undefined }).currentEpoch, undefined, 'no epoch: the call\'s own refusal');
    assert.deepEqual(readErasureReseal({ ...RESEAL, identities: [], tier3Tags: [], again: [] }).tier3, [], 'nothing of hers in this write');
    const ids = Array.from({ length: MAX_ERASURE_IDENTITIES + 1 }, (_, i) => i.toString(16).padStart(16, '0'));
    assert.equal(readErasureReseal({ ...RESEAL, identities: ids.slice(1) }).identities.length, MAX_ERASURE_IDENTITIES, 'at the bound, read');
    // The members a rotation reads are read as a rotation reads them: one reader of both.
    assert.deepEqual(readEpochReseal({ ...scope, values: [] }), { ...scope, values: [] });
    const wrong: unknown[] = [
        { ...RESEAL, identities: ids }, { ...RESEAL, identities: ['a1a1a1a1a1a1a1a1', 'a1a1a1a1a1a1a1a1'] }, { ...RESEAL, identities: ['A1A1A1A1A1A1A1A1'] }, { ...RESEAL, identities: ['a1'] },
        { ...RESEAL, tier3Tags: [`[AMOUNT_${'f'.repeat(16)}_2]`] }, { ...RESEAL, tier3Tags: [`[AMOUNT_${NS}_2]`, `[AMOUNT_${NS}_2]`] }, { ...RESEAL, tier3Tags: [`[AMOUNT_${NS}_0]`] },
        { ...RESEAL, tier3Tags: ['[AMOUNT_2]'] }, { ...RESEAL, tier3Tags: [`[PERSON_${NS}]`] }, { ...RESEAL, tier3Tags: [`[AMOUNT_${NS}_2] `] }, { ...RESEAL, tier3Tags: [2] },
        { ...RESEAL, values: [] }, { ...RESEAL, counters: [2] }, (({ tier3Tags: _x, ...rest }) => rest)(RESEAL), { ...RESEAL, family: 'x' }, { ...RESEAL, namespace: 'x' },
        { ...RESEAL, again: [`[AMOUNT_${NS}_3]`, `[AMOUNT_${NS}_3]`] }, { ...RESEAL, again: [`[AMOUNT_${'f'.repeat(16)}_3]`] }, (({ again: _x, ...rest }) => rest)(RESEAL),
    ];
    for (const body of wrong) assert.throws(() => readErasureReseal(body), MalformedCall, JSON.stringify(body).slice(0, 120));
});

test('a slice as the wire declares it is read whole: the types the registry saved of a veto\'s two identities beside its inputs', () => {
    const [a, b] = ['0123456789abcdef', 'fedcba9876543210'];
    const slice: IdentityStepRequest = {
        workspace: 'prj_a', roots: [], budgetMs: 8_000, generation: 1, documents: [], writes: [], passages: [], identities: [],
        types: [{ id: a, type: 'PERSON' }, { id: b, type: 'ORGANIZATION' }], inputs: [{ kind: 'veto', a, b, version: 1, type: null, unmerge: false }],
        keys: [], judgments: [], proposals: [], staged: { slice: '00000000-0000-4000-8000-000000000001', parts: 0 },
    };
    assert.deepEqual(readIdentityStep(slice).types, slice.types);
});

test('a slice names its lease, with 0 parts or more; a part names its lease and its place, 0 for the lease\'s registration, which carries no item', () => {
    const lease = '00000000-0000-4000-8000-000000000001';
    const lists = { documents: [], writes: [], passages: [], identities: [], types: [], inputs: [], keys: [], judgments: [], proposals: [] };
    const slice = { workspace: 'prj_a', roots: [], budgetMs: 8_000, generation: 1, ...lists };
    assert.deepEqual([0, 3].map((parts) => readIdentityStep({ ...slice, staged: { slice: lease, parts } }).staged), [{ slice: lease, parts: 0 }, { slice: lease, parts: 3 }]);
    for (const staged of [null, { slice: lease, parts: -1 }, { slice: 'x', parts: 0 }, { slice: lease }]) assert.throws(() => readIdentityStep({ ...slice, staged }), MalformedCall, JSON.stringify(staged));
    const part = { workspace: 'prj_a', slice: lease, ...lists };
    assert.deepEqual([0, 1].map((n) => readIdentityStage({ ...part, part: n }).part), [0, 1]);
    const row = { key: 'a'.repeat(64), sealed: 'A'.repeat(124) };
    assert.throws(() => readIdentityStage({ ...part, part: 0, judgments: [row] }), MalformedCall, 'a registration carries no item');
    assert.equal(readIdentityStage({ ...part, part: 1, judgments: [row] }).judgments.length, 1);
    assert.throws(() => readIdentityStage({ ...part, part: -1 }), MalformedCall);
});

test('a slice\'s budget is a whole count of milliseconds from 1 to the longest a timer waits, its generation a whole count from 1; any other a malformed call', () => {
    const slice = { workspace: 'prj_a', roots: [], budgetMs: 8_000, generation: 1, documents: [], writes: [], passages: [], identities: [], types: [], inputs: [], keys: [], judgments: [],
        proposals: [], staged: { slice: '00000000-0000-4000-8000-000000000001', parts: 0 } };
    assert.deepEqual([8_000, 1, 2 ** 31 - 1].map((budgetMs) => readIdentityStep({ ...slice, budgetMs }).budgetMs), [8_000, 1, 2 ** 31 - 1]);
    for (const budgetMs of [0, 1.5, 2 ** 31, 2 ** 32, '8000']) assert.throws(() => readIdentityStep({ ...slice, budgetMs }), MalformedCall, String(budgetMs));
    assert.deepEqual([1, 41].map((generation) => readIdentityStep({ ...slice, generation }).generation), [1, 41]);
    for (const generation of [0, -1, 1.5, '1', null]) assert.throws(() => readIdentityStep({ ...slice, generation }), MalformedCall, String(generation));
});

// @lesson -- red with the amounts' place read unbounded or before a step's (readers.ts, readCompletion): the masker writes the rows'
// amounts past the prompt, inside a character, or where a step it moves stands.
test('@lesson the place of the question\'s amounts is read as a count within the prompt, past every step\'s place and never inside a character, the direct answer\'s and a step\'s alike; anything else a malformed call', () => {
    const STEP = `TEST.${'A'.repeat(16)}.${'C'.repeat(8)}.${'B'.repeat(22)}`;
    const prompt = 'Step 1. Your call: \nThe amounts:\u{1F600}';
    const model = (amountsAt: unknown, over: object = {}) => ({ ...COMPLETION, model: { ...COMPLETION.model, prompt, written: [{ at: 19, step: STEP }], amountsAt, ...over } });
    assert.equal(readCompletion(model(prompt.length)).model.amountsAt, prompt.length, 'the control: at the prompt\'s end');
    assert.equal(readCompletion(model(20)).model.amountsAt, 20, 'the control: past the step');
    assert.equal(readCompletion({ ...model(20, { purpose: 'answer', written: undefined }), catalog: null }).model.amountsAt, 20, 'the control: a direct answer\'s');
    assert.equal(readCompletion({ ...COMPLETION }).model.amountsAt, undefined, 'none where the question writes no amount');
    for (const body of [model(prompt.length + 1), model(prompt.indexOf('\u{1F600}') + 1), model(19), model(18), model(-1), model(2.5), model('20')]) {
        assert.throws(() => readCompletion(body), MalformedCall, JSON.stringify(body.model.amountsAt));
    }
});

// @lesson -- red with a release's parts kept masked read unbounded (readers.ts, readCompletion's `keptMasked`): an agent's step that shows
// no name told of one, a part past the prompt, empty, cut inside a character, overlapping or before the one it follows.
test('@lesson the parts of a release\'s prompt it shows as written are read as a list of two counts each, in order and apart, the first below the second and the second within the prompt, neither inside a character, a step\'s place or the amounts\' within one or not, a direct answer\'s and an agent\'s last alike, never an agent\'s step\'s; anything else a malformed call', () => {
    const STEP = `TEST.${'A'.repeat(16)}.${'C'.repeat(8)}.${'B'.repeat(22)}`;
    const prompt = 'The thread\u{1F600}: Turn: [PERSON_0123456789abcdef].\nStep 1. Your call: \nThe amounts:';
    const thread = { from: 0, to: prompt.indexOf('\nStep') };
    const at = prompt.indexOf('Step 1. Your call: ') + 'Step 1. Your call: '.length;
    const model = (keptMasked: unknown, over: object = {}) => ({
        ...COMPLETION, model: { ...COMPLETION.model, purpose: 'release', prompt, written: [{ at, step: STEP }], amountsAt: prompt.length, keptMasked, ...over },
    });
    assert.deepEqual(readCompletion(model([thread])).model.keptMasked, [thread], 'the control: an agent\'s last answer\'s');
    assert.deepEqual(readCompletion({ ...model([thread], { purpose: 'answer', written: undefined }), catalog: null }).model.keptMasked, [thread], 'the control: a direct answer\'s');
    assert.deepEqual(readCompletion(model([{ from: 0, to: at }])).model.keptMasked, [{ from: 0, to: at }], 'the control: a step\'s place at its end');
    assert.deepEqual(readCompletion(model([{ from: at, to: prompt.length }])).model.keptMasked, [{ from: at, to: prompt.length }], 'the control: a step\'s place at its start, the prompt\'s end its end');
    const two = [{ from: 0, to: 3 }, { from: 3, to: thread.to }, { from: at, to: prompt.length }];
    assert.deepEqual(readCompletion(model(two)).model.keptMasked, two, 'the control: parts in order, one at another\'s end');
    for (const inner of [[{ from: 0, to: at + 1 }], [{ from: 0, to: prompt.length }]]) {
        assert.deepEqual(readCompletion(model(inner, { amountsAt: prompt.length - 1 })).model.keptMasked, inner, 'a step\'s place or the amounts\' within a part');
    }
    assert.equal(readCompletion(model(undefined)).model.keptMasked, undefined, 'none where the thread is read in clear');
    const inside = prompt.indexOf('\u{1F600}') + 1;
    const one = (part: unknown, over: object = {}) => model([part], over);
    for (const body of [model([thread], { purpose: 'reason' }), one({ from: 3, to: 3 }), one({ from: 4, to: 3 }), one({ from: 0, to: prompt.length + 1 }, { written: undefined, amountsAt: undefined }),
        one({ from: inside, to: thread.to }), one({ from: 0, to: inside }),
        one({ from: -1, to: 3 }), one({ from: 0.5, to: 3 }), one({ from: '0', to: 3 }), one({ from: 0 }), one({ from: 0, to: 3, at: 1 }), one([0, 3]), model(thread), model([]),
        model([{ from: 0, to: 4 }, { from: 3, to: 6 }]), model([{ from: at, to: prompt.length }, thread]), model([thread, null])]) {
        assert.throws(() => readCompletion(body), MalformedCall, JSON.stringify(body.model.keptMasked));
    }
});

// @lesson -- red with the remember tool offered apart from what its facts are sealed with (readers.ts, readCompletion's `remember` and
// `facts`): a completion that offers it cannot seal a fact, or one that seals facts its model is never offered the tool for.
test('@lesson a chat turn\'s remember tool is offered with what its facts are sealed with, both or neither, said true, never at a release, its speaker one of the speakers, what she said before, her turns and the offers she answers, texts each, and the turn\'s tags marked a person\'s, Tier 3 tags whole', () => {
    const facts = { epochKeys: [], currentEpoch: 3, speaker: 'person', spoken: { turns: ['I grow herbs.'], offers: ['The sum is fourteen.'] }, personal: ['[AMOUNT_0123456789abcdef_1]'] };
    const read = readCompletion({ ...COMPLETION, model: { ...COMPLETION.model, remember: true }, facts });
    assert.deepEqual([read.model.remember, read.facts], [true, facts]);
    const told = (over: Record<string, unknown>) => ({ ...COMPLETION, model: { ...COMPLETION.model, remember: true }, facts: { ...facts, ...over } });
    const wrong: unknown[] = [
        { ...COMPLETION, model: { ...COMPLETION.model, remember: true } }, { ...COMPLETION, facts }, { ...COMPLETION, model: { ...COMPLETION.model, remember: 'true' }, facts },
        told({ speaker: 'robot' }), told({ extra: 1 }), told({ spoken: undefined }), told({ spoken: { turns: [] } }), told({ spoken: { turns: [], offers: [], extra: 1 } }),
        told({ spoken: { turns: [7], offers: [] } }), told({ spoken: { turns: [], offers: 'The sum.' } }), told({ personal: undefined }), told({ personal: '[AMOUNT_0123456789abcdef_1]' }),
        told({ personal: ['[PERSON_0123456789abcdef]'] }), told({ personal: ['[AMOUNT_0123456789abcdef_1] '] }), told({ personal: ['AMOUNT'] }),
    ];
    for (const body of wrong) assert.throws(() => readCompletion(body), MalformedCall, JSON.stringify(body).slice(0, 160));
    assert.equal(readCompletion(COMPLETION).facts, undefined, 'the control: a search\'s completion, no tool and no facts');
});

/** A list's call as the core builds one: an identity of one form, two records of pairs asked, an input and a first writing. */
const [LA, LB, LN] = ['0a'.repeat(8), '0b'.repeat(8), '1'.repeat(16)];
const LISTED = { identity: LA, type: 'PERSON', tag: `[PERSON_${LA}]`, root: LA, members: [LA], documents: 1, passages: 1, writings: 1, forms: 1 };
const LIST_PAGE = { generation: 1, data: [LISTED], nextCursor: null, pairs: 2, presentation: { requested: 'clear', effective: 'app_encrypted.v1' } };
const LIST_CALL = {
    workspace: 'prj_a', proof: 'p.r.s', body: Buffer.from('{"consent":{"mode":"clear"}}').toString('base64url'), clientKey: 'A'.repeat(43), result: JSON.stringify(LIST_PAGE),
    forms: [[LN]], rendering: { policy: { forbidden: [], released: [], key: null, app: null, host: null }, rows: [], writings: [], wraps: [], names: [], released: null },
    pairs: { count: 2, state: 'c3RhdGU', roots: [], inputs: [[LA, LB]], firsts: [[LA, LN]] },
};

// @lesson -- red with any rule of the list's reader taken out (server/readers.ts, readIdentityList, pairsOf, idPairOf): a call of another
// form read as a list's, its pairs or its slots not its page's.
test('@lesson a list\'s call is read exactly: its proof and body within their bounds, the key\'s thumbprint, a masked page of identities of a name\'s type, one namespace a slot, a rendering of no row, its pairs 1 to a page\'s as many as the page says, each input in order and a name\'s first writing once; anything else a malformed call', () => {
    const read = readIdentityList(LIST_CALL);
    assert.deepEqual([read.page, read.forms, read.pairs?.count, [...read.pairs!.firsts]], [[{ id: LA, type: 'PERSON', forms: 1 }], [[LN]], 2, [[LA, LN]]], 'the control: read');
    const result = (change: Record<string, unknown>) => ({ result: JSON.stringify({ ...LIST_PAGE, ...change }) });
    const pairs = (change: Record<string, unknown>) => ({ pairs: { ...LIST_CALL.pairs, ...change } });
    for (const [why, change] of [
        ['no proof', { proof: '' }], ['a body of no base64url', { body: 'b o d y' }], ['an empty body', { body: '' }],
        ['a body past its bound', { body: Buffer.alloc(LIST_BODY_MOST_BYTES + 1, 0x41).toString('base64url') }], ['a key of no thumbprint', { clientKey: 'k' }],
        ['a page of no JSON', { result: '{' }], ['a page holding values', result({ data: [{ ...LISTED, values: [] }] })],
        ['an identity of no id', result({ data: [{ ...LISTED, identity: 'x' }] })], ['an identity of no name\'s type', result({ data: [{ ...LISTED, type: 'CARD' }] })],
        ['slots for another count of identities', { forms: [[LN], [LN]] }], ['an identity\'s slots of another count', { forms: [[LN, LN]] }], ['a slot of no namespace', { forms: [['x']] }],
        ['a rendering of a row', { rendering: { ...LIST_CALL.rendering, rows: [null] } }], ['a page of another count of pairs', result({ pairs: 3 })],
        ['no pair asked', { ...pairs({ count: 0 }), ...result({ pairs: 0 }) }], ['pairs past a page\'s', { ...pairs({ count: LIST_PAIRS_MOST + 1 }), ...result({ pairs: LIST_PAIRS_MOST + 1 }) }],
        ['an input out of order', pairs({ inputs: [[LB, LA]] })], ['an input of three ids', pairs({ inputs: [[LA, LB, LN]] })],
        ['a name\'s first writing twice', pairs({ firsts: [[LA, LN], [LA, LB]] })], ['a first writing of no namespace', pairs({ firsts: [[LA, 'x']] })],
    ] as const) assert.throws(() => readIdentityList({ ...LIST_CALL, ...change }), MalformedCall, why);
});

// @lesson -- red with a known name's word keys read of no grammar, or on a name no person's (readers.ts, knownOf; packages/masker-wire,
// isWordKeys): a word of an organization's name, or a key of another kind, read by a question as a person's.
test('@lesson a known name\'s word keys are read as a person\'s alone, eight of their grammar, each once; any other a malformed call', () => {
    const key = (n: number) => `mw1_${n.toString(16).padStart(64, '0')}`;
    const keys = (n: number) => Array.from({ length: n }, (_, k) => key(k));
    const id = 'a'.repeat(16);
    const known = (k: unknown) => readQuestionMask({ ...QUESTION, knownIdentities: [k] }).knownIdentities;
    assert.deepEqual(known({ id, type: 'PERSON', words: keys(8) }), [{ id, type: 'PERSON', words: keys(8) }]);
    assert.deepEqual(known({ id, type: 'PERSON' }), [{ id, type: 'PERSON' }], 'none: a name its claim gave none');
    for (const other of [{ id, type: 'ORGANIZATION', words: keys(8) }, { id, type: 'PERSON', words: [] }, { id, type: 'PERSON', words: keys(2) },
        { id, type: 'PERSON', words: [...keys(7), key(1)] }, { id, type: 'PERSON', words: keys(9) }, { id, type: 'PERSON', words: [...keys(7), `ml1_${'0'.repeat(64)}`] },
        { id, type: 'PERSON', words: key(1) }]) {
        assert.throws(() => known(other), MalformedCall, JSON.stringify(other).slice(0, 60));
    }
});

// @lesson -- red with a letter read beside another id than its own, or as a type of no name's (readers.ts, vocabularyOfCall): a word would be written under a
// tag whose type is another name's, and shown, or kept, by that type's exit; red with an id that is no name's counted among the first names (tags/vocabulary.ts,
// heldNamesOf): a name that few texts show would be read before the tags it must leave alone.
test('@lesson a summary\'s letters say the type of each id that is a name\'s, in the ids\' order, and nothing of any other, and which names come first; of another count or of no such letter, the core\'s defect', () => {
    const TURN = { ...QUESTION, epochKeys: [], anchors: [], context: { ...QUESTION.context, operation: 'chat' } }, some = [id(1), id(2), id(3), id(4)];
    const of = (types: unknown) => ({ entries: [], keys: [], ids: some, types });
    for (const read of [readQuestionMask({ ...QUESTION, vocabulary: of('L-PO') }), readTurnMask({ ...TURN, vocabulary: of('L-PO') })]) {
        assert.deepEqual([[...read.vocabulary.ids], [...read.vocabulary.names!.types]], [some, [[id(1), 'LOCATION'], [id(3), 'PERSON'], [id(4), 'ORGANIZATION']]]);
        assert.deepEqual([...read.vocabulary.names!.first], [id(1), id(3), id(4)]);
    }
    // The first of them, those that more texts show, are told apart here, once for the call: of the ids that are names, as many as VOCABULARY_NAMES_FIRST.
    const many = Array.from({ length: VOCABULARY_NAMES_FIRST + 3 }, (_, n) => id(n + 1)), letters = `-${'P'.repeat(VOCABULARY_NAMES_FIRST + 2)}`;
    const { types, first } = readQuestionMask({ ...QUESTION, vocabulary: { ...of(letters), ids: many } }).vocabulary.names!;
    assert.deepEqual([types.size, [...first]], [VOCABULARY_NAMES_FIRST + 2, many.slice(1, VOCABULARY_NAMES_FIRST + 1)]);
    for (const odd of ['L-P', 'L-PO-', 'L-PX', 'l-po', ['L', '-', 'P', 'O'], 4, null]) assert.throws(() => readTurnMask({ ...TURN, vocabulary: of(odd) }), MalformedCall, JSON.stringify(odd));
});
