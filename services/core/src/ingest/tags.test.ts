// The core reads the tags of gbtag/1 with the package's grammar alone (packages/gbtag): the
// retyping of a request's content and anchors under a type map, and the types its anchors propose. Every type with an id
// the package holds is read through the two, and the other kinds -- a Tier 3 tag, a card, a pending person -- through none. The types are written once, in the package: no module of the core, its
// suites among them, spells their alternation or their whole set again, since a copy in a reader none of these tests
// drives would part from the package the day the package changed, and nothing would say so. The schema's list is the
// one exception, which gate 15 makes, and it is held equal to the package's. And ENTITY_ANCHOR, the shape of an anchor a
// request or a query carries, beside the strict grammar: what it admits and what it refuses; and the contract's other form,
// the pending person it refuses in a content, read beside the grammar on generated strings.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { TIER12_TYPES, TIER3_TYPES, cardTag, parseTags, tier12Tag, tier3Tag } from '../../../../packages/gbtag/src/index.ts';
import { SCAN_EXT } from '../../../../tools/indexer/config.ts';
import { ENTITY_TYPES } from '../schema/columns.ts';
import { ENTITY_ANCHOR, containsPendingPersonTag, parseIngestionRequest, proposedTypes, type TypeMap } from './contract.ts';

const REPO = join(import.meta.dirname, '..', '..', '..', '..');
const MEMORY_ID = '0123456789abcdef0123456789abcdef';
const NS = '051bdf696870ec9e';
/** The id of the n-th tag of a case: 16 lowercase hex, each its own. */
const idOf = (n: number) => n.toString(16).padStart(16, 'c');

const body = (content: string, entityAnchors: readonly string[]) => ({ source: { type: 'text', content, memoryId: MEMORY_ID, entityAnchors } });

/** A request's content and anchors as the contract hands them on, read under a type map. */
function readUnder(content: string, entityAnchors: readonly string[], typeMap: TypeMap) {
    const parsed = parseIngestionRequest(body(content, entityAnchors), typeMap);
    assert.ok(parsed.ok, JSON.stringify(parsed));
    return { content: parsed.request.content, entityAnchors: parsed.request.entityAnchors };
}

test('every type with an id the package holds is read through its grammar: proposed by an anchor, and retyped to the winner in the content and the anchors', () => {
    const tags = TIER12_TYPES.map((type, i) => tier12Tag(type, idOf(i)));
    assert.deepEqual([...proposedTypes(tags)], TIER12_TYPES.map((type, i) => [idOf(i), type]));
    // Each won by the type after it, so that every type is read and written.
    const winners = TIER12_TYPES.map((_, i) => TIER12_TYPES[(i + 1) % TIER12_TYPES.length]!);
    const won = winners.map((type, i) => tier12Tag(type, idOf(i)));
    const map: TypeMap = new Map(winners.map((type, i) => [idOf(i), type]));
    assert.deepEqual(readUnder(`Met ${tags.join(' and ')}.`, tags, map), { content: `Met ${won.join(' and ')}.`, entityAnchors: won });
});

test('a Tier 3 tag, a card and a pending person have no id: none proposes a type, none is retyped', () => {
    const counted = TIER3_TYPES.map((type, i) => tier3Tag(type, NS, i + 1));
    const card = cardTag('1234');
    const pending = '[PERSON_PENDING_1]';
    assert.deepEqual(parseTags([...counted, card, pending].join(' ')).map((t) => t.kind), [...counted.map(() => 'tier3'), 'card', 'pending']);
    assert.deepEqual([...proposedTypes([...counted, card, pending])], []);
    // The map names the Tier 3 namespace as if it were an id: to the grammar it is none.
    const map: TypeMap = new Map([[NS, 'PERSON']]);
    const content = `Paid ${counted.join(', ')} by ${card}.`;
    assert.deepEqual(readUnder(content, [card], map), { content, entityAnchors: [card] });
    // A pending person never reaches the retyping: the contract refuses it in the content, and ENTITY_ANCHOR among the anchors.
    assert.equal(parseIngestionRequest(body(`Met ${pending}.`, []), map).ok, false);
    assert.equal(parseIngestionRequest(body('Met them.', [pending]), map).ok, false);
});

