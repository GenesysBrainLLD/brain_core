// Where a payload is wrong, said alike at every door (packages/surface/src/payloadForms.ts): by the reader of the sealed envelope, by the
// edge's, which reads the same payload in plain, and by the SDK, which holds some members before it seals. Each of a payload's members, in
// each wrong form of it (testing/wrongPayloads.ts), is refused at the place written there, with the form that stands at that place; and no
// door says a word of what was written, a name of the caller's own least of all. The Python SDK says the same by the common vectors
// (tools/clients/vectors.ts), and what reaches the wire and the lines is tools/sealed/payloadPlaces.test.ts's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { OpenedToolName, PayloadRefusal } from '../../packages/masker-wire/src/index.ts';
import { GenesysBrain, GenesysBrainError, OPERATIONS, SCHEMAS, generateClientKey, type OperationId } from '../../packages/sdk/src/index.ts';
import { deref, isObject, resolverOf, unknownMember, type Json } from '../../packages/surface/src/jsonSchema.ts';
import { PAYLOAD_FORMS, PAYLOAD_PLACES, markIssue, payloadIssue, payloadPlace, placeLogged, type PayloadName } from '../../packages/surface/src/payloadForms.ts';
import { MaskerRefused } from '../../services/masker/src/calls/refusal.ts';
import { CLEAR_WIDTH } from '../../packages/seal/src/formats.ts';
import { readEdgeIdentityList, readEdgeIngest, readEdgeSearch } from '../../services/masker/src/edge/request.ts';
import { readChatPayload, readHistoryPayload, readIngestPayload, readQuestionPayload, readToolPayload } from '../../services/masker/src/envelope/payload.ts';
import { CLIENT_STEPS } from '../../packages/surface/src/problems.ts';
import { CONDITIONS, MARK_CONDITIONS } from './testing/readerConditions.ts';
import { OWN_NAMES, PAYLOADS, SPACE } from './testing/wrongPayloads.ts';

const bytesOf = (payload: unknown): Uint8Array => (payload instanceof Uint8Array ? payload : new TextEncoder().encode(JSON.stringify(payload)));

/** What the envelope's reader refuses of a payload, its places; null where it takes it. */
function sealedOf(of: string, payload: unknown): readonly PayloadRefusal[] | null {
    const read = { ingest: readIngestPayload, search: readQuestionPayload, chat: readChatPayload, history: readHistoryPayload }[of] ?? ((bytes: Uint8Array) => readToolPayload(of as OpenedToolName, bytes));
    try {
        read(bytesOf(payload));
        return null;
    } catch (error) {
        assert.ok(error instanceof MaskerRefused && error.code === (error.issues?.[0]?.code === 'fields_invalid' ? 'fields_invalid' : 'payload_invalid'), String(error));
        return error.issues as readonly PayloadRefusal[];
    }
}

/** A body refused at the edge with this issue and no other, its place the one the edge's line names. */
function edgeSays(of: 'ingest' | 'search', value: unknown, issue: Readonly<Record<string, unknown>>, place: string, at: string): void {
    const read = of === 'ingest' ? readEdgeIngest(value) : readEdgeSearch(value);
    assert.ok(!read.ok, `${at}: refused at the edge`);
    const { code, issues } = read.answer.body as { readonly code: string; readonly issues: ReadonlyArray<Record<string, unknown>> };
    assert.deepEqual([code, issues, read.answer.place], ['invalid_request', [issue], place], `${at}: as the sealed door says it`);
}

