// Two worlds whose values differ, of other lengths, compared by the bytes the core reads (tools/sealed/testing/twoWorlds.ts): first
// the comparison itself, on pairs made by hand, each thing it holds beside each thing it sets aside; then the sealed door's life of a page
// and of a second that a judge links to it by her surname, on the real core, masker and worker -- the writes, their stages' brief and the
// records that read it, the identity step, a search, an answer, a rendering in clear and her erasure; and lives whose runners are held in one
// world alone wherever a machine late would hold them. Each world on the same draws of the masker, the harness's clock and the same vectors'
// double. Every name and number here is invented. Needs a server: DATABASE_URL, or the pinned one.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { EDGE_CORE_PATHS } from '../../packages/masker-wire/src/edge.ts';
import { BUDGET_HEADER, MASKER_PATHS } from '../../packages/masker-wire/src/index.ts';
import { ENVELOPE_LENGTH_BYTES, envelopeClass } from '../../packages/seal/src/envelopePlaintext.ts';
import { HARNESS_START_MS } from '../../services/core/src/http/testing/harness.ts';
import { wakes } from '../../services/core/src/repositories/testing/held.ts';
import type { JobEnded } from '../../services/core/src/worker/ingestWorker.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { confirmedErasure } from './testing/erasures.ts';
import { CLAIM, bordersOf, heldLife, type HeldLife } from './testing/heldWorlds.ts';
import type { Exchange } from './testing/relays.ts';
import { classesOf } from './testing/steps.ts';
import {
    SECOND_PAGE, WORLDS, answerScript, claimsRead, clockMoved, columnRead, compared, coreLinesRead, exchangesRead, readOf, maskerLinesRead, namesOf, pageOf, pageValues,
    heldAlike, partings, phaseOf, questionOf, sealedBytes, seeded, standing, statementsRead, storedOrder, surnameJudge, textRead, worldsRandom, worldsVector, worldsWorker,
    writtenPage,
    type Reading, type World,
} from './testing/twoWorlds.ts';
import { KNOWN_TO_THE_MODEL, MODEL_WORLDS, clearIn, edgeModelLife, sealedModelLife } from './testing/modelWorlds.ts';
import { SPACE, sealedWorld, type SealedWorld } from './testing/world.ts';
import { answerWritten, callWritten, directWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { reachedBy } from '../../services/core/src/repositories/testing/stageWorld.ts';

const WAITS = { timeout: 300_000 };
/** The sealed door's time, which its listener reads on the harness's clock: every time left and budget by its value. */
const SEALED: Reading = { machineTimed: false };

// @lesson -- red with a text or bytes read by their length, a tag's id or a member keyed, sealed or drawn compared whole or by no length, a text read
// by its members alone, a count by its digits' number, every list as a multiset, the relations of one world alone, the worker's claims dropped, a pass's
// statements dropped or counted, a column's stored size unread, the masker's line or an exchange read whole or not at all, an instant or a time the harness
// steps read as one, an archive read with what it is set aside from, a tag's id apart where it stands for another identity than elsewhere, a sorted list
// read by position or not under the pairing, a run apart one world alone holds, or a body's member apart by a header's name (testing/twoWorlds.ts).
test('@lesson the two worlds\' comparison parts what the core could tell apart -- a text or bytes of one length and other content, one identity against two or two against one, another order of them or the other identity of its world, a parameter\'s run one world alone holds apart, one JSON written two ways, a count of other digits, a list in another order, a relation or a key one world alone holds, a column\'s stored size, a job one claim more took, a pass at another instant, a count on the masker\'s line its call does not declare, an exchange\'s status, header or bytes, a body\'s member named as a header, an instant or a time left the harness steps, what a step\'s archives hold beside what they set aside -- and parts neither how many wakes a pass took, the counts the masker\'s line declares, the archives\' seals, the database\'s now(), a time the machine steps, the cluster\'s transaction, the lists ordered by ids the worlds draw apart, nor the pool\'s connections; and lists apart, by why, a tag\'s id, each world\'s standing for the same identity as the other\'s at every place, a card\'s digits, a member keyed, sealed or drawn, a header by its place, and a parameter the database draws, each of one length', () => {
    const parts = (a: unknown, b: unknown) => partings(a, b).length > 0;
    const machine: Reading = { machineTimed: true };
    // One JSON written two ways, an escape and its character, a count of other digits, a list of other numbers, a list in another order.
    assert.ok(parts(textRead('{"a":1}'), textRead('{"a": 1}')), 'the same members, other bytes');
    assert.ok(parts(textRead('"é"'), textRead('"\\u00e9"')), 'an escape and its character');
    assert.ok(parts(textRead('12'), textRead('13')), 'a count of other digits');
    assert.ok(parts(readOf([1, 2]), readOf([1, 3])) && parts(textRead('[1,2]'), textRead('[1,3]')), 'a list of other numbers');
    assert.ok(parts(readOf({ data: [{ text: 'a' }, { text: 'bb' }] }), readOf({ data: [{ text: 'bb' }, { text: 'a' }] })), 'a list of records in another order');
    // A text and bytes by what they hold: of one length, other bytes, part; a tag's id and a card's digits apart, as the product makes them
    // public, a tag in the lexicon's writing too; one identity against two in a text parts.
    assert.ok(parts(textRead('the fee'), textRead('the fie')) && parts(columnRead(Uint8Array.of(1), 5), columnRead(Uint8Array.of(2), 5)), 'one length, other bytes');
    const tagged = '[PERSON_aaaaaaaaaaaaaaaa] paid by [CARD_*1111]; personaaaaaaaaaaaaaaaa in the lexicon.';
    assert.deepEqual(compared(textRead(tagged), textRead(tagged.replaceAll('a'.repeat(16), 'b'.repeat(16)).replace('1111', '4444'))),
        { partings: [], apart: new Map([['a tag\'s id', 1], ['a card\'s last four digits', 1]]) });
    assert.ok(parts(textRead('[PERSON_aaaaaaaaaaaaaaaa] met [PERSON_aaaaaaaaaaaaaaaa].'), textRead('[PERSON_aaaaaaaaaaaaaaaa] met [PERSON_bbbbbbbbbbbbbbbb].')), 'one identity against two');
    // A member APART names, of one length, apart by why; of another length, parted; a parameter the database draws, apart.
    assert.deepEqual(compared(readOf({ envelope: 'e'.repeat(43) }), readOf({ envelope: 'f'.repeat(43) })), { partings: [], apart: new Map([['sealed $.envelope', 1]]) });
    assert.ok(compared(readOf({ envelope: 'e'.repeat(43) }), readOf({ envelope: 'e'.repeat(44) })).partings.length > 0, 'a sealed member of another length');
    const leased = (lease: string) => statementsRead([{ statement: 'UPDATE core.ingest_jobs SET state = $1 WHERE lease_id = $2', detail: `parameters: $1 = 'done', $2 = '${lease}'` }], SEALED);
    assert.deepEqual(compared({ statements: leased('0a'.repeat(16)) }, { statements: leased('0b'.repeat(16)) }), { partings: [], apart: new Map([['drawn by the database', 1]]) });
    assert.ok(compared({ statements: leased('0a'.repeat(16)) }, { statements: leased('0b'.repeat(15)) }).partings.length > 0, 'a draw of another shape');
    // A relation, a row's key and a list's place one world alone holds, named from either side.
    assert.deepEqual(partings({ jobs: [] }, { jobs: [], only: [] }), ['$.only: the second world\'s alone']);
    assert.deepEqual(partings({ jobs: [{ a: 1, b: 2 }] }, { jobs: [{ a: 1 }] }), ['$.jobs[0].b: the first world\'s alone']);
    assert.deepEqual(partings([1, 2], [1]), ['$[1]: the first world\'s alone']);
    // A job one claim more took; a pass's statement, as many of one reading as its wakes were, each reading once: another instant parts.
    const ending = (jobId: string): JobEnded => ({ jobId, attempt: 1, state: 'succeeded' });
    assert.ok(parts(claimsRead([ending('job_1'), ending('job_2')]), claimsRead([ending('job_1'), ending('job_2'), ending('job_3')])), 'a job more');
    const claimed = (...seconds: string[]) => statementsRead(seconds.map((s) => ({
        statement: 'with "turn" as (WITH RECURSIVE after_it(project_id, n) AS ((SELECT j.project_id, 1 FROM core.ingest_jobs j WHERE j.available_at <= $1', detail: `parameters: $1 = '2026-10-19 12:00:0${s}+00'`,
    })), SEALED);
    assert.deepEqual(partings(claimed('0', '0'), claimed('0')), [], 'a wake more');
    assert.ok(parts(claimed('0'), claimed('5')) && parts(claimed('0'), claimed('0', '5')), 'a pass at another instant');
    // The masker's line: a count its call does not declare (DECLARED_COUNTS) parts, the ones it declares do not; a budget by its value
    // where the harness steps it, as one where the machine does.
    const line = (fields: Record<string, unknown>) => JSON.stringify({ severity: 'INFO', message: 'masker_call_answered', ...fields });
    const lined = (fields: Record<string, unknown>, reading = SEALED) => maskerLinesRead([line(fields)], reading);
    assert.ok(parts(lined({ call: 'ingest_mask', tier3: 1, forms: 2 }), lined({ call: 'ingest_mask', tier3: 0, forms: 2 })), 'a write\'s tier3');
    const declared = [{ call: 'ingest_mask', forms: 2 }, { call: 'derived_mask', forms: 1, sourceForms: 1 }, { call: 'erasure_reseal', forms: 1, tier3: 1 }, { call: 'identity_step', nodes: 3 }];
    const none = declared.map((fields) => Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, key === 'call' ? value : 0])));
    assert.deepEqual(partings(maskerLinesRead(declared.map(line), SEALED), maskerLinesRead(none.map(line), SEALED)), [], 'the counts of a write\'s surfaces the masker\'s line declares');
    assert.ok(parts(lined({ call: 'question_mask', budgetMs: 18995 }), lined({ call: 'question_mask', budgetMs: 18996 })), 'a budget the harness steps');
    assert.deepEqual(partings(lined({ call: 'question_mask', budgetMs: 18995 }, machine), lined({ call: 'question_mask', budgetMs: 18996 }, machine)), [], 'a budget the machine steps');
    // An exchange as written: its status, a header, its bytes, a budget the harness steps; a budget the machine steps not.
    const exchange = (over: Partial<Exchange> = {}): Exchange => ({
        method: 'POST', target: MASKER_PATHS.ingestMask, requestHeaders: [['content-type', 'application/json'], [BUDGET_HEADER, '20000']], requestBody: Buffer.from('{"envelope":"e"}'),
        status: 200, responseHeaders: [['content-length', '9']], responseBody: Buffer.from('{"a":"b"}'), ...over,
    });
    const exchanged = (over: Partial<Exchange>, reading = SEALED) => exchangesRead([exchange(over)], reading);
    const budgeted = [['content-type', 'application/json'], [BUDGET_HEADER, '19999']] as const;
    assert.ok(parts(exchanged({}), exchanged({ status: 422 })), 'a status');
    assert.ok(parts(exchanged({}), exchanged({ responseHeaders: [['content-length', '9'], ['x-forms', '2']] })), 'a header more');
    assert.ok(parts(exchanged({}), exchanged({ responseBody: Buffer.from('{"a":"b"}  ') })), 'the same members, other bytes');
    assert.ok(parts(exchanged({}), exchanged({ requestHeaders: budgeted })), 'a budget the harness steps');
    assert.deepEqual(partings(exchanged({}, machine), exchanged({ requestHeaders: budgeted }, machine)), [], 'a budget the machine steps');
    // A header APART lists as drawn -- a host, a date, an etag -- apart by its place among an exchange's headers alone; a body's member
    // named as one, at its top or under a member named headers, parted.
    const drawn = (n: string) => exchanged({
        requestHeaders: [['host', `127.0.0.1:400${n}`]], responseHeaders: [['date', `Sun, 06 Dec 2026 04:00:0${n} GMT`], ['etag', `"${n.repeat(43)}"`]],
        responseBody: Buffer.from(JSON.stringify({ date: `2025-03-0${n}`, etag: n.repeat(43), headers: { date: `2025-03-0${n}`, host: `${n}.test` }, host: `${n}.test` })),
    });
    const headed = compared(drawn('1'), drawn('2'));
    assert.deepEqual(headed.partings.map((parting) => parting.slice(0, parting.indexOf(':'))),
        ['date', 'etag', 'headers.date', 'headers.host', 'host'].map((name) => `$[0].answer.body.json.${name}`), 'a body\'s members named as headers');
    assert.deepEqual(headed.apart, new Map([['drawn headers.date', 1], ['drawn headers.etag', 1], ['drawn headers.host', 1]]), 'the headers apart');
    // An identity call: its archives' seals and a generation's state set aside, its other bytes and members not; its identities, types and
    // archive rows ordered by ids the worlds draw apart, a masking's known identities too.
    const step = (sealed: string, state: string, piece: string, ids = ['a'.repeat(16), 'b'.repeat(16)]) => exchange({
        target: MASKER_PATHS.identityStep,
        requestBody: Buffer.from(JSON.stringify({ keys: [{ key: 'k'.repeat(64), sealed }], writes: [{ dictionary: [piece] }], identities: ids.map((id) => ({ id, type: id === 'a'.repeat(16) ? 'PERSON' : 'LOCATION' })) })),
        responseBody: Buffer.from(JSON.stringify({ publication: { links: [], state }, judgments: [{ key: 'j'.repeat(64), sealed }] })),
    });
    const stepped = (...args: Parameters<typeof step>) => exchangesRead([step(...args)], SEALED);
    assert.deepEqual(partings(stepped('A'.repeat(64), 'S'.repeat(64), 'P'.repeat(64)), stepped('A'.repeat(128), 'S'.repeat(256), 'P'.repeat(64), ['b'.repeat(16), 'a'.repeat(16)])), [],
        'the archives\' seals, a state and the identities\' order');
    assert.ok(parts(stepped('A'.repeat(64), 'S'.repeat(64), 'P'.repeat(64)), stepped('A'.repeat(64), 'S'.repeat(64), 'P'.repeat(65))), 'a write\'s piece in the same call');
    const masking = (known: readonly string[], writes: readonly string[]) => exchangesRead([exchange({
        target: MASKER_PATHS.derivedMask, requestBody: Buffer.from(JSON.stringify({ knownIdentities: known.map((id) => ({ id, type: id === 'a'.repeat(16) ? 'PERSON' : 'LOCATION' })), writes: writes.map((w) => ({ w })) })),
    })], SEALED);
    assert.deepEqual(partings(masking(['a'.repeat(16), 'b'.repeat(16)], ['x', 'yy']), masking(['b'.repeat(16), 'a'.repeat(16)], ['x', 'yy'])), [], 'the known identities\' order');
    assert.ok(parts(masking(['a'.repeat(16)], ['x', 'yy']), masking(['a'.repeat(16)], ['yy', 'x'])), 'another list\'s order');
    // The runner's statements: its archives' seals and a generation's state set aside where it writes them, their keys and every other
    // parameter not.
    const kept = (keys: string, hex: string, state: string) => statementsRead([
        { statement: 'WITH judged AS (INSERT INTO core.identity_judgments (project_id, key, sealed) SELECT $1, r.key, pg_catalog.decode(r.hex, \'hex\') FROM ROWS FROM (pg_catalog.unnest($2::pg_catalog.text[]), pg_catalog.unnest($3::pg_catalog.text[])) AS r(key, hex)) SELECT 1', detail: `parameters: $1 = 'p', $2 = '${keys}', $3 = '${hex}'` },
        { statement: 'WITH own AS (INSERT INTO core.identity_generations (project_id, state) SELECT $1, $2::pg_catalog.bytea FROM next n) SELECT 1', detail: `parameters: $1 = 'p', $2 = '${state}'` },
    ], SEALED);
    assert.deepEqual(partings(kept('{k}', `{${'0'.repeat(128)}}`, `\\x${'0'.repeat(128)}`), kept('{k}', `{${'0'.repeat(512)}}`, `\\x${'0'.repeat(256)}`)), [], 'the archives where the core writes them');
    assert.ok(parts(kept('{k}', '{00}', '\\x00'), kept('{kk}', '{00}', '\\x00')), 'their keys');
    // A column by its stored size too, as the value's lengths do not give it.
    assert.ok(parts(columnRead({ a: 1 }, 100), columnRead({ a: 1 }, 101)), 'a column\'s stored size');
    // The server's own and the harness's clock: an instant before this process began, the harness's, by its offset; one after, the
    // database's now(), as one; a time left by its value where the harness steps it; the cluster's transaction, its digits too.
    const harness = (ms: number) => new Date(HARNESS_START_MS + ms);
    assert.ok(parts(readOf(harness(0)), readOf(harness(1))) && parts(textRead('2026-10-19 12:00:00+00'), textRead('2026-10-19 12:00:01+00')), 'the harness\'s instants');
    assert.deepEqual(partings(readOf(new Date(Date.now())), readOf(new Date(Date.now() + 500))), [], 'the database\'s now()');
    const late = (left: string, reading = SEALED) => statementsRead([{ statement: 'SELECT $1 WHERE now() > now() + NULLIF($2::pg_catalog.text, \'\')::pg_catalog.int8', detail: `parameters: $1 = '2', $2 = '${left}'` }], reading);
    assert.ok(parts(late('19996'), late('19998')), 'a time left the harness steps');
    assert.deepEqual(partings(late('19996', machine), late('19998', machine)), [], 'a time left the machine steps');
    const against = (horizon: string) => statementsRead([{ statement: 'SELECT pg_catalog.pg_current_snapshot() <= $1', detail: `parameters: $1 = '${horizon}'` }], SEALED);
    assert.deepEqual(partings(against('998'), against('1003')), [], 'the erasure\'s transaction against the snapshots');
    assert.deepEqual(partings(textRead('{"mark": 1, "horizon": "999"}'), textRead('{"mark": 1, "horizon": "1000"}')), [], 'its digits in a text that carries it');
    assert.ok(parts(textRead('{"mark": 1, "horizon": "999"}'), textRead('{"mark": 10, "horizon": "999"}')), 'the same text\'s other members');
    // The core's line: the pool's connections at its instant, the machine's, aside; its duration, on the harness's clock, not.
    const coreLine = (fields: Record<string, unknown>) => coreLinesRead([{ message: 'http_answered', status: 202, ...fields }]);
    assert.deepEqual(partings(coreLine({ pool: { total: 1 } }), coreLine({ pool: { total: 4 } })), [], 'the pool\'s connections');
    assert.ok(parts(coreLine({ durationMs: 0 }), coreLine({ durationMs: 1 })), 'a duration');
    // A target by its bytes: one id of the same length, another, parts.
    assert.ok(parts(exchangesRead([exchange({ target: `/v1/edge/doc/${'a'.repeat(32)}` })], SEALED), exchangesRead([exchange({ target: `/v1/edge/doc/${'b'.repeat(32)}` })], SEALED)),
        'a target of another id');
    // A parameter of runs: the same run in both, and each world's other run one its own members apart hold -- a tag's id --, apart; a run no
    // member holds, parted.
    const listed = (ids: string) => ({ ...(readOf({ text: `[PERSON_${ids.slice(-16)}] signed` }) as Record<string, unknown>), statements: statementsRead([{ statement: 'SELECT $1', detail: `parameters: $1 = '{${ids}}'` }], SEALED) });
    const both = compared(listed(`${'c'.repeat(16)},${'a'.repeat(16)}`), listed(`${'c'.repeat(16)},${'b'.repeat(16)}`));
    assert.deepEqual([both.partings, both.apart.get('a parameter of tokens apart')], [[], 1]);
    assert.ok(compared({ statements: listed(`${'d'.repeat(16)},${'a'.repeat(16)}`).statements }, { statements: listed(`${'e'.repeat(16)},${'b'.repeat(16)}`).statements }).partings.length > 0,
        'a run no member holds apart');
    // A tag's id stands for one identity in each world, and the other world's id at the same place for the same identity at every place:
    // in a parameter, one identity twice against two, another order or the other identity of its world parts, and across texts, two
    // identities against one; a run one world alone holds parts; the same identities in the same order, each world's own ids, apart.
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((x) => x.repeat(16)) as [string, string, string, string];
    const selected = (parameter: string) => statementsRead([{ statement: 'SELECT $1', detail: `parameters: $1 = '${parameter}'` }], SEALED);
    const met = (person: string, place: string, parameter: string) => ({
        ...(readOf({ text: `[PERSON_${person}] met [LOCATION_${place}].` }) as Record<string, unknown>), statements: selected(parameter),
    });
    const same = compared(met(a, c, `{${a},${c}}`), met(b, d, `{${b},${d}}`));
    assert.deepEqual([same.partings, same.apart], [[], new Map([['a tag\'s id', 2], ['a parameter of tokens apart', 1]])], 'the same identities in the same order');
    for (const [x, y, what] of [[`{${a},${a}}`, `{${b},${d}}`, 'one identity twice against two'], [`{${a},${c}}`, `{${d},${b}}`, 'another order'],
        [a, d, 'the other identity of its world']]) {
        assert.ok(compared(met(a, c, x), met(b, d, y)).partings.length > 0, what);
    }
    const texts = (...ids: string[]) => readOf(ids.map((id, i) => `[PERSON_${id}] ${i === 0 ? 'signed' : 'paid'}.`));
    assert.ok(compared(texts(a, c), texts(b, b)).partings.length > 0, 'two identities against one');
    assert.ok(compared(texts(c, a), texts(b, b)).partings.length > 0, 'two identities against one, in an order no sort writes');
    // A text's own ids stand in the order it writes them, whichever way they sort: a payer and a payee swapped, both worlds' ids ascending.
    const deal = (signer: string, payer: string, payee: string) => readOf([`[PERSON_${signer}] signed.`, `[PERSON_${payer}] paid [PERSON_${payee}].`]);
    assert.ok(compared(deal(a, a, c), deal(d, b, d)).partings.length > 0, 'a payer and a payee swapped in one text whose ids ascend in both worlds');
    assert.deepEqual(compared(deal(a, a, c), deal(d, d, b)).partings, [], 'the control: the same payer and payee');
    assert.ok(compared({ envelope: a, statements: selected(a) }, { envelope: b, statements: selected(d) }).partings.length > 0, 'a run one world alone holds');
    // A list both worlds write sorted, as Array.prototype.sort writes it, is a set read under the pairing the other places teach: two
    // identities whose ids sort one way in one world and the other way in the other, each tag beside its type, held alike; one identity
    // twice against two, the other identity of its world against one paired nowhere, one twice and another once against the reverse, one
    // under another's type, or a pair one sorted list teaches broken in another, parts.
    const [e, f, g, h, k] = ['e', 'f', 'g', 'h', 'k'].map((x) => x.repeat(16)) as [string, string, string, string, string];
    const paid = (person: string, first: string, second: string) => `[PERSON_${person}] paid [ORGANIZATION_${first}] and [ORGANIZATION_${second}].`;
    const sets = (person: string, first: string, second: string) => {
        const [ids, tags] = [[person, first, second].sort(), [`[ORGANIZATION_${first}]`, `[ORGANIZATION_${second}]`, `[PERSON_${person}]`].sort()];
        return { ...(readOf({ text: paid(person, first, second), vocabulary: { ids }, tags }) as Record<string, unknown>),
            statements: statementsRead([{ statement: 'SELECT $1, $2', detail: `parameters: $1 = '{${ids.join(',')}}', $2 = '{${tags.join(',')}}'` }], SEALED) };
    };
    const sorted = compared(sets(c, a, b), sets(d, f, e));
    assert.deepEqual([sorted.partings, sorted.apart], [[], new Map([['a tag\'s id', 12], ['a parameter of tokens apart', 1]])], 'two identities whose ids sort otherwise');
    const named = (texts: readonly string[], ...lists: string[][]) => readOf({ texts, vocabularies: lists.map((ids) => ({ ids })) });
    const withTags = (texts: readonly string[], ...tags: string[]) => readOf({ texts, tags });
    const [one, two] = [[paid(c, a, b)], [paid(d, f, e)]];
    for (const [x, y, what] of [[named([], [a, a]), named([], [b, d]), 'one identity twice against two in a sorted list'],
        [named(one, [a, g]), named(two, [e, f]), 'a sorted list naming the other identity of its world'],
        [named(one, [a, a, c]), named(two, [d, d, f]), 'one identity twice and another once against the reverse'],
        [withTags(one, `[ORGANIZATION_${a}]`, `[PERSON_${c}]`), withTags(two, `[ORGANIZATION_${d}]`, `[PERSON_${f}]`), 'one under another\'s type'],
        [named(one, [a, g], [g, g]), named(two, [f, h], [k, k]), 'a pair one sorted list teaches, broken in another']] as const) {
        assert.ok(compared(x, y).partings.length > 0, what);
    }
    // Lists a statement hands side by side are one relation's rows: beside a generation's names' keys sorted by their bytes in both worlds,
    // the identities they name are a set, read under the pairing the other places teach; beside keys one world writes unsorted or one key
    // twice, beside a list of one value or of other values sorted in both, or one identity twice against two, they part.
    const key = (n: number) => `nk1_${String(n).repeat(64)}`;
    const published = (text: string, keys: readonly string[], ids: readonly string[]) => ({
        ...(readOf({ text, names: keys.map((k, i) => ({ key: k, entity: ids[i] })) }) as Record<string, unknown>),
        statements: statementsRead([{ statement: 'SELECT $1, $2', detail: `parameters: $1 = '{${keys.join(',')}}', $2 = '{${ids.join(',')}}'` }], SEALED),
    });
    assert.deepEqual(compared(published(paid(c, a, b), [key(1), key(2)], [b, a]), published(paid(d, f, e), [key(3), key(4)], [f, e])).partings, [],
        'the identities a sorted list of keys names, in its order');
    assert.ok(compared(published(paid(c, a, b), [key(2), key(1)], [b, a]), published(paid(d, f, e), [key(3), key(4)], [f, e])).partings.length > 0,
        'the same identities beside keys one world writes unsorted');
    assert.ok(compared(published(paid(c, a, b), [key(1), key(2)], [b, a]), published(paid(d, f, e), [key(3), key(4)], [f, f])).partings.length > 0,
        'one identity twice against two beside sorted keys');
    assert.ok(compared(published(paid(c, a, b), [key(1), key(1)], [b, a]), published(paid(d, f, e), [key(3), key(3)], [f, e])).partings.length > 1,
        'the identities in another order beside one key written twice, which no generation publishes: more than the key apart parts');
    for (const [beside, besideToo, what] of [[['name', 'name'], ['name', 'name'], 'a list of one value'], [['alpha', 'beta'], ['alpha', 'beta'], 'other values sorted in both worlds']] as const) {
        const rows = (text: string, list: readonly string[], ids: readonly string[]) => ({ ...(readOf({ text }) as Record<string, unknown>),
            statements: statementsRead([{ statement: 'SELECT $1, $2', detail: `parameters: $1 = '{${list.join(',')}}', $2 = '{${ids.join(',')}}'` }], SEALED) });
        assert.ok(compared(rows(paid(c, a, b), beside, [b, a]), rows(paid(d, f, e), besideToo, [f, e])).partings.length > 0, `the identities in another order beside ${what}`);
    }
});

