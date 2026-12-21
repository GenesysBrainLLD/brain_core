// The masker's vocabulary beside the package's, in its copies. The class of each type with an id: the masker's classOf, which the HMAC's
// message carries, and the registry's CHECK that refuses an identity of a type outside its class
// (services/core/src/schema/masking-registry.ts, entity_identity_class_type_chk), which gate 15 keeps from importing
// either the package or the masker; each class list and the CHECK's text are written here from the masker's and the package's own, and
// held equal to the schema's: a type the package adds, moves or reclasses is red here. And the Tier 3 set, which no module of the masker,
// its suites included, spells again -- two of its names joined by `|`, as an alternation spells them, or every one in an array or a
// regular expression --, so that no copy of it outlives the package's; the core's own guard, for the types with an id, is
// services/core/src/ingest/tags.test.ts. Here, in tools/: the core's suites reach no module of the masker, and the masker's reach no
// package, the parser among them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { TIER12_TYPES, TIER3_TYPES } from '../../packages/gbtag/src/index.ts';
import { ENTITY_CLASSES } from '../../services/core/src/schema/columns.ts';
import { TAG_CLASSES, classOf } from '../../services/masker/src/entities.ts';

const SCHEMA = join(import.meta.dirname, '..', '..', 'services', 'core', 'src', 'schema', 'masking-registry.ts');
const quoted = (s: string) => `'${s}'`;

/** The CHECK the masker's classes make: the names together, each other type alone in its class. */
function checkOf(classOf: (type: (typeof TIER12_TYPES)[number]) => string): string {
    const names = TIER12_TYPES.filter((type) => classOf(type) === 'name');
    return [`(entity_class = 'name') = (entity_type IN (${names.map(quoted).join(',')}))`,
        ...TIER12_TYPES.filter((type) => classOf(type) !== 'name').map((type) => `(entity_class <> ${quoted(classOf(type))} OR entity_type = ${quoted(type)})`)].join(' AND ');
}

test('the registry\'s classes are the masker\'s: its list of classes, and a CHECK that pairs each type with id with the class classOf gives it', () => {
    assert.deepEqual(ENTITY_CLASSES, TAG_CLASSES);
    const [, check] = /check\("entity_identity_class_type_chk", sql`([^`]*)`\)/u.exec(readFileSync(SCHEMA, 'utf8')) ?? [];
    assert.equal(check, checkOf(classOf));
    // The control: a type the masker read in another class is a CHECK the schema does not hold.
    assert.notEqual(check, checkOf((type) => (type === 'LOCATION' ? 'domain' : classOf(type))));
    assert.notEqual(check, checkOf((type) => (type === 'DOMAIN' ? 'identifier' : classOf(type))));
});

const MASKER = join(import.meta.dirname, '..', '..', 'services', 'masker');
const NAMES = TIER3_TYPES.join('|');
/** Two of the names joined by `|`, as an alternation spells them. */
const ALTERNATION = new RegExp(`(?<![A-Za-z0-9_])(?:${NAMES})\\|(?:${NAMES})(?![A-Za-z0-9_])`, 'u');
const word = (name: string) => new RegExp(`(?<![A-Za-z0-9_])${name}(?![A-Za-z0-9_])`, 'u');

/** Every module of the masker, its suites and their helpers among them: each TypeScript file under services/masker/. */
function maskerModules(): string[] {
    const walk = (dir: string): string[] => readdirSync(join(MASKER, dir), { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? (entry.name === 'node_modules' || entry.name.startsWith('.') ? [] : walk(`${dir}/${entry.name}`)) : [`${dir}/${entry.name}`]);
    return walk('.').filter((file) => /\.[mc]?ts$/u.test(file) && !file.endsWith('.d.ts')).map((file) => file.slice(2));
}

/** What a module's text spells of the Tier 3 set itself: two names joined by `|`, or every one in an array or a regular expression. */
function tier3Copies(file: string, text: string): string[] {
    const found: string[] = [];
    const alternation = ALTERNATION.exec(text);
    if (alternation !== null) found.push(`an alternation, ${alternation[0]}`);
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node): void => {
        const line = () => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
        if (ts.isArrayLiteralExpression(node)) {
            const strings = node.elements.filter(ts.isStringLiteralLike).map((e) => e.text);
            if (TIER3_TYPES.every((type) => strings.includes(type))) found.push(`every name in an array, line ${line()}`);
        }
        if (ts.isRegularExpressionLiteral(node) && TIER3_TYPES.every((type) => word(type).test(node.text))) {
            found.push(`every name in a regular expression, line ${line()}`);
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
}

test('no module of the masker spells the Tier 3 set again, its suites included: no alternation of its names, no array or regular expression of every one', () => {
    // The reading, on what a copy looks like -- the list mask() held, one in another order with a name more, the grammar's regular
    // expression -- and on what is none: a union of the names in a type, a record keyed by them, a comparison with each.
    const quoted = TIER3_TYPES.map((type) => `'${type}'`);
    const copies: ReadonlyArray<readonly [string, number]> = [
        [`const TIER3: readonly string[] = [${quoted.join(', ')}];`, 1],
        [`const types = [\n    ${[...quoted].reverse().join(',\n    ')},\n    'CARD',\n];`, 1],
        [`const tag = /\\[(${NAMES})_[0-9a-f]{16}_[1-9][0-9]{0,5}\\]/u;`, 2],
        ['const TIER3: readonly string[] = TIER3_TYPES;', 0],
        [`const code = { ${TIER3_TYPES.map((type, i) => `${type}: ${i + 1}`).join(', ')} };`, 0],
        [`if (type === ${quoted[0]} || type === ${quoted[2]}) return;`, 0],
        [`type Counted = ${quoted.join(' | ')};`, 0],
    ];
    for (const [text, count] of copies) assert.equal(tier3Copies('x.ts', text).length, count, text);
    const modules = maskerModules();
    assert.ok(modules.length > 150 && ['src/pipeline/mask.ts', 'src/entities.ts', 'src/codec/gbc1.test.ts'].every((m) => modules.includes(m)), `${modules.length} modules`);
    const found = Object.fromEntries(modules.map((m) => [m, tier3Copies(m, readFileSync(join(MASKER, m), 'utf8'))]).filter(([, f]) => f.length > 0));
    assert.deepEqual(found, {});
});