test('@lesson each member of each payload off its form is refused at its place, with the form that stands there, the same by the envelope\'s reader and the edge\'s; a right one is taken; no word of what was written', () => {
    let read = 0;
    for (const { of, what, right, wrongs } of PAYLOADS) {
        assert.equal(sealedOf(of, right), null, `${what}: the control`);
        for (const wrong of wrongs) {
            const at = `${what}, ${wrong.what}: ${JSON.stringify(wrong.payload).slice(0, 160)}`;
            const places = sealedOf(of, wrong.payload);
            assert.ok(places !== null, `${at}: refused`);
            assert.deepEqual(places.map(({ path, position }) => [path, position]), [[wrong.path, wrong.position]], at);
            const issue = payloadIssue(of as PayloadName, places[0]!);
            assert.ok(issue !== null && issue.message.length > 0 && issue.message.length <= 200, `${at}: its form, within an issue's bound`);
            assert.ok(PAYLOAD_PLACES.includes(placeLogged(places[0]!)), `${at}: a place a line may name`);
            for (const name of OWN_NAMES) assert.ok(!JSON.stringify([places, issue, placeLogged(places[0]!)]).includes(name), `${at}: ${name} said`);
            read += 1;
            // The edge takes no typed write, and counts the consent beside the payload's members: none is given here.
            if (!['ingest', 'search'].includes(of) || 'records' in right) continue;
            // Under the edge's own codes: one for whatever is wrong with a member, whichever it is.
            edgeSays(of as 'ingest' | 'search', wrong.payload, { ...issue, code: wrong.path === '' ? issue.code : 'payload_invalid' }, placeLogged(places[0]!), at);
        }
    }
    assert.ok(read > 500, `${read} wrong payloads read`);
    for (const whole of [5, OWN_NAMES[0], [OWN_NAMES[1]], null]) {
        for (const body of ['ingest', 'search'] as const) {
            const places = sealedOf(body, whole);
            assert.deepEqual(places, [{ path: '', code: 'payload_invalid' }], JSON.stringify(whole));
            edgeSays(body, whole, { ...payloadIssue(body, places[0]!)!, code: 'invalid_type' }, '', JSON.stringify(whole));
        }
    }
});

test('@lesson what the SDK meets before it seals it refuses at the place and in the words the masker does, its issue in the error and its words in the detail', async () => {
    const sent: string[] = [];
    const client = new GenesysBrain({
        endpoint: 'https://api.example.test', credential: { kind: 'apiKey', bearer: `gbk_${'A'.repeat(43)}`, clientKey: await generateClientKey() },
        fetch: (async (url: unknown) => { sent.push(String(url)); throw new TypeError('TEST: no request'); }) as typeof globalThis.fetch,
    });
    const scope = { projectId: `prj_${'5f'.repeat(12)}`, spaceId: SPACE, conversationId: `conv_${'6a'.repeat(12)}`, want: 'rows' };
    const met = new Map<string, number>();
    for (const { of, what, operationId, right, wrongs } of PAYLOADS) {
        const beside = of === 'ingest' ? ['projectId', 'spaceId'] : of === 'chat' ? ['projectId', 'spaceId', 'conversationId', 'want'] : of === 'history' ? ['projectId', 'spaceId', 'conversationId'] : ['projectId'];
        for (const wrong of wrongs) {
            const at = `${what}, ${wrong.what}`;
            const error = await client.call(operationId as never, { ...Object.fromEntries(beside.map((name) => [name, scope[name as keyof typeof scope]])), ...wrong.payload } as never).then(() => null, (thrown: unknown) => thrown);
            assert.ok(error instanceof GenesysBrainError && error.status === null, `${at}: ${String(error)}`);
            for (const name of OWN_NAMES) assert.ok(!JSON.stringify(error.toProblem()).includes(name) && !error.message.includes(name), `${at}: ${name} said`);
            // Of two at once the SDK, which holds some members alone, may meet the other first.
            if (wrong.what.startsWith('two at once')) continue;
            const issues = error.problem?.issues as ReadonlyArray<{ readonly path: string; readonly message: string; readonly position?: number }> | undefined;
            // What it does not hold it would seal, for the masker to refuse; a name it does not take, or one missing, is the call's. Any other says where.
            if (error.code === 'anchor_missing' || error.nextStep === CLIENT_STEPS.input_missing || error.nextStep === CLIENT_STEPS.input_unknown) continue;
            assert.ok(issues !== undefined, `${at}: ${error.message}`);
            assert.deepEqual(issues, sealedOf(of, wrong.payload)!.map((place) => payloadIssue(of as PayloadName, place)), `${at}: as the masker refuses it`);
            assert.ok(error.detail?.endsWith(issues[0]!.message), `${at}: ${error.detail}`);
            met.set(what, (met.get(what) ?? 0) + 1);
        }
        // What stands in the envelope's header, or under a code of its own: a read's consent, and a mark. One past its width is sdk.test.ts's.
        const takes = (member: string) => OPERATIONS[operationId as OperationId].inputs.some(({ name }) => name === member);
        const beyond: Array<readonly [string, unknown, unknown]> = takes('consent')
            ? [['consent', { mode: 'clear', [OWN_NAMES[0]]: true }, { path: '/consent', code: 'consent_invalid', message: PAYLOAD_FORMS[of as PayloadName]['/consent'] }]] : [];
        if (takes('clear')) for (const clear of [[], ['a', 'a'], OWN_NAMES[0]]) beyond.push(['clear', clear, markIssue('invalid')]);
        for (const [member, value, issue] of beyond) {
            const given = { ...Object.fromEntries(beside.map((name) => [name, scope[name as keyof typeof scope]])), ...right, [member]: value };
            const error = await client.call(operationId as never, given as never).then(() => null, (thrown: unknown) => thrown);
            assert.ok(error instanceof GenesysBrainError && error.status === null, `${what}, ${member}: ${String(error)}`);
            assert.deepEqual([error.problem?.issues, error.detail], [[issue], `${operationId}'s ${member}: ${(issue as { readonly message: string }).message}`], `${what}, ${member}: as the core refuses it`);
            assert.ok(!error.message.includes(OWN_NAMES[0]));
        }
    }
    assert.deepEqual(sent, [], 'no request');
    for (const { what, of } of PAYLOADS) if (!['history'].includes(of) && what !== "a document's page") assert.ok((met.get(what) ?? 0) > 0, `${what}: some of its members held before it is sealed`);
});