// @lesson -- red with a text's types' ids compared whole, taken apart where no world drew them, paired by their places in each text alone, or a
// placeholder alike to a literal text (testing/twoWorlds.ts, typesPaired; pairedOtherwise): an id against `typ_#1` written as such, two texts of
// ids no world drew, one id twice against two are each apart.
test('@lesson a text that parts by the types\' ids it writes alone, each one its world drew, one id of each world standing for one of the other\'s across the whole read, is apart; one id against two, another text beside them, an id against a literal text and ids no world drew part', () => {
    const [a, b, c, d] = ['1', '2', '3', '4'].map((digit) => `typ_${digit.repeat(24)}`) as [string, string, string, string];
    const typed = (x: string, y: string) => `${x} | survey_item | 1\n${y} | jetty_log | 2\n${x} | survey_item | 2`;
    // A read as a world's: its texts, and the catalog's rows whose ids its database drew.
    const read = (texts: readonly string[], drawn: readonly string[]) => ({ texts: texts.map((text) => textRead(text)), record_types: drawn.map((id) => ({ type_id: id })) });
    const apart = compared(read([typed(a, b)], [a, b]), read([typed(c, d)], [c, d]));
    assert.deepEqual([apart.partings, apart.apart.get('a type\'s id')], [[], 1], 'the ids its world drew, alone apart');
    assert.ok(compared(read([typed(a, b)], [a, b]), read([typed(c, c)], [c, d])).partings.length > 0, 'one type\'s id against two');
    assert.ok(compared(read([typed(a, b)], [a, b]), read([`${c} | survey_item | 1\n${d} | jetty_log | 3\n${c} | survey_item | 2`], [c, d])).partings.length > 0,
        'another text beside the ids');
    // As many ids drawn in each world, so that the pairing alone parts them: a stands for b in one text and for c in the other.
    assert.ok(compared(read([a, a], [a, d]), read([b, c], [b, c])).partings.length > 0, 'one id twice against two, each text alike but for it');
    // Texts alone, no world's draw beside them.
    for (const [x, y, what] of [[a, 'typ_#1', 'an id against a literal text'], [`price ${a}`, `price ${b}`, 'ids no world drew'], [[a, a], [b, c], 'one id twice against two']] as const) {
        const made = (v: string | readonly string[]) => (typeof v === 'string' ? textRead(v) : v.map((one) => textRead(one)));
        assert.ok(compared(made(x), made(y)).partings.length > 0, what);
    }
});

