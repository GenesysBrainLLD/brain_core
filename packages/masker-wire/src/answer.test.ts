// The answer member as the masker reads it at the edge (answer.ts, isSearchAnswerMember): exactly the core's nine members of their types,
// its partial reads of their two shapes, its units stated twice and their total where any, why no answer came where none did, held before
// the masker passes it to a client; and the rows beside it (edge.ts, isEdgeSearchAnswer), none holding a member a rendering gives.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NO_ANSWER_TEXTS, isSearchAnswerMember } from './answer.ts';
import { isEdgeSearchAnswer, isHistoryRendering, isKeptReleased, isToolRendering } from './edge.ts';

const ANSWER = Object.freeze({
    want: 'reason', text: 'TEST [PERSON_0123456789abcdef] paid [RESULT_0123456789abcdef_1].', stated: true, from: 'memory', complete: false,
    partialReads: [{ step: 0, tool: 'search', why: 'ranked' }, { step: 2, tool: 'records', why: 'not_complete', call: { type: 'payment', where: {} } }],
    reasoned: true, steps: 3,
    restsOn: [{ documentId: 'doc_TEST', ordinal: 1 }, { spaceId: 'space-TEST', recordId: 'rec_TEST' }, { documentId: 'doc_TEST', table: 1, line: 2 }, { documentId: 'doc_TEST' },
        { typeId: 'typ_TEST', version: 2 }, { step: 3 }],
    handles: ['[RESULT_0123456789abcdef_1]'],
});

/** A unit stated twice, as an answer member gives it: each value's line, as written, and its document's day. */
const TWICE = { unit: 'Lot 7', values: [{ documentId: 'doc_B', table: 1, line: 2, value: '[AMOUNT_0123456789abcdef_2]', day: '2026-01-15' },
    { documentId: 'doc_A', table: 1, line: 2, value: null, day: null }] };

