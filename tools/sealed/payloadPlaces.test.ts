// Where a sealed request is off its form, through the core's real sealed routes and the masker's real server: the masker's reader, which
// alone opens the payload, says the place, and the core answers it in the words the edge and the SDKs say it in
// (packages/surface/src/payloadForms.ts). A write's, a typed write's, a search's, a turn's, a history's and a tool's: a member off its form,
// one not declared, a consent its operation does not take, a text that is no well-formed Unicode and a first Space that is not the
// envelope's. The code and the status are what they were, the place is on the core's line and on the masker's, and nothing of what was
// written is anywhere: the texts, and the names a caller writes of their own, are looked for in every row, line and answer. Each member of
// each payload, in each wrong form of it, is tools/clients/payloadPlaces.test.ts's, by the readers the two doors share.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { credentialDigest, generateReplyKey } from '../../packages/client/src/index.ts';
import type { PayloadRefusal } from '../../packages/masker-wire/src/index.ts';
import { markIssue, payloadIssue, type PayloadName } from '../../packages/surface/src/payloadForms.ts';
import { honestHeader, sealEnvelope as sealByHand } from '../../services/masker/src/envelope/testing/seal.ts';
import { OWN_NAMES } from '../clients/testing/wrongPayloads.ts';
import { CONVERSATIONS_TARGET, PROJECT, SEARCH_TARGET, SPACE, TARGET, newMemoryId, sealedWorld, spaceOf, toolTarget, turnTarget, type SealedWorld } from './testing/world.ts';

const WAITS = { timeout: 120_000 };
const [NAME, CYRILLIC, HAN] = OWN_NAMES;
/** Half of a surrogate pair, which JSON carries and no text of well-formed Unicode holds, with a word beside it. */
const HALF = `${NAME} \ud800`;
const PAGE = { sourceDoc: 'pdf_0123456789abcdef', pageNumber: '2', docType: 'pdf' };

/** A request with one thing wrong: what, its payload and its envelope's members over the honest ones, where it is, and the place its lines name. */
type Case = readonly [what: string, payload: unknown, over: Readonly<Record<string, unknown>>, refused: PayloadRefusal, place: string];

/** A request sealed by hand, past what a client's sealer holds, and posted: its envelope's members over an honest one's of `op`, one undefined taken away. */
async function posted(world: SealedWorld, session: Awaited<ReturnType<SealedWorld['signIn']>>, target: string, payload: unknown, members: Readonly<Record<string, unknown>> & { readonly op: 'ingest' | 'search' | 'chat' | 'history' | 'records' }, change = (envelope: string): string => envelope) {
    const idk = randomUUID();
    const header = honestHeader({ ws: PROJECT, sp: [SPACE], sid: await credentialDigest(session.bearer), idk, now: Math.floor(world.h.clock.now() / 1000), op: members.op });
    const keyed = members.op === 'ingest' || members.op === 'chat';
    const envelope = change(sealByHand({ to: world.ingress, payload, header: { ...header, ...(keyed ? {} : { idk: undefined }), ...(members.op === 'ingest' ? {} : { rpk: (await generateReplyKey()).publicJwk }), ...members } }));
    return world.post({ bearer: session.bearer, envelope, target, idempotencyKey: keyed ? idk : null, key: session.key });
}

