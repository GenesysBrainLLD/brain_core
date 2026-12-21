// What a request's headers name, read with nothing sent: the bearer it presents.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { presentedBearer } from './requestHeaders.ts';

test('the bearer: the scheme in any case and one space or more, its credential as sent; none for no header, an empty one or another scheme', () => {
    assert.equal(presentedBearer({ authorization: 'Bearer gbs_x' }), 'gbs_x');
    assert.equal(presentedBearer({ authorization: 'bearer   gbs_x' }), 'gbs_x', 'RFC 7235: the scheme is case-insensitive');
    assert.equal(presentedBearer({ authorization: 'BEARER gbs_x y' }), 'gbs_x y', 'what follows is the credential, which the session layer reads by its shape');
    for (const authorization of [undefined, '', 'Bearer', 'Bearer ', 'Basic dXNlcjpwYXNz', 'Bearergbs_x']) {
        assert.equal(presentedBearer(authorization === undefined ? {} : { authorization }), null, String(authorization));
    }
});