// @lesson -- red with a condition of a reader's left out of the words said at its place (packages/surface/src/payloadForms.ts): a page's version with
// no pages told that each member is a string, a row's id of emoji told how many characters, a cell of 0.00000001 told that a number is taken.
test('@lesson each condition a reader of a payload holds, broken alone, is said at its place in words that say that condition; the same payload put right as they say is taken', () => {
    for (const { of, what, off, path, position, says, mended } of CONDITIONS) {
        const places = sealedOf(of, off);
        assert.ok(places !== null, `${of}, ${what}: refused`);
        assert.deepEqual(places.map((place) => [place.path, place.position]), [[path, position]], `${of}, ${what}`);
        const message = payloadIssue(of as PayloadName, places[0]!)!.message;
        assert.match(position === undefined ? message : message.replace(/^the member at place [0-9]+, from 0: /u, ''), says, `${of}, ${what}`);
        assert.ok(message.length <= 200, `${of}, ${what}: ${message.length}: within an issue's bound`);
        assert.equal(sealedOf(of, mended), null, `${of}, ${what}: put right, it is taken`);
    }
    // A mark's: its names' form, or its pad's, which the sealed door alone takes.
    const padOf = (clear: unknown): string => '0'.repeat(Math.max(0, CLEAR_WIDTH - new TextEncoder().encode(JSON.stringify(clear ?? [])).length));
    const marked = (clear: unknown, pad: unknown) => ({ question: 'Where is the quay?', spaces: [SPACE], ...(clear === undefined ? {} : { clear }), ...(pad === undefined ? {} : { pad }) });
    for (const { what, clear, pad, path, says, mended } of MARK_CONDITIONS) {
        const right = padOf(clear);
        const refused = ((): MaskerRefused | null => {
            try { readQuestionPayload(bytesOf(marked(clear, pad === undefined ? right : pad(right)))); return null; } catch (error) { return error as MaskerRefused; }
        })();
        assert.ok(refused instanceof MaskerRefused && refused.code === 'clear_invalid', `a mark, ${what}: ${String(refused)}`);
        assert.equal((refused.issues as readonly PayloadRefusal[] | null)?.[0]?.path ?? '/clear', path, `a mark, ${what}`);
        assert.match(markIssue('invalid', path).message!, says, `a mark, ${what}`);
        assert.deepEqual(readQuestionPayload(bytesOf(marked(mended, padOf(mended)))).clear, mended, `a mark, ${what}: put right, it is taken`);
    }
    // A consent, which the edge reads in its body and the sealed door in its header (tools/sealed/payloadPlaces.test.ts); and a list's pairs.
    const consents: ReadonlyArray<readonly [(body: unknown) => { readonly ok: boolean }, Readonly<Record<string, unknown>>, unknown, RegExp, unknown]> = [
        [readEdgeIngest, { memoryId: '0'.repeat(32), content: 'a' }, { mode: 'clear' }, /^\{mode: masked\}, and no other member/u, { mode: 'masked' }], [readEdgeIngest, { memoryId: '0'.repeat(32), content: 'a' }, { mode: 'masked', model: 'a' }, /no other member/u, { mode: 'masked' }],
        [readEdgeSearch, { question: 'a', spaces: [SPACE] }, { mode: 'open' }, /^\{mode: masked\} or \{mode: clear\}/u, { mode: 'clear' }], [readEdgeSearch, { question: 'a', spaces: [SPACE] }, { mode: 'clear', model: 'a' }, /no other member$/u, { mode: 'clear' }],
        [readEdgeIdentityList, {}, 'clear', /^\{mode: masked\} or \{mode: clear\}/u, { mode: 'clear' }],
    ];
    const issueOf = (read: { readonly ok: boolean }) => ((read as unknown as { readonly answer: { readonly body: { readonly issues: ReadonlyArray<{ readonly path: string; readonly message: string }> } } }).answer.body.issues)[0]!;
    for (const [read, body, consent, says, mended] of consents) {
        const issue = issueOf(read({ ...body, consent }));
        assert.equal(issue.path, '/consent');
        assert.match(issue.message, says, JSON.stringify(consent));
        assert.ok(read({ ...body, consent: mended }).ok, JSON.stringify(mended));
    }
    for (const [pairs, says, mended] of [[-1, /of 0 to/u, 0], [101, /to 100,/u, 100], [1.5, /^A whole number/u, 1]] as const) {
        const issue = issueOf(readEdgeIdentityList({ pairs }));
        assert.ok(issue.path === '/pairs' && says.test(issue.message) && readEdgeIdentityList({ pairs: mended }).ok, `${pairs}: ${issue.message}`);
    }
    assert.ok(CONDITIONS.length > 300, `${CONDITIONS.length} conditions`);
});

