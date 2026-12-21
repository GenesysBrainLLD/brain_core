// The core's one text of a JSON value (jsonText.ts): what a type's declaration is compared by and an answer's reads are keyed by. No server.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sortedJsonText } from './jsonText.ts';

// @lesson -- red with a key's order read into a value's text, an array's order taken out of it, or an absent member written: two contracts of
// one content compared apart, or two of another compared alike (services/core/src/http/typeRoutes.ts, versionStanding).
test('@lesson a JSON value\'s text: its objects\' keys sorted at every depth, its arrays in their order; an undefined member absent and an undefined item null, as JSON writes them; an undefined value refused', () => {
    assert.equal(sortedJsonText({ b: 1, a: { d: [3, { f: 1, e: 2 }], c: null } }), '{"a":{"c":null,"d":[3,{"e":2,"f":1}]},"b":1}');
    assert.equal(sortedJsonText({ b: 1, a: 2 }), sortedJsonText({ a: 2, b: 1 }));
    assert.notEqual(sortedJsonText([1, 2]), sortedJsonText([2, 1]), 'an array keeps its order');
    assert.equal(sortedJsonText({ a: 1, gone: undefined }), sortedJsonText({ a: 1 }), 'an undefined member is absent');
    assert.equal(sortedJsonText([undefined, 'é']), '[null,"é"]');
    assert.throws(() => sortedJsonText(undefined), TypeError, 'an undefined value is the caller\'s to say');
});
