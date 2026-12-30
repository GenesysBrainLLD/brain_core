// The channel's readers of an administrator's list of identities at the edge (packages/masker-wire/src/edge.ts): the request the core reads,
// the REST edge's audience alone, a page within the API's bounds and pairs asked in clear alone; and the answer the masker reads, a page
// masked whatever it is asked, a namespace a form slot, the material where its presentation says the masker's TLS renders it, none where
// it does not, and what its pairs are read off where it renders the pairs asked, each member of its form.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LIST_PAIRS_MOST, PAGE_CURSOR_MOST, PAGE_MOST, SEALED_CLEAR, TLS_CLEAR, exitsOf, isEdgeIdentityListAnswer, isEdgeIdentityListRequest } from './index.ts';

const ID = '0123456789abcdef';
const LEVELS = { forbidden: [], key: null, app: null, host: null };
const REQUEST = { credentialDigest: 'e'.repeat(64), audience: 'edge-rest', projectId: `prj_${'a'.repeat(24)}`, limit: null, cursor: null, clear: true, pairs: 0 };
const RENDERING = {
    policy: { ...LEVELS, released: [] }, rows: [], wraps: [], names: [], released: null,
    writings: [{ namespace: '1'.repeat(16), family: 'PERSON', space: `space_${'b'.repeat(24)}`, pieces: ['AAAA'] }, { namespace: '2'.repeat(16), family: 'PERSON', space: `space_${'b'.repeat(24)}`, pieces: ['AAAA'] }],
};
const IDENTITY = { identity: ID, type: 'PERSON', tag: `[PERSON_${ID}]`, root: ID, members: [ID], documents: 2, passages: 2, writings: 2, forms: 2 };

/** An answer asked in clear and rendered, `change` applied to a copy of it. */
function answer(change: (body: Record<string, any>) => void = () => undefined): unknown {
    const body: Record<string, any> = structuredClone({
        subject: 'TEST-subject', limits: null, host: null, forms: [['1'.repeat(16), '2'.repeat(16)]], rendering: RENDERING, pairs: null,
        page: { generation: 1, data: [IDENTITY], nextCursor: null, pairs: 0, presentation: exitsOf('clear', LEVELS, TLS_CLEAR, true).presentation },
    });
    change(body);
    return body;
}

/** The same identity masked: no slot, no rendering, the presentation's. */
const masked = (body: Record<string, any>) => {
    body.page.data[0].forms = 0;
    body.forms = [[]];
    body.rendering = null;
    body.page.presentation = exitsOf('masked', LEVELS, TLS_CLEAR, true).presentation;
};

// @lesson -- red with the answer's reader taking an identity of other members, values among them, or a rendering beside a masked page and
// none beside a rendered one (packages/masker-wire/src/edge.ts, isEdgeIdentityListAnswer): what only the masker renders read off the core.
test('@lesson the list\'s answer as the masker reads it: masked or rendered as its presentation says, a namespace a slot; a page that holds values, a rendering beside a masked page or none beside a rendered one, a slot more or fewer, a tag not its type\'s and id\'s, a presentation of the sealed path\'s, each refused', () => {
    assert.equal(isEdgeIdentityListAnswer(answer(), 0), true, 'the control: rendered');
    assert.equal(isEdgeIdentityListAnswer(answer(masked), 0), true, 'the control: masked');
    const refused: ReadonlyArray<readonly [string, (body: Record<string, any>) => void]> = [
        ['values on the page', (b) => { b.page.data[0].values = [{ tag: `[PERSON_${ID}]`, value: 'TEST' }]; }],
        ['a rendering beside a masked page', (b) => { masked(b); b.rendering = RENDERING; }],
        ['no rendering beside a rendered page', (b) => { b.rendering = null; }],
        ['a slot fewer', (b) => { b.forms = [['1'.repeat(16)]]; }],
        ['a slot more', (b) => { b.forms = [['1'.repeat(16), '2'.repeat(16), '3'.repeat(16)]]; }],
        ['a list of slots more', (b) => { b.forms = [...b.forms, []]; }],
        ['slots of a masked page', (b) => { masked(b); b.page.data[0].forms = 1; b.forms = [['1'.repeat(16)]]; }],
        ['a namespace of no grammar', (b) => { b.forms = [['1'.repeat(16), 'TEST']]; }],
        ['a tag of another type', (b) => { b.page.data[0].tag = `[ORGANIZATION_${ID}]`; }],
        ['a type of no identity', (b) => { b.page.data[0].type = 'AMOUNT'; b.page.data[0].tag = `[AMOUNT_${ID}]`; }],
        ["the sealed path's presentation", (b) => { b.page.presentation = exitsOf('clear', LEVELS, SEALED_CLEAR, true).presentation; }],
        ['a member more', (b) => { b.page.more = true; }],
        ['no caller', (b) => { delete b.subject; }],
    ];
    for (const [what, change] of refused) assert.equal(isEdgeIdentityListAnswer(answer(change), 0), false, what);
});