// @lesson -- red with a bound that a payload's member is held to left out of the words of its form (packages/surface/src/payloadForms.ts): whoever
// wrote a value past it is told a form that the value has already.
test('@lesson each bound that the published schema holds a payload\'s member to is in the words of its form, the nearest the table has: its least and its most, how many, each of a closed list, not empty', () => {
    const resolve = resolverOf({ components: { schemas: SCHEMAS } } as unknown as Json);
    const written = (words: string, n: number): boolean => new RegExp(`(?<![0-9,])(?:${n}|${n.toLocaleString('en-US')})(?![0-9])`).test(words);
    let read = 0;
    for (const of of new Set(PAYLOADS.map((one) => one.of))) {
        const forms = PAYLOAD_FORMS[of as PayloadName] as Readonly<Record<string, string>>;
        const walk = (schema: Json | undefined, place: string, above: string): void => {
            const node = deref(schema, resolve);
            if (!isObject(node)) return;
            const words = forms[place] ?? above;
            const holds = (bound: string, said: boolean): void => { read += 1; assert.ok(said, `${of} ${place}: ${bound}: ${words}`); };
            // A number the product gave, handed back, or a step before this one: its bound is what it is.
            const named = /as the next_cursor gave it|a step before this one/.test(words);
            for (const value of (node.enum ?? []) as readonly unknown[]) holds(`one of ${String(value)}`, words.includes(String(value)));
            if (typeof node.minLength === 'number' && node.pattern === undefined) holds('not empty', /not empty|none blank|1 to|none empty/.test(words));
            for (const bound of ['maxLength', 'minimum', 'maximum', 'maxItems'] as const) if (typeof node[bound] === 'number') holds(`${bound} ${node[bound]}`, named || written(words, node[bound]) || (node[bound] === 2 && /a list of two/.test(words)));
            for (const one of [node.oneOf, node.anyOf, node.allOf].flatMap((union) => (union ?? []) as readonly Json[])) walk(one, place, words);
            for (const one of [...((node.prefixItems ?? []) as readonly Json[]), ...(node.items === undefined ? [] : [node.items])]) walk(one, `${place}/*`, words);
            for (const [name, one] of Object.entries((node.properties ?? {}) as Readonly<Record<string, Json>>)) walk(one, `${place}/${name}`, words);
            if (isObject(node.additionalProperties)) walk(node.additionalProperties, `${place}/{}`, words);
        };
        const { operationId } = PAYLOADS.find((one) => one.of === of)!;
        // The speaker's zone has a code of its own, and no form here.
        for (const input of OPERATIONS[operationId as OperationId].inputs) if (input.in === 'payload' && input.name !== 'zone') walk(input.schema as Json, `/${input.name}`, '');
    }
    assert.ok(read > 300, `${read} bounds read`);
});