// @lesson -- red with a reader that passes a member it does not name: a member the core never writes -- values said shown or withheld
// among them -- would reach a client the edge vouches for. Red with the completeness nullable: a direct answer's is false, never null.
test('@lesson the answer member read at the edge: exactly the nine members of their types, its partial reads of their shapes; a member of another name, values said shown or withheld among them, or one of the nine of another type, refused', () => {
    assert.equal(isSearchAnswerMember(ANSWER), true);
    assert.equal(isSearchAnswerMember({ ...ANSWER, complete: true, partialReads: [] }), true, 'complete');
    const direct = { ...ANSWER, want: 'answer', complete: false, partialReads: [{ step: 0, tool: 'search', why: 'ranked' }], reasoned: false, steps: 0, handles: [] };
    assert.equal(isSearchAnswerMember(direct), true, 'a direct answer');
    assert.equal(isSearchAnswerMember({ ...ANSWER, unitsStatedTwice: [TWICE, { ...TWICE, unit: 'Lot 8', valuesTotal: 5 }] }), true, 'units stated twice');
    assert.equal(isSearchAnswerMember({ ...ANSWER, unitsStatedTwice: [TWICE], unitsStatedTwiceTotal: 7 }), true, 'the units in all');
    assert.equal(isSearchAnswerMember({ ...ANSWER, partialReads: [{ step: 2, tool: 'private', why: 'cut', call: { op: 'filter' } }] }), true, 'a computation shown in part');
    const { handles: _handles, ...withoutHandles } = ANSWER;
    const { partialReads: _reads, ...withoutReads } = ANSWER;
    const read = ANSWER.partialReads[1]!;
    for (const [what, value] of [
        ['a member of another name', { ...ANSWER, clear: 'TEST' }], ['values said shown', { ...ANSWER, shown: [] }], ['values said withheld', { ...ANSWER, withheld: [] }],
        ['one of the nine missing', withoutHandles], ['no partial reads', withoutReads], ['a want of rows', { ...ANSWER, want: 'rows' }],
        ['a handle of another form', { ...ANSWER, handles: ['RESULT_1'] }], ['a handle twice', { ...ANSWER, handles: [ANSWER.handles[0], ANSWER.handles[0]] }],
        ['a resting row of no shape', { ...ANSWER, restsOn: [{ documentId: 'doc_TEST', ordinal: 1, line: 2 }] }], ['a place 0', { ...ANSWER, restsOn: [{ documentId: 'doc_TEST', ordinal: 0 }] }],
        ['a step 0', { ...ANSWER, restsOn: [{ step: 0 }] }], ['a step beside a row\'s members', { ...ANSWER, restsOn: [{ step: 2, documentId: 'doc_TEST' }] }],
        ['a document of no id', { ...ANSWER, restsOn: [{ documentId: 7 }] }], ['a version 0', { ...ANSWER, restsOn: [{ typeId: 'typ_TEST', version: 0 }] }],
        ['a version beside a document', { ...ANSWER, restsOn: [{ typeId: 'typ_TEST', version: 1, documentId: 'doc_TEST' }] }], ['a document beside a record\'s member', { ...ANSWER, restsOn: [{ documentId: 'doc_TEST', recordId: 'rec_TEST' }] }],
        ['a step count of no integer', { ...ANSWER, steps: 1.5 }], ['a completeness of no boolean', { ...ANSWER, complete: 'yes' }],
        ['a completeness null', { ...direct, complete: null }], ['no object', [ANSWER]],
        ['a partial read of a member more', { ...ANSWER, partialReads: [{ ...read, value: 'TEST' }] }], ['a partial read of no step', { ...ANSWER, partialReads: [{ ...read, step: -1 }] }],
        ['a partial read of another tool', { ...ANSWER, partialReads: [{ ...read, tool: 'answer' }] }], ['a partial read of no why', { ...ANSWER, partialReads: [{ ...read, why: 'other' }] }],
        ['a partial read whose call is no object', { ...ANSWER, partialReads: [{ ...read, call: 'records' }] }],
        ['no unit stated twice in its list', { ...ANSWER, unitsStatedTwice: [] }], ['a unit stated twice of one value', { ...ANSWER, unitsStatedTwice: [{ ...TWICE, values: TWICE.values.slice(0, 1) }] }],
        ['a stated line of a member more', { ...ANSWER, unitsStatedTwice: [{ ...TWICE, values: [{ ...TWICE.values[0], document: 'doc_TEST' }, TWICE.values[1]] }] }],
        ['a stated line of no day', { ...ANSWER, unitsStatedTwice: [{ ...TWICE, values: [TWICE.values[0], { documentId: 'doc_A', table: 1, line: 2, value: null }] }] }],
        ['a total no larger than the values shown', { ...ANSWER, unitsStatedTwice: [{ ...TWICE, valuesTotal: 2 }] }],
        ['the units in all with no unit', { ...ANSWER, unitsStatedTwiceTotal: 7 }], ['the units in all no more than those given', { ...ANSWER, unitsStatedTwice: [TWICE], unitsStatedTwiceTotal: 1 }],
        ['the units in all of no whole number', { ...ANSWER, unitsStatedTwice: [TWICE], unitsStatedTwiceTotal: 2.5 }],
    ] as const) {
        assert.equal(isSearchAnswerMember(value), false, what);
    }
});

/** A member that says why no answer came: its cause's text and action, stated false, resting on no row and no handle. */
const NONE = Object.freeze({
    want: 'reason', text: NO_ANSWER_TEXTS.time_ran_out, stated: false, complete: false, partialReads: [], reasoned: true, steps: 2, restsOn: [], handles: [],
    noAnswer: { cause: 'time_ran_out', action: 'retry' },
});

// @lesson -- red with where an answer comes from read loosely (answer.ts, isSearchAnswerMember): an answer that says nothing of it, or the
// memory's where it is not stated, reaches the reader.
test('@lesson an answer\'s member says where it comes from wherever one came, the memory exactly where it is stated: one saying none, of another word, the memory\'s unstated or what the model knows stated, refused; a member of no answer says none', () => {
    const beyond = { ...ANSWER, stated: false, restsOn: [], handles: [] };
    assert.deepEqual([isSearchAnswerMember({ ...beyond, from: 'knowledge' }), isSearchAnswerMember({ ...beyond, from: 'unknown' })], [true, true], 'beyond the memory');
    const { from: _from, ...saysNone } = ANSWER;
    for (const [what, value] of [['none said', saysNone], ['another word', { ...ANSWER, from: 'both' }], ['the memory\'s, unstated', { ...beyond, from: 'memory' }],
        ['what the model knows, stated', { ...ANSWER, from: 'knowledge' }], ['a member of no answer saying one', { ...NONE, from: 'unknown' }]] as const) {
        assert.equal(isSearchAnswerMember(value), false, what);
    }
});