// @lesson -- red with the answer's reader taking a next cursor of any text (packages/masker-wire/src/edge.ts, isEdgeIdentityListAnswer):
// a cursor the edge serves that the surface's EdgeIdentityList does not hold, an identity's id or none.
test('@lesson the list\'s answer as the masker reads it names its next page by an identity\'s id or none: a cursor of other letters, length or a text of the core\'s, each refused', () => {
    assert.equal(isEdgeIdentityListAnswer(answer((b) => { b.page.nextCursor = ID; }), 0), true, 'the control: an identity\'s id');
    for (const cursor of [ID.toUpperCase(), ID.slice(1), `${ID}0`, 'TEST cursor', '']) {
        assert.equal(isEdgeIdentityListAnswer(answer((b) => { b.page.nextCursor = cursor; }), 0), false, JSON.stringify(cursor));
    }
});

// @lesson -- red with the request's reader taking the hosted MCP's audience, a page past the API's bounds, or a cursor no list writes
// (packages/masker-wire/src/edge.ts, isEdgeIdentityListRequest): an MCP host's call of the list, or a NUL, read at the core.
test('@lesson the list\'s request as the core reads it: the REST edge\'s audience alone, a page\'s size from 1 to 100 or none, an identity\'s id as its cursor or none, in clear or not; the hosted MCP\'s audience, a size of 0 or 101, a cursor of other letters or length, a NUL, a member more, each refused', () => {
    for (const read of [REQUEST, { ...REQUEST, limit: 1, cursor: ID }, { ...REQUEST, limit: PAGE_MOST, cursor: 'f'.repeat(16), clear: false }]) {
        assert.equal(isEdgeIdentityListRequest(read), true, JSON.stringify(read).slice(0, 120));
    }
    for (const read of [{ ...REQUEST, audience: 'edge-mcp' }, { ...REQUEST, limit: 0 }, { ...REQUEST, limit: PAGE_MOST + 1 }, { ...REQUEST, limit: 1.5 },
        { ...REQUEST, cursor: 'f'.repeat(PAGE_CURSOR_MOST) }, { ...REQUEST, cursor: '' }, { ...REQUEST, cursor: ID.toUpperCase() }, { ...REQUEST, cursor: `${ID.slice(1)}\u0000` },
        { ...REQUEST, clear: 'yes' }, { ...REQUEST, spaces: [] }, { ...REQUEST, credentialDigest: 'TEST' }]) {
        assert.equal(isEdgeIdentityListRequest(read), false, JSON.stringify(read).slice(0, 120));
    }
});

/** Three pairs asked: the page says so, and its pairs' material beside the rendering, a first of each writing the rendering hands. */
const withPairs = (body: Record<string, any>) => {
    body.page.pairs = 3;
    body.pairs = {
        state: 'AAAA', roots: [{ purpose: 1, space: null, counter: 1, kid: 'TEST-kid', blob: 'AAAA' }], inputs: [['0a'.repeat(8), '0b'.repeat(8)]],
        firsts: [[ID, '1'.repeat(16)], ['0c'.repeat(8), '2'.repeat(16)]],
    };
};