test('ENTITY_ANCHOR, beside the strict grammar: every tag with an id and every card the package builds, and a bare counter; never a Tier 3 tag or a pending person, which hold a second underscore', () => {
    assert.equal(ENTITY_ANCHOR.source, '^\\[[A-Z]+_[a-zA-Z0-9*]+\\]$');
    for (const [i, type] of TIER12_TYPES.entries()) {
        for (const id of [idOf(i), '0000000000000000', 'ffffffffffffffff']) assert.match(tier12Tag(type, id), ENTITY_ANCHOR);
    }
    for (const last4 of ['0000', '1234', '9999']) assert.match(cardTag(last4), ENTITY_ANCHOR);
    for (const type of TIER3_TYPES) {
        for (const counter of [1, 999_999]) assert.doesNotMatch(tier3Tag(type, NS, counter), ENTITY_ANCHOR);
    }
    for (const pending of ['[PERSON_PENDING_1]', '[PERSON_PENDING_999999]']) {
        assert.equal(parseTags(pending)[0]?.kind, 'pending');
        assert.doesNotMatch(pending, ENTITY_ANCHOR);
    }
    // Wider than the grammar: a run of capitals, an underscore and letters, digits or asterisks, which the grammar does not read as a tag.
    for (const counter of ['[AMOUNT_1]', '[ADDRESS_2]', '[DOB_3]']) {
        assert.match(counter, ENTITY_ANCHOR);
        assert.deepEqual(parseTags(counter), []);
    }
});