// @lesson -- red with a member of no answer read by its types alone (answer.ts, isSearchAnswerMember, isNoAnswer): a member that says no
// answer came reaches a client stated, resting on a row or a handle, in another cause's words or with an action its cause does not name.
test('@lesson a member that says why no answer came is read with its cause\'s text and action alone, stated false, on no row and no handle; stated, another cause\'s text or action, a row, a handle, a cause of no list or a member more, refused', () => {
    assert.equal(isSearchAnswerMember(NONE), true, 'the control');
    for (const [cause, action] of [['model_declined', 'fix_request'], ['no_usable_step', 'retry'], ['no_supported_answer', 'retry'], ['unheld_forms', 'retry']] as const) {
        assert.equal(isSearchAnswerMember({ ...NONE, text: NO_ANSWER_TEXTS[cause], noAnswer: { cause, action } }), true, `the control, ${cause}`);
    }
    for (const [what, value] of [
        ['stated true', { ...NONE, stated: true }], ['another cause\'s text', { ...NONE, text: NO_ANSWER_TEXTS.no_usable_step }],
        ['the forms\' cause in the words of the memory\'s on nothing shown', { ...NONE, text: NO_ANSWER_TEXTS.no_supported_answer, noAnswer: { cause: 'unheld_forms', action: 'retry' } }],
        ['the model\'s own words', { ...NONE, text: 'TEST I do not know.' }], ['another action', { ...NONE, noAnswer: { cause: 'time_ran_out', action: 'fix_request' } }],
        ['another action, a declined question asked again', { ...NONE, text: NO_ANSWER_TEXTS.model_declined, noAnswer: { cause: 'model_declined', action: 'retry' } }],
        ['a row in restsOn', { ...NONE, restsOn: [{ documentId: 'doc_TEST', ordinal: 1 }] }], ['a handle', { ...NONE, handles: ['[RESULT_0123456789abcdef_1]'] }],
        ['an unknown cause', { ...NONE, noAnswer: { cause: 'not_stated', action: 'retry' } }],
        ['a noAnswer with a member more', { ...NONE, noAnswer: { ...NONE.noAnswer, text: NONE.text } }],
    ] as const) {
        assert.equal(isSearchAnswerMember(value), false, what);
    }
});

// @lesson -- red with the search's answer read with any member in its rows (edge.ts, isEdgeSearchAnswer; packages/seal/src/formats.ts,
// holdsRendered): a value a core wrote beside a row's tag reaches a client at the edge as the masker's, asked in clear, masked or with no
// consent.
test('@lesson the search\'s rows read at the edge: a row holding values or briefValues, members a rendering gives, refused, whichever row, asked in clear or not; the control, rows of the core\'s own members, an answer beside them, a rendering of their shape', () => {
    const rows = [{ documentId: 'doc_TEST', text: 'TEST [PERSON_0123456789abcdef] signed.' }, { documentId: 'doc_TEST' }];
    const rendering = {
        policy: { forbidden: [], released: [], key: null, app: null, host: null }, rows: rows.map(() => ({ space: 'space-TEST', text: null, brief: null, now: null, beside: [] })),
        writings: [], wraps: [], names: [], released: null,
    };
    assert.equal(isEdgeSearchAnswer({ data: rows, partial: false }, false), true, 'the control');
    assert.equal(isEdgeSearchAnswer({ data: rows, partial: true, answer: ANSWER }, false), true, 'the control, an answer beside the rows');
    assert.equal(isEdgeSearchAnswer({ data: rows, partial: false, rendering }, true), true, 'the control, asked in clear');
    const written = [{ tag: '[PERSON_0123456789abcdef]', value: 'TEST Ravel Quintavalle' }];
    for (const member of ['values', 'briefValues']) {
        for (const [what, held] of [['its pairs', written], ['none', []]] as const) {
            for (const at of [0, 1]) {
                const data = rows.map((row, index) => (index === at ? { ...row, [member]: held } : row));
                assert.equal(isEdgeSearchAnswer({ data, partial: false }, false), false, `${member} of ${what} on row ${at}`);
                assert.equal(isEdgeSearchAnswer({ data, partial: false, rendering }, true), false, `${member} of ${what} on row ${at}, asked in clear`);
            }
        }
    }
    // Outside those members, a tag beside members of any name is the row's own: a brief's party, beside its role or a member named value.
    for (const beside of [{ role: 'party' }, { value: 'TEST net' }, { reason: 'TEST moving house' }]) {
        const data = rows.map((row, index) => (index === 1 ? { ...row, brief: { parties: [{ tag: written[0]!.tag, ...beside }] } } : row));
        assert.equal(isEdgeSearchAnswer({ data, partial: false }, false), true, `the control, a brief's party beside ${Object.keys(beside)[0]}`);
    }
});

