// No authorization on the Ingest write path is read from a token. The identity provider proves who writes; what they may
// do is decided from our tables, and packages/auth-server returns a closed record. Guarded on the CONSUMER side, where it
// is one property access away, two ways: TYPES -- the facts the kernel decides a write on name no claim, each member of a
// union read --; and a LEXICAL scan of every shipped module below the roots for the claim names, as identifiers, property
// names, keys and whole string values, escaped or not.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { Node, Project, type SourceFile, type ts } from 'ts-morph';

const REPO = join(import.meta.dirname, '../../../..');
const INGEST = join(REPO, 'services/core/src/ingest');
const KERNEL = join(REPO, 'packages/kernel-authorization/src');
const CONTRACT = join(INGEST, 'contract.ts');

/** Claim names that answer "what may this subject do". Exact-token match. */
const AUTHORIZATION_CLAIMS = [
    'roles', 'groups', 'permissions', 'permission', 'scopes', 'scp', 'entitlements', 'authorities',
    'privileges', 'realm_access', 'resource_access', 'acl', 'is_admin', 'isAdmin', 'claims', 'customClaims',
    'email', 'emailVerified', 'email_verified',
];

/**
 * The shipped modules under `dir`, at any depth. @lesson -- every depth, since the project below loads what these modules import,
 * never what imports them: listed at its top level alone, a caller one directory down could read `actor.roles` with every test here green.
 */
function shipped(dir: string): string[] {
    return readdirSync(dir, { recursive: true, encoding: 'utf8' })
        .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts')).sort().map((f) => join(dir, f));
}

/** What both scans read. */
const SHIPPED = [...shipped(INGEST), ...shipped(KERNEL)];

const project = new Project({
    skipAddingFilesFromTsConfig: true,
    compilerOptions: { allowImportingTsExtensions: true, noEmit: true, strict: true },
});
for (const f of SHIPPED) project.addSourceFileAtPath(f);
project.resolveSourceFileDependencies();

const rel = (abs: string) => relative(REPO, abs).split(sep).join('/');

test('scope: the scans read every module below a root, at any depth, and no suite', () => {
    // @lesson -- a tree of its own holds the collector's depth, whatever the roots hold: red with `recursive` dropped.
    const root = mkdtempSync(join(tmpdir(), 'shipped-'));
    try {
        for (const f of ['admission.ts', 'admission.test.ts', 'http/route.ts', 'http/v1/bind.ts', 'http/v1/bind.test.ts', 'http/README.md']) {
            mkdirSync(dirname(join(root, f)), { recursive: true });
            writeFileSync(join(root, f), '');
        }
        assert.deepEqual(shipped(root), ['admission.ts', 'http/route.ts', 'http/v1/bind.ts'].map((f) => join(root, f)));
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('types: the facts a write is decided on name no authorization claim', () => {
    const facts = project.getSourceFileOrThrow(join(KERNEL, 'spaceWrite.ts')).getTypeAliasOrThrow('SpaceWriteFacts').getType();
    const names: string[] = [];
    const walk = (t: ReturnType<typeof facts.getNonNullableType>) => {
        // Each member of a union as well: getProperties() gives a union only what they share.
        for (const p of [t, ...t.getUnionTypes()].flatMap((member) => member.getProperties())) {
            names.push(p.getName());
            const decl = p.getValueDeclaration();
            if (decl) walk(decl.getType().getNonNullableType());
        }
    };
    walk(facts);
    assert.ok(names.length > 5, 'the walk saw the facts');
    assert.deepEqual(names.filter((n) => AUTHORIZATION_CLAIMS.includes(n)), []);
});

/** Every authorization claim `file` names in code: identifiers, strings and templates, by value. */
function claimsNamed(file: SourceFile): Array<{ line: number; token: string }> {
    const out: Array<{ line: number; token: string }> = [];
    for (const node of file.getDescendants()) {
        const token = Node.isIdentifier(node) ? node.getText() // ts-morph gives an identifier's value, escapes decoded
            : Node.isStringLiteral(node) || Node.isNoSubstitutionTemplateLiteral(node) ? node.getLiteralValue()
                : null;
        if (token !== null && AUTHORIZATION_CLAIMS.includes(token)) out.push({ line: node.getStartLineNumber(), token });
    }
    return out;
}

test('lexical: no shipped module of the write path names an authorization claim in code', () => {
    const findings: string[] = [];
    const scanned: string[] = [];
    for (const path of SHIPPED) {
        scanned.push(path);
        for (const { line, token } of claimsNamed(project.getSourceFileOrThrow(path))) findings.push(`${rel(path)}:${line}: "${token}"`);
    }
    // A scan that reads nothing finds nothing, and says so in green.
    assert.ok(scanned.includes(CONTRACT) && scanned.includes(join(INGEST, 'document', 'stageOne.ts')), 'the scan read the write path, its stages one directory down');
    assert.deepEqual(findings, [], findings.join('\n'));
});

test('lexical: the scan sees every claim on the list, as an identifier, a string or a template, escaped or not', () => {
    // @lesson -- the probe goes through the scan's own function and names every claim once, the three forms taken in turn, plain and
    // escaped, the names written out here, not read from the list, so that a name dropped from the list is one the probe still names.
    // @lesson -- a string or a template is compared by its value, as an identifier is by the value ts-morph gives it: an escape hides
    // no claim, and the probe spells names escaped in each form. A name put together at run time is not one the scan reads.
    const names = [
        'roles', 'groups', 'permissions', 'permission', 'scopes', 'scp', 'entitlements', 'authorities',
        'privileges', 'realm_access', 'resource_access', 'acl', 'is_admin', 'isAdmin', 'claims', 'customClaims',
        'email', 'emailVerified', 'email_verified',
    ];
    const escaped = (n: string) => `\\u${n.charCodeAt(0).toString(16).padStart(4, '0')}${n.slice(1)}`;
    const spellings = [
        (n: string) => `t.${n}`, (n: string) => `t['${n}']`, (n: string) => `t[\`${n}\`]`,
        (n: string) => `t.${escaped(n)}`, (n: string) => `t['${escaped(n)}']`, (n: string) => `t[\`${escaped(n)}\`]`,
    ];
    const probe = new Project({ useInMemoryFileSystem: true }).createSourceFile('probe.ts',
        `declare const t: any;\nexport const r = [${names.map((n, i) => spellings[i % spellings.length](n)).join(', ')}];`);
    assert.deepEqual(claimsNamed(probe).map((hit) => hit.token), names);
});