test('a place of the table is a pointer of declared names, its words fit an issue, and a name that leads nowhere in it is the caller\'s: said by its place where its object takes any, else of its object whole', () => {
    for (const [of, forms] of Object.entries(PAYLOAD_FORMS)) {
        for (const [place, words] of Object.entries(forms)) {
            assert.match(place, /^(?:\/(?:[A-Za-z][A-Za-z_]*|\*|\{\}))+$/, `${of}: ${place}`);
            // Said of a member by its place among its object's, it stands behind that place, however far, within an issue's bound: past it the core's own answer is none it declares.
            assert.ok(words.length > 0 && (place.endsWith('/{}') ? `${unknownMember(999_999)}: ${words}` : words).length <= 200, `${of}: ${place}: ${words.length}`);
        }
    }
    const at = (payload: unknown, ...segments: ReadonlyArray<string | number>) => payloadPlace('records', payload, { at: segments });
    assert.deepEqual(at({ where: { 'Corvina Haldane': [] } }, 'where', 'Corvina Haldane'), { path: '/where', code: 'payload_invalid', position: 0 });
    assert.deepEqual(at({ where: { field: { a: 1, '{}': [] } } }, 'where', 'field', '{}'), { path: '/where/field', code: 'payload_invalid', position: 1 }, 'a name the table writes its own marks by');
    assert.deepEqual(at({ where: { role: { toString: 1 } } }, 'where', 'role', 'toString'), { path: '/where/role', code: 'payload_invalid' }, 'what is under a member of one form is the member');
    assert.deepEqual(payloadPlace('ingest', { replaces: { document: 'x' } }, { at: ['replaces', 'document'] }), { path: '/replaces', code: 'payload_invalid' });
    assert.deepEqual(payloadPlace('search', { fields: [{ 'Corvina Haldane': 1 }] }, { at: ['fields', 0, 'Corvina Haldane'], stranger: true }), { path: '/fields', code: 'fields_invalid' }, 'nor under an item the table has no form for');
    assert.deepEqual([payloadIssue('search', { path: '/question', code: 'mask_input_refused' })?.message, payloadIssue('search', { path: '/spaces/0', code: 'space_mismatch' })?.message],
        ['A text of well-formed Unicode: this one holds half of a surrogate pair', 'The first Space a read names is the one its envelope binds'], 'what is wrong, where a member\'s form does not say it');
    assert.equal(payloadIssue('search', { path: '/where/doc', code: 'payload_invalid' }), null, 'a place of another payload is none of this one\'s');
    assert.equal(payloadIssue('search', { path: '/Corvina', code: 'payload_invalid' }), null, 'nor a name');
    assert.equal(markIssue('amount').message, undefined);
});