// @lesson -- red with the masker's refusal carrying no place, or the core's answer or either line leaving it out: a client is told to seal
// again what it sealed as it should, and no line says which member was wrong.
test('@lesson a sealed request off its form is refused 400 envelope_invalid at the place that is wrong, in the edge\'s words, whatever it asks: a member, one not declared, the consent, a text the masking cannot take, a first Space that is not its envelope\'s; the place on both lines, and nothing of what was written anywhere', WAITS, async (t: TestContext) => {
    const world = await sealedWorld(t);
    const session = await world.signIn();
    const other = await spaceOf(world, 'other', ['member']);
    const conversationId = await world.conversation(session);
    const invalid = (path: string, position?: number): PayloadRefusal => ({ path, code: position === undefined ? 'payload_invalid' : 'unrecognized_keys', ...(position === undefined ? {} : { position }) });
    const consent: PayloadRefusal = { path: '/consent', code: 'consent_invalid' };
    const halved = (path: string): PayloadRefusal => ({ path, code: 'mask_input_refused' });
    const mismatched: PayloadRefusal = { path: '/spaces/0', code: 'space_mismatch' };
    const noConsent = { consent: undefined };
    const clear = { consent: { mode: 'clear' } };
    const [declared] = await world.h.scratch.sql<Array<{ id: string }>>`INSERT INTO core.record_types (project_id, type_name, version, origin, description, fields, unit_key, succession, subject, state, personal_values)
        VALUES (${PROJECT}, 'berth_lease', 1, 'declared', 'A berth let.', ${world.h.scratch.sql.json([{ name: 'berth', type: 'string', description: 'The berth let.', required: true }])}, ${world.h.scratch.sql.json(['berth'])},
            'state', ${world.h.scratch.sql.json([['berth']])}, 'open', ${world.h.scratch.sql.json([])}) RETURNING type_id AS id`;
    const type = { id: declared!.id, version: 1 };
    const write = (over: Readonly<Record<string, unknown>> = {}) => ({ memoryId: newMemoryId(), content: 'The depot moved.', ...over });
    const search = { question: 'Where is the depot?', spaces: [SPACE] };
    const records = { spaces: [SPACE], type: 'berth_lease' };
    const bound = { conv: conversationId, csp: SPACE };
    const doors: ReadonlyArray<readonly [PayloadName, string, Parameters<typeof posted>[4], readonly Case[]]> = [
        ['ingest', TARGET, { op: 'ingest' }, [
            ['the speaker', write({ speaker: NAME }), {}, invalid('/speaker'), '/speaker'],
            ['a member not declared', write({ [NAME]: HAN }), {}, invalid('', 2), ''],
            ['a page\'s kind', write({ provenance: { ...PAGE, docType: 5, pages: NAME } }), {}, invalid('/provenance/docType'), '/provenance/docType'],
            ['the consent clear', write(), clear, consent, '/consent'],
            ['no consent', write(), noConsent, consent, '/consent'],
            ['a content of half a pair', write({ content: HALF }), {}, halved('/content'), '/content'],
            ['a record of a typed write', { memoryId: newMemoryId(), type, records: [{ berth: 'a' }, NAME] }, { sel: `${type.id}@1` }, invalid('/records/1'), '/records/*'],
        ]],
        ['search', SEARCH_TARGET, { op: 'search' }, [
            ['the limit', { ...search, limit: NAME }, {}, invalid('/limit'), '/limit'],
            ['a field', { ...search, fields: [NAME] }, {}, { path: '/fields', code: 'fields_invalid' }, '/fields'],
            ['a Space', { ...search, spaces: [SPACE, CYRILLIC] }, {}, invalid('/spaces/1'), '/spaces/*'],
            ['no consent', search, noConsent, consent, '/consent'],
            ['a question of half a pair', { ...search, question: HALF }, {}, halved('/question'), '/question'],
            ['another Space first', { ...search, spaces: [other, SPACE] }, {}, mismatched, '/spaces/*'],
        ]],
        ['chat', turnTarget(conversationId), { op: 'chat', ...bound, msg: newMemoryId(), want: 'rows' }, [
            ['the text', { text: { [NAME]: HAN } }, {}, invalid('/text'), '/text'],
            ['no consent', { text: 'The depot moved.' }, noConsent, consent, '/consent'],
            ['a text of half a pair', { text: HALF }, {}, halved('/text'), '/text'],
        ]],
        ['history', `${CONVERSATIONS_TARGET}/${conversationId}/history`, { op: 'history', ...bound, ...clear }, [
            ['a member not declared', { [CYRILLIC]: HAN }, {}, invalid('', 0), ''],
        ]],
        ['records', toolTarget('records'), { op: 'records' }, [
            ['the type', { ...records, type: NAME }, {}, invalid('/type'), '/type'],
            ['no consent', records, noConsent, consent, '/consent'],
            ['a name no field has', { ...records, where: { doc: 'a', berth: [NAME], [NAME]: HAN } }, {}, invalid('/where', 2), '/where/{}'],
            ['a value under a field of the caller\'s', { ...records, where: { berth: 'a', status: [NAME] } }, {}, { path: '/where', code: 'payload_invalid', position: 1 }, '/where/{}'],
            ['a column\'s name of half a pair', { ...records, type: 'table_line', where: { cell: { [HALF]: 'a' } } }, {}, { path: '/where/cell', code: 'mask_input_refused', position: 0 }, '/where/cell/{}'],
            ['a field\'s value of half a pair', { ...records, where: { berth: HALF } }, {}, { path: '/where', code: 'mask_input_refused', position: 0 }, '/where/{}'],
            ['another Space first', { ...records, spaces: [other, SPACE] }, {}, mismatched, '/spaces/*'],
        ]],
    ];
    let refusals = 0;
    for (const [of, target, honest, cases] of doors) {
        for (const [what, payload, over, refused, place] of cases) {
            const at = `${of}, ${what}`;
            const [lines, maskerLines] = [world.h.lines.length, world.maskerLines.length];
            const answer = await posted(world, session, target, payload, { ...honest, ...over });
            assert.deepEqual([answer.status, answer.body.code, answer.body.retryable, answer.body.action], [400, 'envelope_invalid', false, 'fix_request'], at);
            assert.deepEqual(answer.body.issues, [payloadIssue(of, refused)], `${at}: its place and its form`);
            assert.ok(typeof answer.body.issues?.[0]?.message === 'string', `${at}: in words`);
            assert.equal((answer.outcome as { readonly place?: string }).place, place, `${at}: on the core's outcome`);
            assert.ok(world.h.lines.slice(lines).some((line) => JSON.stringify(line).includes(`"place":${JSON.stringify(place)}`)), `${at}: on the core's line: ${JSON.stringify(world.h.lines.slice(lines))}`);
            assert.ok(world.maskerLines.slice(maskerLines).some((line) => line.includes(`"place":${JSON.stringify(place)}`)), `${at}: on the masker's: ${world.maskerLines.slice(maskerLines).join('')}`);
            refusals += 1;
        }
    }
    assert.equal(refusals, 24);
    for (const name of OWN_NAMES.slice(0, 3)) assert.deepEqual(await world.holding(name), [], `${name}: in no row, no line, no answer`);
});