// @lesson -- red with a reader's view's summary read by its places or as one set (tools/sealed/testing/twoWorlds.ts, summaryRead): an
// identity moved to another rank, a rank of other units or width, a tie holding the other identity of its world held alike, ids that tie
// parted by their bytes; a summary read on counts that do not give it, or on none, at a place that carries one; a generation set aside.
test('@lesson a reader\'s view\'s summary is read by its rule, proven on the view\'s counts read beside it: ranks of the ids one count of units shows, each rank\'s units, place and width kept and its ids a set under the pairing the other places teach -- in the masker\'s requests and the edge\'s admission\'s answer --; an identity in another rank, a rank of other units or width, the other identity of its world in a tie, another generation part, and ids that tie do not, whatever their bytes; counts that do not give the summary, or none, throw', () => {
    // Each world's ids for one person and three bodies, ordered otherwise by their bytes in each world; a text names them in one order,
    // which teaches the pairing.
    const [x, y, z, v] = ['f', 'a', 'b', '0'].map((c) => c.repeat(16)) as [string, string, string, string];
    const [x2, y2, z2, v2] = ['e', 'd', 'c', '1'].map((c) => c.repeat(16)) as [string, string, string, string];
    const exchange = (target: string, body: Readonly<Record<string, unknown>>, side: 'request' | 'answer' = 'request'): Exchange => ({
        method: 'POST', target, requestHeaders: [], requestBody: Buffer.from(side === 'request' ? JSON.stringify(body) : '{}'),
        status: 200, responseHeaders: [], responseBody: Buffer.from(side === 'answer' ? JSON.stringify(body) : '{}'),
    });
    // A world's read: its text, and a summary as the core writes it of `units` (summaryOf: the most shown first, then by bytes), the counts
    // read beside it, at each place one crosses: handed the masker's question, turn and tool, answered by the edge's admission.
    const summarized = (ids: readonly string[], units: readonly number[], over: { readonly target?: string; readonly generation?: number; readonly given?: readonly string[]; readonly of?: Readonly<Record<string, string>> } = {}) => {
        const counts = new Map(ids.map((id, i) => [id, units[i]!]));
        const written = over.given ?? [...counts].filter(([, n]) => n > 0).sort((p, q) => q[1] - p[1] || (p[0] < q[0] ? -1 : 1)).map(([id]) => id);
        const body = { registryGeneration: over.generation ?? 1, vocabulary: { entries: [], keys: [], ids: written, types: written.map((id) => over.of?.[id] ?? '-').join('') } };
        const target = over.target ?? MASKER_PATHS.turnMask;
        return {
            ...(readOf({ text: `[PERSON_${ids[0]}] paid [ORGANIZATION_${ids[1]}], [ORGANIZATION_${ids[2]}] and [LOCATION_${ids[3] ?? v}].` }) as Record<string, unknown>),
            masker: exchangesRead([exchange(target, body, target === EDGE_CORE_PATHS.searchAdmission ? 'answer' : 'request')], SEALED, () => counts),
        };
    };
    for (const target of [MASKER_PATHS.questionMask, MASKER_PATHS.turnMask, MASKER_PATHS.toolMask, EDGE_CORE_PATHS.searchAdmission]) {
        // Ids that tie, ordered by each world's bytes -- the second world's other way round --, held alike, their tags' ids apart; a rank of
        // one id paired as any place is.
        const tied = compared(summarized([x, y, z, v], [2, 1, 1, 1], { target, of: { [y]: 'O', [z]: 'L' } }), summarized([x2, y2, z2, v2], [2, 1, 1, 1], { target, of: { [y2]: 'O', [z2]: 'L' } }));
        assert.deepEqual(tied.partings, [], `${target}: ids that tie, in each world's order of their bytes`);
        assert.ok((tied.apart.get('a tag\'s id') ?? 0) > 4, `${target}: the control, the summary's ids apart`);
        // An identity in another rank, both worlds' lists ascending by their bytes; a rank of other units; of another width; the other
        // identity of its world in a tie; another generation.
        for (const [first, second, what] of [
            [summarized([y, z, x, v], [2, 1, 0, 0], { target }), summarized([y2, z2, x2, v2], [1, 2, 0, 0], { target }), 'an identity in another rank, both lists ascending'],
            [summarized([x, y, z, v], [3, 1, 1, 1], { target }), summarized([x2, y2, z2, v2], [2, 1, 1, 1], { target }), 'a rank of other units'],
            [summarized([x, y, z, v], [2, 2, 1, 1], { target }), summarized([x2, y2, z2, v2], [2, 1, 1, 1], { target }), 'a rank of another width'],
            [summarized([x, y, z, v], [2, 1, 1, 0], { target }), summarized([x2, y2, z2, v2], [2, 1, 0, 1], { target }), 'the other identity of its world in a tie'],
            [summarized([x, y, z, v], [2, 1, 1, 1], { target, of: { [y]: 'O' } }), summarized([x2, y2, z2, v2], [2, 1, 1, 1], { target, of: { [y2]: 'P' } }), 'another type among those that tie'],
            [summarized([x, y, z, v], [2, 1, 1, 1], { target, generation: 1 }), summarized([x2, y2, z2, v2], [2, 1, 1, 1], { target, generation: 2 }), 'another generation'],
        ] as const) {
            assert.ok(compared(first, second).partings.length > 0, `${target}: ${what}`);
        }
    }
    // Counts that do not give the summary as written, an id they do not show, or no counts at a place that carries a summary: the lesson's
    // fault, thrown. A tool's call handed no summary needs none.
    assert.throws(() => summarized([x, y, z, v], [1, 1, 0, 0], { given: [x, y] }), /its view's counts do not give/u, 'ids that tie written otherwise than by their bytes');
    assert.throws(() => summarized([x, y, z, v], [1, 0, 0, 0], { given: [x, y] }), /its view's counts do not give/u, 'an id the counts do not show');
    assert.throws(() => exchangesRead([exchange(EDGE_CORE_PATHS.searchAdmission, { vocabulary: { entries: [], keys: [], ids: [x], types: '-' } }, 'answer')], SEALED), /without its view's counts/u);
    assert.doesNotThrow(() => exchangesRead([exchange(MASKER_PATHS.toolMask, { vocabulary: null })], SEALED));
});

/**
 * One world's life at the sealed door: her page and the second, each written and its stages ended, the step its first stage asks held till then and
 * served; a search, an answer and a rendering in clear naming her; her erasure, where `late` beside a snapshot older than the upkeep it asks and
 * with the claim of the step it asks unheard by the identity runner until its retry. Each phase as the core could tell it.
 */
async function lifecycleOf(t: TestContext, w: World, late: boolean) {
    return seeded('two worlds', () => lifeOf(t, w, late));
}

/** A snapshot older than any upkeep asked from now on, held until one is put off by it. */
async function olderSnapshot(t: TestContext, { sql }: SealedWorld['h']['scratch']): Promise<{ readonly gone: Promise<unknown> }> {
    let taken = () => {};
    const holding = new Promise<void>((resolve) => { taken = resolve; });
    const gone = sql.begin('isolation level repeatable read', async (q) => {
        await q`SELECT 1 FROM core.upkeep_asks`;
        taken();
        while (!t.signal.aborted && (await sql`SELECT 1 FROM core.upkeep_asks WHERE last_failure = 'snapshot_held'`).length === 0) await new Promise((resolve) => { setTimeout(resolve, 5); });
    });
    await reachedBy(holding, gone, 'the older snapshot taken');
    return { gone };
}

async function lifeOf(t: TestContext, w: World, late: boolean) {
    const judge = surnameJudge();
    const world = await sealedWorld(t, { ner: nerDouble({ names: namesOf(w) }), judge, random: worldsRandom('two worlds'), harnessDurations: true, embed: (masked) => worldsVector(masked), relays: true });
    const session = await world.signIn();
    const worker = await worldsWorker(t, world);
    const payloads: number[] = [];
    const write = (text: string, memoryId: string, idempotencyKey: string) => async () => {
        payloads.push(Buffer.byteLength(JSON.stringify({ memoryId, content: text })));
        const answer = await world.ingest(session, text, { memoryId, idempotencyKey });
        assert.equal(answer.status, 202, JSON.stringify(answer.body));
    };
    const wayIn = await phaseOf(world, worker, SEALED);
    await writtenPage(world, worker, write(pageOf(w), '7a'.repeat(16), '00000000-0000-4000-8000-000000000001'), 3);
    await writtenPage(world, worker, write(SECOND_PAGE, '6b'.repeat(16), '00000000-0000-4000-8000-000000000002'), 6);
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    const written = await wayIn();
    const linked = { classes: (await classesOf(world)).length, judged: judge.calls.filter((c) => c.kind !== 'identity').length };
    const nodes = (await world.h.scratch.sql<Array<{ bytes: number }>>`SELECT pg_catalog.octet_length(sealed) AS bytes FROM core.identity_keys ORDER BY 1`).map((n) => n.bytes);
    world.model.script = answerScript;
    const wayBack = await phaseOf(world, worker, SEALED);
    let shown: unknown[] = [];
    for (const [want, consent] of [['rows', 'masked'], ['answer', 'masked'], ['rows', 'clear']] as const) {
        const payload = { question: questionOf(w), spaces: [SPACE], ...(want === 'answer' ? { want } : {}) };
        payloads.push(Buffer.byteLength(JSON.stringify(payload)));
        shown = pageValues((await world.searched(session, payload, consent)).result as Parameters<typeof pageValues>[0]);
    }
    const read = await wayBack();
    const erasing = await phaseOf(world, worker, SEALED);
    const snapshot = late ? await olderSnapshot(t, world.h.scratch) : null;
    const claim = late ? world.h.relay!.holdNextAnswer(CLAIM) : null;
    const { watched, crossed } = bordersOf(world, worker);
    const moved = (ms: number) => clockMoved(world, watched, ms);
    const erased = await confirmedErasure(t, world, [world.identityOfName('PERSON', w.person)], {
        advance: (ms) => (claim === null || ms === 0 ? moved(ms) : crossed(() => moved(ms), async () => (await claim)())),
    });
    assert.equal(await erased.runner.pass(), 1, 'her erasure passed once');
    await snapshot?.gone;
    await worker.settled();
    const erasure = await erasing();
    return { compared: { written, read, erasure }, linked, nodes, shown, payloads, sealed: sealedBytes(world), putOff: erased.putOff() };
}

// @lesson -- red with a value held too_long at its cap or whole past it, or a slot or a piece the width its value gives (services/masker/src/codec/
// content.ts); an envelope sealed at its payload's length (packages/seal/src/envelopePlaintext.ts); her handles' piece keys one for each piece of her
// name (services/masker/src/tags/erasure.ts); a count, an order, a header, an instant or a budget that a value's length moves, on the masker's line, in
// an exchange, a row or a statement; and with the clock moved to her erasure's retry while the identity runner is in a slice (testing/twoWorlds.ts,
// clockMoved), or the erasure's runner armed by the machine's time (testing/erasures.ts), whose passes one world alone then holds.
test('@lesson two worlds whose values differ, of other lengths -- her name past a person\'s cap in one, an organization\'s and an amount\'s at their caps in one and a byte past them in the other, a partner\'s and a deposit\'s within their caps, longer in one -- through the sealed door: her page and a second a judge links to it by her surname, their stages\' brief and the records that read it, the identity step, a search, an answer and a rendering in clear naming her, and her erasure, in one alone beside an older snapshot and an answer late to the identity runner; their envelopes of one class; both worlds\' relations and sequences, every column\'s bytes and stored size, every statement\'s parameters as written, every exchange with the masker and at the core\'s listener as written, the jobs the worker took, the core\'s lines and the masker\'s, the same, but the counts the masker\'s line declares', WAITS, async (t) => {
    const [within, past] = WORLDS;
    const at = [standing(within), standing(past)];
    assert.deepEqual(at.map((s) => [s.person > 0, s.organization, s.amount, s.partner < 0, s.deposit < 0]), [[false, 0, 0, true, true], [true, 1, 1, true, true]], 'within, at and past the families\' caps');
    assert.ok(at[0]!.partner !== at[1]!.partner && at[0]!.deposit !== at[1]!.deposit, 'the partner\'s and the deposit\'s lengths apart within their caps');
    const lives: Array<Awaited<ReturnType<typeof lifecycleOf>>> = [];
    const armed = await wakes(t, async () => lives.push(await lifecycleOf(t, within, false)));
    const [a, b] = [lives[0]!, await lifecycleOf(t, past, true)];
    // Her erasure put off once in either world, until the upkeep its stores' step asked is served, however long an older snapshot puts that off; and
    // its runner, put off, not armed by the machine's time.
    assert.deepEqual([a.putOff, b.putOff, armed], [1, 1, []], 'her erasures put off alike, to the harness\'s clock');
    // The controls: her page's row rendered with each world's own values, the ones past their caps too_long beside their tags.
    assert.deepEqual(a.shown, [within.person, within.organization, within.amount, within.partner, within.deposit]);
    assert.deepEqual(b.shown, ['too_long', 'too_long', 'too_long', past.partner, past.deposit]);
    // Her two writings linked and the judge asked in both; the step's sealed nodes in other classes, the archives' exception at work.
    assert.ok(a.linked.judged > 0, 'the judge asked');
    assert.deepEqual([a.linked, b.linked], [{ classes: 1, judged: a.linked.judged }, { classes: 1, judged: a.linked.judged }]);
    assert.notDeepEqual(a.nodes, b.nodes, 'the step\'s nodes sealed in other classes: what the archives\' exception sets aside');
    // The envelopes: each payload sealed in its class, its length inside; the two worlds' payloads of other lengths, of one class each.
    for (const w of [a, b]) assert.deepEqual(w.sealed, w.payloads.map((bytes) => ENVELOPE_LENGTH_BYTES + envelopeClass(bytes)), 'each envelope its payload\'s class');
    assert.deepEqual(b.sealed, a.sealed, 'one class each');
    assert.notDeepEqual(b.payloads, a.payloads, 'the payloads\' lengths apart');
    // The instrument reads each part of each phase: the core's lines but where the erasure's runner writes none, a door's but where no client asks.
    for (const [phase, read] of Object.entries(a.compared)) {
        for (const part of ['stored', 'statements', 'maskerLines', 'masker', ...(phase === 'erasure' ? [] : ['lines', 'door'] as const)] as const) {
            assert.ok(JSON.stringify(read[part]).length > 2, `the control: the instrument reads ${phase}'s ${part}`);
        }
    }
    for (const [phase, title] of [['written', 'the way in: both pages written, their stages and the identity step'], ['read', 'the way back: a search, an answer and a rendering in clear'],
        ['erasure', 'her erasure, the piece keys of her handles among what is compared']] as const) {
        await t.test(title, (st) => heldAlike(st, a.compared[phase], b.compared[phase]));
    }
});

// @lesson -- red with the user's data the chat model wrote reaching the core unmasked (services/masker/src/calls/completion.ts): a direct
// answer's text, a tool's member, a graph's call or an answer sent back, whose length and words the core reads in an exchange, a prompt it
// composed from the steps, a statement or a reply; and red with what the model knows masked as if it were the user's.
test('@lesson two worlds whose pages differ only in a person\'s name, an email address and an amount, of other lengths, which the chat model writes in clear -- each in a direct answer, a search\'s query, a filter, a graph\'s call and an answer sent back -- at the sealed door and at the edge: every exchange with the masker both ways, every statement, row and line the same bytes, what the product makes public apart; no prompt the core composed and no reply holds a value of either; what the model knows, as it wrote it', WAITS, async (t) => {
    const [a, b] = MODEL_WORLDS;
    assert.ok(a.person.length !== b.person.length && a.email.length !== b.email.length && a.amount.length !== b.amount.length, 'values of other lengths');
    const doors = [['the sealed door', [await sealedModelLife(t, a), await sealedModelLife(t, b)]], ['the edge', [await edgeModelLife(t, a), await edgeModelLife(t, b)]]] as const;
    for (const [door, [x, y]] of doors) {
        // The controls: the agent's steps ran, each prompt read, each part of the phase read.
        assert.ok(x.steps >= 4 && x.prompts.length >= 5, `${door}: ${x.steps} steps, ${x.prompts.length} prompts`);
        for (const part of ['stored', 'statements', 'lines', 'maskerLines', 'masker'] as const) assert.ok(JSON.stringify(x.read[part]).length > 2, `the control: ${door}'s ${part} read`);
        assert.deepEqual([clearIn(a, [...x.composed, ...x.replies]), clearIn(b, [...y.composed, ...y.replies])], [[], []], `${door}: no prompt the core composed and no reply holds the user's data in clear`);
        const known = [KNOWN_TO_THE_MODEL.person, KNOWN_TO_THE_MODEL.email, KNOWN_TO_THE_MODEL.amount];
        for (const [what, texts] of [['the prompts', x.prompts], ['the replies', x.replies]] as const) assert.deepEqual(clearIn(KNOWN_TO_THE_MODEL, texts), known, `${door}: what the model knows in ${what}`);
        await t.test(`${door}: what the core read of the answers`, (st) => heldAlike(st, x.read, y.read));
    }
});

// @lesson -- red with a border that does not wait for the runners: a phase opened or closed (testing/twoWorlds.ts, phaseOf), the clock moved (clockMoved)
// or a page's writing ended (writtenPage) while one is in a pass, whose statements, rows or instants then fall otherwise in one world alone; and with a
// wait that takes as rest a statement, a call to the masker, a job or a notice still on its way, or one look that handed a notice on (testing/worker.ts,
// atRest); with a claim that says how many jobs ran beside it (worldsWorker); and with a runner armed by the machine's time.
test('@lesson two worlds whose values differ, the runners of one alone held wherever a machine late would hold them -- at the answer of an empty claim, of a claim that took a step, of a read of the next instant, of a slice\'s commit or of the ingest\'s worker\'s claim, at a step\'s notice, at the masker\'s answer to a slice, at a stage\'s vectors -- across every border the comparison draws, a phase\'s opening and closing and a move of the clock, and from a page\'s writing into the next: every phase alike, each instant its passes carry among what is compared, and no runner woken by the machine\'s time; a runner whose clock a value moves parts them, at each instant it carries', WAITS, async (t) => {
    let lives: readonly HeldLife[] = [];
    const armed = await wakes(t, async () => { lives = [await heldLife(t, WORLDS[0], false), await heldLife(t, WORLDS[1], true)]; });
    const [free, held] = [lives[0]!, lives[1]!];
    for (const [name, phase] of free.phases) await t.test(name, () => assert.deepEqual(compared(phase, held.phases.get(name)).partings, []));
    // The control: the instrument sees a runner's claims carry the length of her name, at each instant and nowhere else.
    const apart = Buffer.byteLength(WORLDS[1].person) - Buffer.byteLength(WORLDS[0].person);
    const instants = compared(free.movedByAValue, held.movedByAValue).partings.map((parting) => /^\$\.statements\[\d+\]\.parameters\[\d+\]\[1\]\.afterTheHarnessStart: (\d+) against (\d+)$/u.exec(parting));
    assert.ok(instants.length > 0 && instants.every((m) => Number(m?.[2]) - Number(m?.[1]) === apart), JSON.stringify(instants));
    assert.deepEqual(armed, [], 'no runner armed by the machine\'s time, one whose step is due later among them');
});

const MARIBEL = 'Maribel Quanstrom';

// @lesson -- red with the agent's steps written into its next prompt by the core as the model wrote them (services/core/src/answer/agent.ts;
// services/masker/src/calls/completion.ts, placed): her name, the user's data, which the model wrote in clear in a tool's member and in an
// answer sent back, stands in a prompt the core composed and in the reply it sealed; and red with a name only the model knows masked.
test('@lesson a name of the user\'s the model writes in clear -- in a member no tool takes, and in an answer the agent sends back once and gives again -- reaches no prompt the core composes, no sealed reply and nothing the core holds, the model reading it in its own steps alone, as it wrote them: the answer names her by her page\'s tag; a name only the model knows stays as it wrote it', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: { names: [{ surface: MARIBEL, category: 'person' }, { surface: 'Halloran Tidewater', category: 'organization' }, { surface: KNOWN_TO_THE_MODEL.person, category: 'person' }] } });
    const session = await world.signIn();
    const worker = await world.worker(t, {});
    assert.equal((await world.ingest(session, `${MARIBEL} paid the harbour fee of 1,200 EUR to Halloran Tidewater on 3 March 2025.`)).status, 202);
    await worker.ended(3);
    const [page] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages`;
    const tag = (kind: string) => new RegExp(`\\[${kind}_[0-9a-f]{16}(?:_[0-9]+)?\\]`, 'u').exec(page!.text)![0];
    const steps = [
        callWritten('records', { type: 'event', why: `the payments ${MARIBEL} made` }),
        answerWritten(`${MARIBEL} paid ${tag('AMOUNT')} to ${tag('ORGANIZATION')}, as ${KNOWN_TO_THE_MODEL.person} said.`, [1]),
    ];
    let step = 0;
    world.model.script = (a) => (a.purpose === 'answer' ? { text: JSON.stringify(directWritten('not stated', [], 'knowledge')) }
        : { text: JSON.stringify(steps[Math.min(step++, steps.length - 1)]) });
    const asked = world.model.attempts.length;
    const composed: string[] = [];
    world.hooks.onCompletion = (request) => { composed.push(request.model.prompt); };
    const answered = await world.searched(session, { question: 'What did she pay, and to whom?', spaces: [SPACE], want: 'answer' });
    const prompts = world.model.attempts.slice(asked).map((a) => a.prompt);
    assert.ok(prompts.length >= 4 && composed.length === prompts.length, `the agent's steps: ${prompts.length}`);
    assert.deepEqual(composed.filter((prompt) => prompt.includes(MARIBEL)), [], 'no prompt the core composed holds her name');
    // The model reads its own steps as it wrote them, her name where it wrote it and in no other line of its prompts.
    const elsewhere = prompts.flatMap((prompt) => prompt.split('\n').filter((line) => line.includes(MARIBEL) && !/^Step \d+\. Your (?:call|answer): /u.test(line)));
    assert.deepEqual(elsewhere, [], 'her name in the model\'s own steps alone');
    assert.ok(prompts.some((prompt) => prompt.includes(`Your answer: {"tool":"answer","call":null,"answer":{"text":"${MARIBEL} paid`)), 'its answer sent back, as it wrote it');
    assert.ok(prompts.some((prompt) => /unknown key \\?"why\\?"/u.test(prompt)), 'the member no entry names, told the model by its name');
    assert.ok(!answered.body.includes(MARIBEL) && !answered.plaintext.includes(MARIBEL), 'no reply holds it');
    assert.equal((answered.result as { answer: { text: string } }).answer.text, `${tag('PERSON')} paid ${tag('AMOUNT')} to ${tag('ORGANIZATION')}, as ${KNOWN_TO_THE_MODEL.person} said.`,
        'her page\'s tag; his name as written');
    assert.ok(prompts.some((prompt) => prompt.includes(`as ${KNOWN_TO_THE_MODEL.person} said`)), 'the answer sent back, his name as written');
    assert.deepEqual(await world.holding(MARIBEL), [], 'nothing the core holds');
});

// @lesson -- red with a relation's rows of one shape read in the order the server stores them (tools/sealed/testing/twoWorlds.ts,
// storedOrder): two jobs stored in another order in each world part the worlds on their ids, which their writers' timing moved.
test('@lesson a relation\'s rows of one shape are read in the order of their values but those the worlds draw apart, whatever order the server stores them in', () => {
    const job = (n: number, fingerprint: string) => ({
        job_id: columnRead(`job_${String(n).repeat(32)}`, 37), document_id: columnRead(`doc_${String(9 - n).repeat(32)}`, 37), request_fingerprint: columnRead(fingerprint, 65),
    });
    const [first, second] = [job(1, 'a'.repeat(64)), job(2, 'b'.repeat(64))];
    assert.deepEqual(storedOrder('ingest_jobs', [first, second]), storedOrder('ingest_jobs', [second, first]), 'one order, whatever the stored one');
    // A member APART names decides no order: two rows of one shape and one value but their fingerprints, keyed apart, keep the order read.
    const [x, y] = [job(3, 'c'.repeat(64)), job(3, 'd'.repeat(64))];
    assert.deepEqual([storedOrder('ingest_jobs', [x, y]), storedOrder('ingest_jobs', [y, x])], [[x, y], [y, x]]);
});