// @lesson -- red with the count of unused marked names read by its type alone (answer.ts, isSearchAnswerMember): a count past what a mark
// holds, below none or of no whole number reaches a client the edge vouches for.
test('@lesson a member that says how many marked names were not used: a whole count within the most a mark holds; past it, below none or of no whole number, refused', () => {
    for (const [unused, held] of [[0, true], [8, true], [9, false], [-1, false], [1.5, false]] as const) {
        assert.equal(isSearchAnswerMember({ ...ANSWER, marksUnused: unused }), held, `marksUnused ${unused}`);
    }
});

// @lesson -- red with a release's part's place read loosely (answer.ts, isSearchAnswerMember): a core that hands the masker a place of no
// tag, of a tag twice or of another member, or one with no mark, has the masker seal what a release found where its reader takes none.
test('@lesson a member that names a release\'s part\'s place: its tags alone, tags of the grammar each once, one at least, where names are marked; a place of none, a tag twice, a text of no tag, a member more, or no count of marks, refused', () => {
    const PERSON = '[PERSON_0123456789abcdef]';
    const ORG = '[ORGANIZATION_0123456789abcdef]';
    for (const [part, held] of [
        [{ tags: [PERSON] }, true], [{ tags: [PERSON, ORG, '[RESULT_0123456789abcdef_1]'] }, true], [{ tags: [] }, false], [{ tags: [PERSON, PERSON] }, false],
        [{ tags: ['TEST Varrow'] }, false], [{ tags: ['[PERSON_PENDING_1]'] }, false], [{ tags: [PERSON], text: 'TEST' }, false], [{ tags: PERSON }, false], [[PERSON], false],
    ] as const) {
        assert.equal(isSearchAnswerMember({ ...ANSWER, marksUnused: 0, part }), held, JSON.stringify(part));
    }
    assert.equal(isSearchAnswerMember({ ...ANSWER, part: { tags: [PERSON] } }), false, 'no count of marks');
});

// @lesson -- red with an answer's rendering read with its roots loosely (edge.ts, isClearRendering): a core that hands the masker roots of
// no wrap's shape, or an empty list, has it open what is no root.
test('@lesson an answer\'s rendering may name the workspace\'s roots, a list of wraps, one at least; roots of none, of another shape or no list, refused; none named, the control', () => {
    const rows = [{ documentId: 'doc_TEST', text: 'TEST [PERSON_0123456789abcdef] signed.' }];
    const base = { policy: { forbidden: [], released: [], key: null, app: null, host: null }, rows: rows.map(() => ({ space: 'space-TEST', text: null, brief: null, now: null, beside: [] })),
        writings: [], wraps: [], names: [], released: null };
    const cited = { cited: ANSWER.restsOn.map(() => null), results: [], cards: [] };
    const wrap = { purpose: 1, space: null, counter: 0, kid: 'TEST', blob: 'TEST' };
    const asked = (answer: unknown) => isEdgeSearchAnswer({ data: rows, partial: false, answer: ANSWER, rendering: { ...base, answer } }, true);
    assert.deepEqual([asked(cited), asked({ ...cited, roots: [wrap] })], [true, true], 'none named; a wrap');
    for (const roots of [[], [{ ...wrap, kid: 1 }], [{ ...wrap, more: 1 }], wrap]) assert.equal(asked({ ...cited, roots }), false, JSON.stringify(roots));
});