/** Every module of the core, its suites and their helpers among them: each file under services/core/ of an ending the index takes as a module. */
function coreModules(): string[] {
    const walk = (dir: string): string[] => readdirSync(join(REPO, dir), { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? (entry.name === 'node_modules' ? [] : walk(`${dir}/${entry.name}`)) : [`${dir}/${entry.name}`]);
    return walk('services/core').filter((file) => SCAN_EXT.some((ending) => file.endsWith(ending)) && !file.endsWith('.d.ts'));
}

/**
 * The one module of the core that holds the set, for the CHECK on core.entity_identity's type: gate 15 refuses the schema
 * any import out of its directory (tools/ddl/escapes.ts), so its list is its own, held equal to the package's.
 */
const SCHEMA_COPY = 'services/core/src/schema/columns.ts';

const word = (name: string) => new RegExp(`(?<![A-Za-z0-9_])${name}(?![A-Za-z0-9_])`, 'u');
const NAMES = TIER12_TYPES.join('|');
/** Two of the types joined by `|`, as an alternation spells them. */
const ALTERNATION = new RegExp(`(?<![A-Za-z0-9_])(?:${NAMES})\\|(?:${NAMES})(?![A-Za-z0-9_])`, 'u');

/** What a module's text declares of the types with an id itself: their alternation, or every one of them in an array or a regular expression. */
function tier12Copies(file: string, text: string): string[] {
    const found: string[] = [];
    const alternation = ALTERNATION.exec(text);
    if (alternation !== null) found.push(`an alternation, ${alternation[0]}`);
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node): void => {
        const line = () => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
        if (ts.isArrayLiteralExpression(node)) {
            const strings = node.elements.filter(ts.isStringLiteralLike).map((e) => e.text);
            if (TIER12_TYPES.every((type) => strings.includes(type))) found.push(`every type in an array, line ${line()}`);
        }
        if (ts.isRegularExpressionLiteral(node) && TIER12_TYPES.every((type) => word(type).test(node.text))) {
            found.push(`every type in a regular expression, line ${line()}`);
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
}

test('no module of the core declares the types with an id itself, its suites included: no alternation of them, no array or regular expression of every one', () => {
    // The reading, on what a second copy looks like -- the regular expression the contract held, one that leaves a type
    // out, the schema's list, in another order -- and on what the core holds of the names that is no copy of the set: the
    // extraction's own vocabulary, the class of names in a type and in SQL.
    const quoted = TIER12_TYPES.map((type) => `'${type}'`);
    const copies: ReadonlyArray<readonly [string, number]> = [
        [`export const TAG = /\\[(${NAMES})_([0-9a-f]{16})\\]/g;`, 2],
        [`const tag = /^\\[(${TIER12_TYPES.slice(0, -1).join('|')})_([0-9a-f]{16})\\]$/;`, 1],
        [`export const ENTITY_TYPES = [${quoted.join(', ')}] as const;`, 1],
        [`const types = [\n    ${[...quoted].reverse().join(',\n    ')},\n];`, 1],
        [`const types = [${quoted.slice(0, 6).join(', ')}, 'STRUCTURAL'] as const;`, 0],
        [`type Name = ${quoted.slice(0, 3).join(' | ')};`, 0],
        [`const check = sql\`entity_type IN (${quoted.slice(0, 3).join(',')})\`;`, 0],
        [`const message = 'the types are ${TIER12_TYPES.join(', ')}';`, 0],
    ];
    for (const [text, count] of copies) assert.equal(tier12Copies('x.ts', text).length, count, text);
    const modules = coreModules();
    assert.ok(modules.length > 200 && ['services/core/src/ingest/contract.ts', 'services/core/src/ingest/document/derived.ts', SCHEMA_COPY,
        'services/core/src/ingest/tags.test.ts'].every((m) => modules.includes(m)), `${modules.length} modules`);
    const { [SCHEMA_COPY]: schema, ...found } = Object.fromEntries(modules.map((m) => [m, tier12Copies(m, readFileSync(join(REPO, m), 'utf8'))])
        .filter(([, f]) => f.length > 0));
    assert.deepEqual(found, {});
    // The schema's list, once, and the package's set in its order: a type it drops, adds or moves is red here.
    assert.equal(schema?.length, 1, JSON.stringify(schema));
    assert.deepEqual(ENTITY_TYPES, TIER12_TYPES);
});

/** xorshift32, seeded: the same strings at every run. */
function seeded(seed: number): () => number {
    let x = seed >>> 0;
    return () => {
        x ^= x << 13; x >>>= 0;
        x ^= x >>> 17;
        x ^= x << 5; x >>>= 0;
        return x;
    };
}

test('the pending person, beside the strict grammar: the contract finds every pending the grammar reads, and a counter past six digits too', () => {
    const next = seeded(0x7a65);
    const forms = (n: number) => [tier12Tag('PERSON', idOf(n)), tier12Tag('ORGANIZATION', idOf(n)), tier3Tag('AMOUNT', NS, 1 + (n % 999_999)), cardTag('1234'),
        `[PERSON_PENDING_${1 + (n % 999_999)}]`, `[PERSON_PENDING_${1_000_000 + n}]`, `[PERSON_PENDING_0${n}]`];
    const EDITS = ['[', ']', '_', 'A', 'a', 'F', '0', '9', ' ', 'PERSON_', 'PENDING_', '⟦'];
    const seen = { pending: 0, beyond: 0 };
    for (let n = 0; n < 20_000; n += 1) {
        const all = forms(n);
        let s = all[next() % all.length] as string;
        // None, one or two edits: a character replaced, put in or taken out, or text around it.
        for (let e = next() % 3; e > 0; e -= 1) {
            const at = next() % (s.length + 1);
            const piece = EDITS[next() % EDITS.length] as string;
            const how = next() % 4;
            s = how === 0 ? s.slice(0, at) + piece + s.slice(at + 1) : how === 1 ? s.slice(0, at) + piece + s.slice(at) : how === 2 ? s.slice(0, at) + s.slice(at + 1) : `${piece}${s}${piece}`;
        }
        const tags = parseTags(s);
        if (tags.some((tag) => tag.kind === 'pending')) {
            assert.ok(containsPendingPersonTag(s), JSON.stringify(s));
            seen.pending += 1;
        } else if (containsPendingPersonTag(s)) {
            // What the contract refuses beyond the grammar: a counter past six digits, a refusal on its own side.
            assert.match(s, /\[PERSON_PENDING_[1-9][0-9]{6,}\]/u, JSON.stringify(s));
            seen.beyond += 1;
        }
    }
    // The positive controls: each verdict read on many strings.
    assert.ok(seen.pending > 1_000 && seen.beyond > 1_000, JSON.stringify(seen));
});