// @lesson -- red with the request's reader taking pairs asked masked, or past LIST_PAIRS_MOST (packages/masker-wire/src/edge.ts,
// isEdgeIdentityListRequest): the core asked for the material of pairs no rendering shows.
test('@lesson the list\'s request takes pairs from 0 to 100 asked in clear, none asked masked: a count asked masked, past 100, of no whole number or none at all, each refused', () => {
    for (const read of [{ ...REQUEST, pairs: 3 }, { ...REQUEST, pairs: LIST_PAIRS_MOST }, { ...REQUEST, clear: false }]) assert.equal(isEdgeIdentityListRequest(read), true, JSON.stringify(read));
    const { pairs: _, ...none } = REQUEST;
    for (const read of [{ ...REQUEST, clear: false, pairs: 3 }, { ...REQUEST, pairs: LIST_PAIRS_MOST + 1 }, { ...REQUEST, pairs: -1 }, { ...REQUEST, pairs: 1.5 },
        { ...REQUEST, pairs: '3' }, none]) {
        assert.equal(isEdgeIdentityListRequest(read), false, JSON.stringify(read));
    }
});

// @lesson -- red with the answer's reader taking pairs' material the page does not render, or a count of the page's other than the
// request's (packages/masker-wire/src/edge.ts, isEdgeIdentityListAnswer): the masker naming pairs no one asked, or saying fewer or more.
test('@lesson the list\'s answer carries its pairs\' material exactly where it renders the pairs asked, its page saying the count asked, 0 without them: material beside a masked page or a count of 0, a count other than asked, a count with no material, each refused', () => {
    assert.equal(isEdgeIdentityListAnswer(answer(withPairs), 3), true, 'the control: three asked, rendered');
    assert.equal(isEdgeIdentityListAnswer(answer(), 3), true, 'the control: asked, where no state is kept');
    const refused: ReadonlyArray<readonly [string, (body: Record<string, any>) => void, number]> = [
        ['material beside a masked page', (b) => { masked(b); withPairs(b); b.pairs.firsts = []; }, 3],
        ['material and a count, none asked', withPairs, 0],
        ['a count other than asked', (b) => { withPairs(b); b.page.pairs = 2; }, 3],
        ['material with a count of 0', (b) => { withPairs(b); b.page.pairs = 0; }, 3],
        ['material with a count of 0, none asked', (b) => { withPairs(b); b.page.pairs = 0; }, 0],
        ['a count with no material', (b) => { b.page.pairs = 3; }, 3],
    ];
    for (const [what, change, asked] of refused) assert.equal(isEdgeIdentityListAnswer(answer(change), asked), false, what);
});

// @lesson -- red with the pairs' material read of no form (packages/masker-wire/src/edge.ts, isListPairs): a state that is no blob, an
// input of the larger id first, a first of a writing the rendering does not hand, read as the core's word.
test('@lesson the pairs\' material as the masker reads it: a state of a blob\'s text, the roots\' wraps, each input the smaller id first, each first once of a writing the rendering hands; each other form refused', () => {
    const refused: ReadonlyArray<readonly [string, (pairs: Record<string, any>) => void]> = [
        ['a state of no blob', (p) => { p.state = 'TEST state'; }],
        ['no root', (p) => { p.roots = []; }],
        ['a root of another form', (p) => { p.roots = [{ ...p.roots[0], purpose: 'root' }]; }],
        ['an input of the larger id first', (p) => { p.inputs = [['0b'.repeat(8), '0a'.repeat(8)]]; }],
        ['an input of other letters', (p) => { p.inputs = [['0A'.repeat(8), '0b'.repeat(8)]]; }],
        ['an input of three ids', (p) => { p.inputs = [['0a'.repeat(8), '0b'.repeat(8), '0c'.repeat(8)]]; }],
        ['a first of a writing not handed', (p) => { p.firsts = [[ID, '3'.repeat(16)]]; }],
        ['a first twice', (p) => { p.firsts = [[ID, '1'.repeat(16)], [ID, '2'.repeat(16)]]; }],
        ['a member more', (p) => { p.count = 3; }],
    ];
    for (const [what, change] of refused) assert.equal(isEdgeIdentityListAnswer(answer((b) => { withPairs(b); change(b.pairs); }), 3), false, what);
});