// @lesson -- red with a rendering read with no list of the names its project holds under a type of their own, or with one read loosely (edge.ts, isMaterial,
// isHeldName): the masker lets a name out by its tag alone, or by one of two types.
test('@lesson a rendering, a history\'s too, names each name whose tag may write another type once, by its identity\'s id, beside a name\'s type or none; no list, a name twice, a type of no name, an id of another grammar, a member more: refused', () => {
    const policy = { forbidden: [], released: [], key: null, app: null, host: null };
    const read = (names: unknown) => [
        isEdgeSearchAnswer({ data: [{ documentId: 'doc_TEST' }], partial: false, rendering: { policy, rows: [null], writings: [], wraps: [], released: null, ...(names === undefined ? {} : { names }) } }, true),
        isHistoryRendering({ policy, writings: [], wraps: [], released: null, messages: [], ...(names === undefined ? {} : { names }) }, []),
        isToolRendering({ policy, rows: [], writings: [], wraps: [], released: null, answer: { cited: [], results: [], cards: [] }, ...(names === undefined ? {} : { names }) }, []),
    ];
    const [one, two] = ['0123456789abcdef', 'fedcba9876543210'];
    for (const names of [[], [[one, 'PERSON'], [two, null]], [[one, 'LOCATION'], [two, 'ORGANIZATION']]]) assert.deepEqual(read(names), [true, true, true], JSON.stringify(names));
    for (const names of [undefined, null, [one], [[one]], [[one, 'PERSON'], [one, null]], [[one, 'EMAIL']], [[one, 'person']], [['TEST', 'PERSON']], [[one, 'PERSON', 1]], [[one, undefined]]]) {
        assert.deepEqual(read(names), [false, false, false], JSON.stringify(names));
    }
});

// @lesson -- red with a rendering read with what stands beside its rows loosely (edge.ts, isRowWritings' `beside`, isClearRendering's count):
// a core that hands the masker a writing for another value than a row's, or of another shape, has a value rendered by another record's write.
test('@lesson a rendering\'s row names one writing, or none, for each value beside the row, of its shape, its record\'s write and its page\'s; one too few, too many, of another shape or no list, refused; the control', () => {
    const entry = (value: string | null) => ({ field: 'fee', value, by: 'doc_TEST', day: null, writer: 'person' });
    const rows = [{ documentId: 'doc_TEST', text: 'TEST the fee.', not_compared: [entry('[AMOUNT_0123456789abcdef_1]')], challenged: [entry(null)] }, { documentId: 'doc_TEST' }];
    const writing = { space: 'space-TEST', writing: '0123456789abcdef', also: 'fedcba9876543210' };
    const asked = (beside: unknown) => isEdgeSearchAnswer({ data: rows, partial: false, rendering: { policy: { forbidden: [], released: [], key: null, app: null, host: null },
        rows: [{ space: 'space-TEST', text: null, brief: null, now: null, beside }, null], writings: [], wraps: [], names: [], released: null } }, true);
    assert.deepEqual([asked([writing, null]), asked([null, null])], [true, true], 'the control: a writing or none for each of the two values beside the row');
    for (const [what, beside] of [['one too few', [writing]], ['one too many', [writing, null, null]], ['no list', undefined],
        ['a writing of no page\'s', [{ space: 'space-TEST', writing: '0123456789abcdef' }, null]], ['a write of no namespace\'s form', [{ ...writing, writing: 'TEST' }, null]]] as const) {
        assert.equal(asked(beside), false, what);
    }
});

// @lesson -- red with a kept answer read loosely (edge.ts, isKeptReleased): a block handed with an answer's id of no reserved form, a turn's
// id of no client's form, no owner, no family or one no name is, or a member beside, reaching the masker's opening with what binds it unread.
test('@lesson a released answer a thread kept is read with what binds it, exactly: the answer\'s id of the reserved form, its blob in base64url, its turn\'s id of a client\'s form, its owner a text, its families names\' families in their order, one at the least', () => {
    const kept = { answer: `8${'a'.repeat(31)}`, blob: 'AAAA', message: `0${'b'.repeat(31)}`, owner: 'subject:TEST', families: ['PERSON', 'ORGANIZATION'] };
    assert.ok(isKeptReleased(kept), 'the control');
    const { owner: _owner, ...unowned } = kept;
    for (const [what, wrong] of [['a client\'s answer id', { ...kept, answer: `0${'a'.repeat(31)}` }], ['a blob of no base64url', { ...kept, blob: 'A+A=' }],
        ['a reserved turn id', { ...kept, message: `8${'b'.repeat(31)}` }], ['an empty owner', { ...kept, owner: '' }], ['an owner of no text', { ...kept, owner: 1 }], ['no owner', unowned],
        ['no family', { ...kept, families: [] }], ['a family of no name', { ...kept, families: ['AMOUNT'] }], ['families out of their order', { ...kept, families: ['ORGANIZATION', 'PERSON'] }],
        ['a member beside', { ...kept, conversation: 'conv_x' }]] as const) {
        assert.equal(isKeptReleased(wrong), false, what);
    }
});