// @lesson -- red with a consent that is no mode alone answered as an envelope of no form (packages/seal/src/gbenv.ts): whoever seals by hand is told to
// seal as the clients do, where the edge names their consent. The header that holds it is in the clear: the core reads it as it always did, and
// the masker is asked nothing. Red too with a mark's pad told the form of its names, which is theirs already.
test('@lesson a consent of no form in a sealed request\'s header is named as the edge names it, whatever it asks, the envelope not opened for it; and a mark refused for its pad is said at the pad, in words of its own', WAITS, async (t: TestContext) => {
    const world = await sealedWorld(t);
    const session = await world.signIn();
    const conversationId = await world.conversation(session);
    const bound = { conv: conversationId, csp: SPACE };
    const search = { question: 'Where is the depot?', spaces: [SPACE] };
    const doors: ReadonlyArray<readonly [PayloadName, string, unknown, Parameters<typeof posted>[4]]> = [
        ['ingest', TARGET, { memoryId: newMemoryId(), content: 'The depot moved.' }, { op: 'ingest' }], ['search', SEARCH_TARGET, search, { op: 'search' }],
        ['chat', turnTarget(conversationId), { text: 'The depot moved.' }, { op: 'chat', ...bound, msg: newMemoryId(), want: 'rows' }], ['history', `${CONVERSATIONS_TARGET}/${conversationId}/history`, {}, { op: 'history', ...bound }],
        ['records', toolTarget('records'), { spaces: [SPACE], type: 'table_line' }, { op: 'records' }],
    ];
    for (const [of, target, payload, members] of doors) {
        for (const consent of [{ mode: 'open' }, { mode: 'masked', [NAME]: HAN }, [CYRILLIC], 'clear']) {
            const at = `${of}, ${JSON.stringify(consent)}`;
            const asked = world.maskerLines.length;
            const answer = await posted(world, session, target, payload, { ...members, consent });
            assert.deepEqual([answer.status, answer.body.code, answer.body.action, answer.body.issues], [400, 'envelope_invalid', 'fix_request', [payloadIssue(of, { path: '/consent', code: 'consent_invalid' })]], at);
            assert.deepEqual([answer.outcome, world.maskerLines.length], [{ refusal: 'consent_invalid', place: '/consent' }, asked], `${at}: on the core's line, the masker asked nothing`);
        }
    }
    for (const [payload, issue] of [[{ ...search, clear: ['Quay'] }, markIssue('invalid', '/pad')], [{ ...search, clear: ['Quay', 'Quay'], pad: '0' }, markIssue('invalid')]] as const) {
        const answer = await posted(world, session, SEARCH_TARGET, payload, { op: 'search' });
        assert.deepEqual([answer.status, answer.body.code, answer.body.issues], [400, 'clear_refused', [issue]], JSON.stringify(payload));
    }
    for (const name of OWN_NAMES.slice(0, 3)) assert.deepEqual(await world.holding(name), [], `${name}: in no row, no line, no answer`);
});

// @lesson -- red with what has no place given one, or with its next step naming a place its issues do not.
test('@lesson what the client cannot correct by a place keeps none: an envelope that does not open, one of no reply key, one of no operation\'s key', WAITS, async (t: TestContext) => {
    const world = await sealedWorld(t);
    const session = await world.signIn();
    const write = { memoryId: newMemoryId(), content: 'The depot moved.' };
    const touched = (envelope: string): string => envelope.split('.').map((part, n) => (n !== 3 ? part : `${part.startsWith('A') ? 'B' : 'A'}${part.slice(1)}`)).join('.');
    for (const [what, target, payload, members, change] of [
        ['an envelope that does not open', TARGET, write, { op: 'ingest' }, touched],
        ['an envelope of no operation\'s key', TARGET, write, { op: 'ingest', idk: undefined }, undefined],
        ['a search of no reply key', SEARCH_TARGET, { question: 'Where?', spaces: [SPACE] }, { op: 'search', rpk: undefined }, undefined],
    ] as const) {
        const answer = await posted(world, session, target, payload, members, change);
        assert.ok(answer.status === 400 && answer.body.issues === undefined, `${what}: ${JSON.stringify(answer.body)}`);
        assert.equal((answer.outcome as { readonly place?: string } | undefined)?.place, undefined, what);
    }
});
