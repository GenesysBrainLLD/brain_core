// @lesson -- a boundary config that is never executed is no gate. One rule of .dependency-cruiser.cjs written with a `to.anyOf`,
// which dependency-cruiser's config schema does not have, makes the tool refuse the WHOLE config: not "one rule missing" but no
// boundary gate at all, while the file sits in the tree looking like one.
//
// A config that does not validate is a gate that does not exist. The validation test below is that sentence in a form that
// cannot go stale.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import ts from 'typescript';
import { cruise, type ICruiseOptions, type ICruiseResult, type IRegularForbiddenRuleType } from 'dependency-cruiser';
import { statusOf } from './boundaries/cruise.ts';
import { hiddenLoads } from './boundaries/hiddenLoads.ts';
import { CORE, MASKER, coreClosure, isCoreProduct, maskerClosure, reach, treeCruise } from './boundaries/maskerClosure.ts';
import { ranToItsEnd } from './indexer/testing/child.ts';
import { repoFiles } from './files.ts';

const require = createRequire(import.meta.url);

// The validator is a generated .mjs with no type declaration: createRequire reaches it without an untyped-import error, and Node 24
// can require() an ESM module with no top-level await, as this one is. The path runs RELATIVE into node_modules on purpose, for the
// package's exports map does not publish this subpath and a bare specifier throws (the test below). The indexer keeps such a path out
// of index/edge.jsonl and index/test_covers.jsonl, which tools/indexer/modules.test.ts holds.
const VALIDATOR = 'dependency-cruiser/src/schema/configuration.validate.mjs';
const validate = (require(`../node_modules/${VALIDATOR}`)
    .default) as ((config: unknown) => boolean) & { errors?: unknown[] };

/**
 * The shipped rule type, which notices the tool growing a field, narrowed as .dependency-cruiser.cjs narrows it: upstream `path` and
 * `pathNot` are `string | string[]`, which does not compile where a law below hands one to `new RegExp` or `match`. The narrowing is
 * ASSERTED below over the real config, because `require()` returns `any` and a type alias proves nothing about the file on disk.
 */
type Rule = IRegularForbiddenRuleType & {
    to: { path?: string; pathNot?: string };
    from: { path?: string; pathNot?: string };
};
const config = require('../.dependency-cruiser.cjs') as { forbidden: Rule[]; options: ICruiseOptions };

test('the vendored validator is reachable only by a relative path, which is why one is used', () => {
    // @lesson — a bare specifier is the obvious tidy-up and it does not work. Asserted
    // rather than narrated, so the day dependency-cruiser publishes this subpath the suite
    // says the relative path can go — and so the day it MOVES the file, this names it
    // instead of the whole suite failing to load with a stack trace.
    assert.throws(() => require.resolve(VALIDATOR),
        (e: NodeJS.ErrnoException) => e.code === 'ERR_PACKAGE_PATH_NOT_EXPORTED',
        'the exports map now publishes the validator: use the bare specifier');
    assert.equal(typeof validate, 'function');
});

test('every pattern in the config is one string, not a list', () => {
    // The narrowing above, as a fact about the file. An array is schema-valid and the tool
    // enforces it, but every law here reads these with new RegExp, where ['a','b'] becomes
    // /a,b/, and packageRules selects on to.path.includes('node_modules'), which an array
    // answers false — so the rule leaves the laws without failing anything.
    for (const rule of config.forbidden) {
        for (const [where, value] of [
            ['to.path', rule.to?.path], ['to.pathNot', rule.to?.pathNot],
            ['from.path', rule.from?.path], ['from.pathNot', rule.from?.pathNot],
        ] as Array<[string, unknown]>) {
            assert.ok(value === undefined || typeof value === 'string',
                `${rule.name}: ${where} must be one pattern, not ${JSON.stringify(value)}`);
        }
    }
});

test('the boundary config validates against dependency-cruiser own schema', () => {
    assert.equal(validate(config), true, `config rejected: ${JSON.stringify(validate.errors)}`);
});

test('every rule is named, so a violation says which boundary broke', () => {
    for (const rule of config.forbidden) {
        assert.ok(rule.name, `unnamed rule: ${JSON.stringify(rule)}`);
    }
});

test('the rules the day-one deployable count rests on are present and are errors', () => {
    // What makes the two deployables, the core and the masker, falsifiable rather than aspirational: a table reached from two services, a
    // service importing another's internals, the masker acquiring a table, importing what does not resolve, or reaching, through any
    // module between, a database client, the database package, the core, a package or a load by name; the core reaching the masker
    // the same way, where its keys are; a module loading by name or starting a process. Any one a warning, the count is a preference.
    // @lesson -- red with masker-reaches-no-database out of the config: the list holds it beside the first three, or it can go, the suite green.
    const required = ['schema-owner-core', 'no-cross-service-internals', 'masker-owns-no-schema',
        'masker-reaches-no-database', 'masker-reaches-no-database-package', 'masker-reaches-no-core',
        'masker-reaches-no-package', 'masker-imports-nothing-unresolved', 'masker-loads-no-module-by-name', 'judgment-builtins-in-the-judgment-alone',
        'core-reaches-no-masker', 'core-reaches-only-what-it-lists', 'masker-reaches-only-what-it-lists'];
    for (const name of required) {
        const rule = config.forbidden.find((r) => r.name === name);
        assert.ok(rule, `missing rule: ${name}`);
        assert.equal(rule.severity, 'error', `${name} must be an error, not a ${rule.severity}`);
    }
});

// @lesson -- `to.path` is matched against a dependency's RESOLVED path: `node_modules/<name>/…` for an installed package, the bare
// specifier for one not installed. And `dependencyTypes: ['npm']` means "declared in package.json", which drops a package installed
// undeclared and one not installed at all. So `{ dependencyTypes: ['npm'], path: '^a-package' }` matches nothing, ever, while reading
// like a rule that works, and an import of the package it forbids cruises clean under it. The package and dependency-type tests
// below are that lesson.

const packageRules = config.forbidden.filter((r) => r.to?.path?.includes('node_modules'));

/**
 * The one rule that names every package. Its bare specifier is any name not installed, which no path can tell from a
 * module of Node's own (`crypto` and `mysql2` alike): the rule beside it refuses, from the same source, what does not
 * resolve.
 */
const EVERY_PACKAGE = { rule: 'masker-reaches-no-package', bare: 'masker-imports-nothing-unresolved' } as const;

test('every package prohibition matches the bare specifier as well as node_modules', () => {
    assert.ok(packageRules.length >= 6, `expected the package prohibitions, found ${packageRules.length}`);
    for (const rule of packageRules) {
        assert.match(rule.to!.path!, /\(\^\|\/\)node_modules\//,
            `${rule.name}: must match a nested install too`);
        if (rule.name === EVERY_PACKAGE.rule) {
            const bare = config.forbidden.find((r) => r.name === EVERY_PACKAGE.bare);
            assert.ok(bare, `${rule.name} needs ${EVERY_PACKAGE.bare} beside it`);
            assert.deepEqual([bare.to, bare.from, bare.severity], [{ couldNotResolve: true }, rule.from, 'error'], `${EVERY_PACKAGE.bare} holds the bare specifier of ${rule.name}`);
            continue;
        }
        assert.match(rule.to!.path!, /\(\/\|\$\)/,
            `${rule.name}: must also match the bare specifier, or it holds only while the package is installed`);
    }
});

/**
 * The rules that mix a dependency-TYPE filter with a PATH clause on the `to` end. That combination is the vacuous prohibitions'
 * shape (the lesson above), and the one shape `pathRules` below cannot read, so the two laws are one fact said twice.
 */
function typeFilteredWithAPath(rules: Rule[]): string[] {
    return rules
        .filter((r) => r.to?.dependencyTypes?.length)
        .filter((r) => r.to?.path !== undefined || r.to?.pathNot !== undefined)
        .map((r) => r.name ?? JSON.stringify(r));
}

test('no rule mixes a dependencyTypes filter with a path clause', () => {
    // dependencyTypes: ['npm'] means "declared in package.json": it drops a package installed undeclared and one not installed at
    // all, so a prohibition that leans on it holds only while the forbidden thing is present, whichever way its path clause runs.
    // @lesson -- a loop with `continue` over the rules whose dependencyTypes include 'npm' runs zero times where the one rule with
    // dependencyTypes carries ['npm-dev'], and passes having asserted nothing, a vacuous law over vacuous prohibitions.
    assert.deepEqual(typeFilteredWithAPath(config.forbidden), []);
});

test('that law is unexercised today, and this is the inventory that says when it stops being', () => {
    // The precondition of its own vacuity, asserted as tools/indexer/config.test.ts asserts its own. A second rule acquiring
    // dependencyTypes is a decision somebody should look at, because the laws further down stop seeing it.
    assert.deepEqual(
        config.forbidden.filter((r) => r.to?.dependencyTypes)
            .map((r) => [r.name, r.to.dependencyTypes]),
        [['not-to-dev-dep', ['npm-dev']]]);
});

test('the law is falsifiable: it names a dependencyTypes rule whose path clause is a path or a pathNot, never one with no path clause', () => {
    // The predicate fires on the shape a vacuous loop never reaches, and on a dependencyTypes rule whose path clause is a pathNot.
    // @lesson -- that second shape slips past such a loop and the evaluator guard below: this suite stays green while
    // ./tools/check-boundaries reports violations under the rule's name, the imports the server identity barrier exists to permit
    // among them -- the identity barriers' defect (the lesson below), with a green suite.
    assert.deepEqual(typeFilteredWithAPath(
        [{ name: 'probe', from: {}, to: { dependencyTypes: ['npm'], path: '^jose' } }]), ['probe']);
    assert.deepEqual(typeFilteredWithAPath(
        [{ name: 'probe', from: {}, to: { dependencyTypes: ['npm'], pathNot: '^packages/' } }]), ['probe']);
    // A dependency-type prohibition with no path clause is legitimate — not-to-dev-dep is
    // one — so the predicate must not simply flag every dependencyTypes rule.
    assert.deepEqual(typeFilteredWithAPath(
        [{ name: 'probe', from: {}, to: { dependencyTypes: ['npm-dev'] } }]), []);
});

test('a package family\'s prohibition matches every form its import takes -- the package, its kin and its scope\'s, under any node_modules or bare -- and no module of ours, whatever its name, nor a package whose name only begins alike', () => {
    const rule = config.forbidden.find((r) => r.name === 'oidc-only-behind-the-server-barrier');
    assert.ok(rule, 'missing rule: oidc-only-behind-the-server-barrier');
    const re = new RegExp(rule.to!.path!);
    for (const hit of [
        'node_modules/openid-client/index.js',
        'node_modules/keycloak-connect/index.js',
        'node_modules/@zitadel/node/dist/index.js',
        'services/core/node_modules/keycloak-connect/index.js',
        'keycloak-connect/middleware',
        'jose',
    ]) {
        assert.match(hit, re, `should be forbidden: ${hit}`);
    }
    for (const miss of [
        'services/core/src/schema/index.ts',
        'node_modules/joseish/index.js',
        'packages/db/src/jose-notes.ts',
    ]) {
        assert.doesNotMatch(miss, re, `should not be forbidden: ${miss}`);
    }
});

test('the bcrypt prohibition matches every form a bcrypt import takes, and no module of ours', () => {
    const rule = config.forbidden.find((r) => r.name === 'no-bcrypt');
    assert.ok(rule, 'missing rule: no-bcrypt');
    assert.deepEqual(rule.from, {}, 'refused everywhere');
    const re = new RegExp(rule.to!.path!);
    for (const hit of [
        'node_modules/bcrypt/bcrypt.js',
        'node_modules/bcryptjs/index.js',
        'node_modules/@node-rs/bcrypt/index.js',
        'services/core/node_modules/bcryptjs/dist/bcrypt.js',
        'node_modules/bcrypt-ts/dist/node.mjs',
        'bcrypt',
        'bcryptjs',
        '@node-rs/bcrypt',
        'bcryptjs/dist/bcrypt',
    ]) {
        assert.match(hit, re, `should be forbidden: ${hit}`);
    }
    for (const miss of [
        'services/core/src/bearer/bearerSecret.ts',
        'services/core/src/keys/apiKeys.ts',
        'node_modules/postgres/src/index.js',
        'packages/db/src/bcrypt-notes.ts',
    ]) {
        assert.doesNotMatch(miss, re, `should not be forbidden: ${miss}`);
    }
});

// @lesson -- red without the rule: a contract that takes zod by its bare name takes the v4 form, and each bound it writes counts code points
// where the database's counts UTF-16 units, its suite green on every text the two count alike.
test('@lesson zod\'s v4 form, which its bare name is, is imported by the surface\'s units.ts alone, a type of it too, and v3 anywhere by its own name: the rule run over a sandbox', async () => {
    const rule = config.forbidden.find((r) => r.name === 'zod-v4-only-behind-the-surface');
    assert.ok(rule, 'missing rule: zod-v4-only-behind-the-surface');
    assert.equal(rule.severity, 'error');
    const contract = 'services/core/src/ingest/contract.ts';
    for (const form of ['zod', 'zod/v4', 'node_modules/zod/index.js', 'node_modules/zod/v4/index.js', 'node_modules/zod/mini/index.js', 'services/core/node_modules/zod/index.js']) {
        assert.ok(forbids(rule, contract, form), `${form} is refused`);
        assert.ok(!forbids(rule, 'packages/surface/src/units.ts', form), `${form} is the surface's units.ts's to take`);
    }
    for (const other of ['zod/v3', 'node_modules/zod/v3/index.js', 'node_modules/zodiac/index.js', 'packages/surface/src/zod.ts']) assert.ok(!forbids(rule, contract, other), other);
    const modules: Record<string, string> = {
        'node_modules/zod/package.json': '{"name":"zod","version":"4.0.0","type":"module","exports":{".":"./index.js","./v3":"./v3/index.js","./v4":"./v4/index.js"}}\n',
        'node_modules/zod/index.js': "export * from './v4/index.js';\n",
        'node_modules/zod/v3/index.js': 'export const z = 3;\n',
        'node_modules/zod/v4/index.js': 'export const z = 4;\n',
        'packages/surface/src/units.ts': "export * from 'zod/v4';\n",
        'packages/surface/src/zod.ts': "import * as z from './units.ts';\nexport { z };\n",
        [contract]: "import { z } from 'zod/v3';\nexport const Contract = z;\n",
        // The refused: the bare name, the v4 form by its own, in the surface too, and a type of it alone.
        'services/core/src/ingest/bare.ts': "import { z } from 'zod';\nexport const Bare = z;\n",
        'services/core/src/ingest/types.ts': "import type { z } from 'zod/v4';\nexport type Typed = typeof z;\n",
        'packages/surface/src/other.ts': "import { z } from 'zod/v4';\nexport const Other = z;\n",
    };
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'boundaries-zod-')));
    try {
        for (const [file, text] of Object.entries(modules)) {
            mkdirSync(join(dir, dirname(file)), { recursive: true });
            writeFileSync(join(dir, file), text);
        }
        const { doNotFollow, tsPreCompilationDeps, enhancedResolveOptions } = config.options;
        const { output } = await cruise(['services', 'packages'], {
            baseDir: dir, validate: true, ruleSet: { forbidden: [rule] }, doNotFollow, tsPreCompilationDeps, enhancedResolveOptions,
        });
        assert.ok(typeof output !== 'string', 'a cruise result, not a report');
        assert.deepEqual(output.summary.violations.map((v) => `${v.from} -> ${v.to}`).sort(), [
            'packages/surface/src/other.ts -> node_modules/zod/v4/index.js',
            'services/core/src/ingest/bare.ts -> node_modules/zod/index.js',
            'services/core/src/ingest/types.ts -> node_modules/zod/v4/index.js',
        ]);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

// @lesson -- a rule nobody has watched go red is a hope with a configuration file: an identity barrier passes every run while nothing
// imports an identity library. The server rule's importers are live; client-oidc-barrier-is-exercised holds that every
// app keeps its barrier, its one module allowed oidc-client-ts.
// @lesson -- with a library in both rules and the exemption in one, the import the server barrier exists to permit is refused under
// the client rule's name. Each library sits in the one rule whose barrier can exempt it; the laws below, over IDENTITY_PATHS, hold it.

const identityServerBarrier = config.forbidden.find((r) => r.name === 'oidc-only-behind-the-server-barrier');
const identityClientBarrier = config.forbidden.find((r) => r.name === 'oidc-only-behind-the-client-barrier');

test('the server identity barrier matches every form an identity-library import takes', () => {
    assert.ok(identityServerBarrier, 'missing rule: oidc-only-behind-the-server-barrier');
    assert.equal(identityServerBarrier.severity, 'error');
    const re = new RegExp(identityServerBarrier.to!.path!);
    for (const hit of [
        'node_modules/jose/dist/webapi/index.js',
        'node_modules/openid-client/build/index.js',
        'node_modules/@zitadel/node/dist/index.js',
        'node_modules/keycloak-connect/index.js',
        'node_modules/@keycloak/keycloak-admin-client/lib/index.js',
        'packages/auth-server/node_modules/jose/index.js',
        'jose',
        'openid-client',
    ]) {
        assert.match(hit, re, `should be forbidden outside the barrier: ${hit}`);
    }
    for (const miss of [
        'packages/auth-server/src/oidcVerifier.ts',
        'node_modules/josey/index.js',
        'services/core/src/schema/schemas.ts',
    ]) {
        assert.doesNotMatch(miss, re, `should not be matched as a library: ${miss}`);
    }
});

test('the server identity barrier exempts exactly the two files behind it', () => {
    // The exemption is the whole rule: widen it by one file and the barrier has two
    // doors. Anchored at both ends, so a suite file beside the verifier is not exempt —
    // which is what keeps the forgeries minted with the platform instead of the library.
    const exempt = new RegExp(identityServerBarrier!.from!.pathNot!);
    for (const inside of ['packages/auth-server/src/oidcVerifier.ts', 'packages/auth-server/src/jwks.ts']) {
        assert.match(inside, exempt, `should be allowed to import the library: ${inside}`);
    }
    for (const outside of [
        'packages/auth-server/src/index.ts',
        'packages/auth-server/src/configuration.ts',
        'packages/auth-server/src/oidcVerifier.test.ts',
        'packages/auth-server/src/jwks.test.ts',
        'packages/auth-server/src/testing/hostileTokens.ts',
        'services/core/src/api/context.ts',
        'apps/web/src/auth/authClient.ts',
    ]) {
        assert.doesNotMatch(outside, exempt, `should NOT be allowed to import the library: ${outside}`);
    }
});

/**
 * The paths these two rules must tell apart. Each identity exemption is read as a set over this corpus, for a surgical widening
 * passes an example list and fails a set: a list of examples passes the client exemption widened to the whole auth-server
 * package, or stripped of its trailing anchor.
 */
const IDENTITY_PATHS = [
    'apps/web/src/auth/authClient.ts',
    'apps/console/src/auth/authClient.ts',
    'apps/web/src/auth/authClient.test.ts',
    'apps/web/src/auth/authClient.tsx',
    'apps/web/src/auth/useRealAuth.ts',
    'apps/web/src/auth/sub/authClient.ts',
    'apps/web/src/pages/Login.tsx',
    'apps/web/src/bootstrap.ts',
    'packages/auth-server/src/oidcVerifier.ts',
    'packages/auth-server/src/jwks.ts',
    'packages/auth-server/src/oidcVerifier.test.ts',
    'packages/auth-server/src/jwks.test.ts',
    'packages/auth-server/src/index.ts',
    'packages/auth-server/src/configuration.ts',
    'packages/auth-server/src/testing/hostileTokens.ts',
    'packages/auth-server/src/sub/oidcVerifier.ts',
    'packages/auth-server-extras/src/sneak.ts',
    'services/core/src/repositories/userLookup.ts',
    'services/masker/src/mask.ts',
    'tools/indexer/generate.ts',
];

/** The libraries an NPM() prohibition was built from, read back off the rule. */
function librariesOf(rule: Rule): string[] {
    const built = /\|\^\((.+)\)\(\/\|\$\)\)$/.exec(rule.to!.path!);
    assert.ok(built, `${rule.name}: to.path is not an NPM() prohibition`);
    return built[1].split('|');
}

/** A concrete specifier standing in for a library pattern: `@zitadel/.+` is `@zitadel/node`. */
const specimen = (library: string) => library.replace(/\.\+$/, 'node');

/** The paths a rule exempts, as a set over the corpus above. */
const doorsOf = (rule: Rule) => IDENTITY_PATHS.filter((p) => new RegExp(rule.from!.pathNot!).test(p));

/**
 * The rules the evaluator below can read: a prohibition expressed entirely in paths,
 * which is what every identity rule is. The three that are not — a cycle, an orphan, a
 * dependency type — are skipped, and the skip is asserted rather than assumed.
 */
const pathRules = config.forbidden.filter((r) => !r.to?.circular && !r.to?.dependencyTypes && !r.from?.orphan);

/** Does `rule` forbid `from` importing `to`? */
function forbids(rule: Rule, from: string, to: string): boolean {
    const matches = (pattern: string | undefined, subject: string) =>
        pattern === undefined || new RegExp(pattern).test(subject);
    const misses = (pattern: string | undefined, subject: string) =>
        pattern === undefined || !new RegExp(pattern).test(subject);
    return matches(rule.to?.path, to) && misses(rule.to?.pathNot, to)
        && matches(rule.from?.path, from) && misses(rule.from?.pathNot, from);
}

test('the path evaluator skips no rule that prohibits by path', () => {
    // Both `to` clauses and no `from`: a `from` narrows the SOURCE and forbids nothing, and forbids() reads an absent `to` path as
    // matching everything, so no-circular or no-orphan-schema, taken as path rules, would refuse every import and turn the permission
    // laws below red for nothing. A skipped rule carries no `to` path at all: the dependencyTypes law above, from the other side.
    // @lesson -- read by `to.path` alone, a rule with `dependencyTypes` and a `to.pathNot` passes this guard and leaves the identity
    // laws blind to it while ./tools/check-boundaries reports violations under its name, the server barrier's own imports among them.
    for (const skipped of config.forbidden.filter((r) => !pathRules.includes(r))) {
        assert.deepEqual([skipped.to?.path, skipped.to?.pathNot], [undefined, undefined],
            `${skipped.name}: prohibits by path and would escape the two laws below`);
    }
});

test('the client identity barrier exempts one path per app and no other', () => {
    assert.ok(identityClientBarrier, 'missing rule: oidc-only-behind-the-client-barrier');
    assert.equal(identityClientBarrier.severity, 'error');
    assert.deepEqual(doorsOf(identityClientBarrier).sort(),
        ['apps/console/src/auth/authClient.ts', 'apps/web/src/auth/authClient.ts']);
});

test('the identity barrier has one door', () => {
    // auth-server-single-entry. The factory behind index.ts takes a clock and a key-set
    // transport; a deep import is how a caller reaches them, and a caller that supplies
    // either one can make every token valid forever.
    const rule = config.forbidden.find((r) => r.name === 'auth-server-single-entry');
    assert.ok(rule, 'missing rule: auth-server-single-entry');
    assert.equal(rule.severity, 'error');
    const reachable = new RegExp(rule.to!.path!);
    const published = new RegExp(rule.to!.pathNot!);
    for (const internal of [
        'packages/auth-server/src/oidcVerifier.ts',
        'packages/auth-server/src/jwks.ts',
        'packages/auth-server/src/configuration.ts',
        'packages/auth-server/src/testing/hostileTokens.ts',
    ]) {
        assert.match(internal, reachable, `${internal} is inside the package`);
        assert.doesNotMatch(internal, published, `${internal} must not be importable from outside`);
    }
    assert.match('packages/auth-server/src/index.ts', published, 'index.ts is the one door');
    assert.doesNotMatch('packages/auth-server/src/index.ts.ts', published, 'anchored at the end');

    // @lesson -- read by its `to` clause alone, the rule can lose its WALL while the door stays described: a `from.pathNot`
    // widened to something every module matches makes the rule vacuous, and nothing notices. A rule is a pair, and a test that
    // reads half of it checks half of it.
    const exempt = new RegExp(rule.from!.pathNot!);
    for (const inside of [
        'packages/auth-server/src/index.ts',
        'packages/auth-server/src/jwks.ts',
        'packages/auth-server/src/jwks.test.ts',
        'packages/auth-server/src/testing/hostileTokens.ts',
    ]) {
        assert.match(inside, exempt, `${inside} is inside the package and may reach its own modules`);
    }
    for (const outside of [
        'services/core/src/repositories/userLookup.ts',
        'services/masker/src/mask.ts',
        'packages/kernel-authorization/src/index.ts',
        'packages/db/src/client.ts',
        'apps/web/src/auth/authClient.ts',
        'tools/indexer/generate.ts',
        // The near miss that a loose pattern would wave through.
        'packages/auth-server-extras/src/sneak.ts',
    ]) {
        assert.doesNotMatch(outside, exempt, `${outside} must go through the published surface`);
    }
});

test('the session\'s mint is the exchange\'s, and the request path is handed the read interface alone', () => {
    // session-mint-only-in-the-exchange. The mint mints for a refreshed token as for a new authentication's, since the server
    // cannot tell them apart; a request path that could import it could mint at every request. Both halves of the rule are read,
    // as the identity barrier's are above: the module it walls in, and every module it lets through.
    const rule = config.forbidden.find((r) => r.name === 'session-mint-only-in-the-exchange');
    assert.ok(rule, 'missing rule: session-mint-only-in-the-exchange');
    assert.equal(rule.severity, 'error');
    // @lesson -- a clause of the `to` this law does not read -- dependencyTypesNot, preCompilationOnly, dynamic -- makes the rule
    // refuse nothing with the law green: the rule holds exactly the two clauses read below.
    assert.deepEqual([Object.keys(rule.to).sort(), Object.keys(rule.from).sort()], [['path'], ['pathNot']]);
    const mint = 'services/core/src/session/mint.ts';
    const walled = new RegExp(rule.to!.path!);
    assert.match(mint, walled);
    for (const open of [
        // The read interface and the port: what a request path is handed.
        'services/core/src/session/sessions.ts',
        'services/core/src/session/ports.ts',
        // Near misses a loose pattern would wall in, and a suite of the mint.
        'services/core/src/session/mint.ts.bak',
        'services/core/src/session/mintable.ts',
        'services/core/src/session/mint.test.ts',
    ]) {
        assert.doesNotMatch(open, walled, `${open} is not the mint`);
    }
    const exempt = new RegExp(rule.from!.pathNot!);
    // The one door, the authentication exchange, and the suites.
    for (const door of [
        'services/core/src/http/authenticationExchange.ts',
        'services/core/src/session/sessions.test.ts',
        'services/core/src/http/jobRoute.test.ts',
    ]) {
        assert.match(door, exempt, `${door} may import the mint`);
        assert.ok(!forbids(rule, door, mint), `${door} may import the mint`);
    }
    for (const outside of [
        // What a request reaches: the read interface, the binding's other routes, the first statements, the stores' reads.
        'services/core/src/session/sessions.ts',
        'services/core/src/session/testing/identityProvider.ts',
        'services/core/src/http/jobRoute.ts',
        'services/core/src/http/authenticationExchangeHelpers.ts',
        'services/core/src/http/authenticationExchange.ts.old',
        'services/core/src/repositories/spaceReadFacts.ts',
        'services/core/src/repositories/storeReads.ts',
        'packages/kernel-authorization/src/index.ts',
        'apps/web/src/auth/authClient.ts',
    ]) {
        assert.doesNotMatch(outside, exempt, `${outside} must not reach the mint`);
        assert.ok(forbids(rule, outside, mint), `${outside} importing the mint is refused`);
    }
    // A module under tools/ is not listed: gate 2 cruises services, packages and apps, and sees one under tools/ only
    // through an import from them (the comment of oidc-only-behind-the-client-barrier says so).
});

test('the read interface imports no identity port, and no module but a suite imports a suite', () => {
    // session-reader-without-the-identity-port keeps the identity port out of the read interface, which verifies no provider token;
    // no-import-of-a-suite closes the way around the mint's rule through a suite, which that rule lets import the mint. Both halves
    // of each, and nothing else in either.
    const reader = config.forbidden.find((r) => r.name === 'session-reader-without-the-identity-port');
    const suites = config.forbidden.find((r) => r.name === 'no-import-of-a-suite');
    assert.ok(reader, 'missing rule: session-reader-without-the-identity-port');
    assert.ok(suites, 'missing rule: no-import-of-a-suite');
    for (const rule of [reader, suites]) assert.equal(rule.severity, 'error', rule.name);
    assert.deepEqual([Object.keys(reader.to).sort(), Object.keys(reader.from).sort()], [['path'], ['path']]);
    assert.deepEqual([Object.keys(suites.to).sort(), Object.keys(suites.from).sort()], [['path'], ['pathNot']]);
    const port = 'packages/auth-server/src/index.ts';
    assert.ok(forbids(reader, 'services/core/src/session/sessions.ts', port), 'the read interface importing the port');
    assert.ok(forbids(reader, 'services/core/src/session/sessions.ts', 'packages/auth-server/src/oidcVerifier.ts'));
    for (const allowed of ['services/core/src/session/mint.ts', 'services/core/src/session/sessions.test.ts',
        'services/core/src/session/testing/identityProvider.ts', 'services/core/src/session/sessions.ts.bak']) {
        assert.ok(!forbids(reader, allowed, port), `${allowed} may import the port`);
    }
    assert.ok(!forbids(reader, 'services/core/src/session/sessions.ts', 'packages/auth-server-extras/src/index.ts'), 'a near miss');
    for (const [from, to, refused] of [
        ['services/core/src/http/jobRoute.ts', 'services/core/src/session/sessions.test.ts', true],
        ['services/core/src/session/sessions.ts', 'services/core/src/repositories/spaceReadFacts.test.ts', true],
        ['services/core/src/session/sessions.test.ts', 'services/core/src/repositories/authenticationSessions.test.ts', false],
        ['services/core/src/session/sessions.test.ts', 'services/core/src/session/testing/identityProvider.ts', false],
        ['services/core/src/http/jobRoute.ts', 'services/core/src/session/sessions.ts', false],
        ['services/core/src/http/jobRoute.ts', 'services/core/src/session/sessions.test.ts.orig', false],
    ] as const) {
        assert.equal(forbids(suites, from, to), refused, `${from} -> ${to}`);
    }
});

test('a testing module is the suites\' alone: no module but a suite or another testing module imports one, the harness among them', () => {
    const rule = config.forbidden.find((r) => r.name === 'testing-only-in-suites');
    assert.ok(rule, 'missing rule: testing-only-in-suites');
    assert.equal(rule.severity, 'error');
    assert.deepEqual([Object.keys(rule.to).sort(), Object.keys(rule.from).sort()], [['path'], ['pathNot']]);
    for (const [from, to, refused] of [
        // A composition of the service taking the harness, and so a test's key and a test's origins: refused.
        ['services/core/src/http/application.ts', 'services/core/src/http/testing/harness.ts', true],
        ['services/core/src/main.ts', 'services/core/src/repositories/testing/apiKeyWorld.ts', true],
        ['tools/db/service-role.ts', 'services/core/src/repositories/testing/scratchDatabase.ts', true],
        // The suites, and the testing modules among themselves.
        ['services/core/src/http/jobRoute.test.ts', 'services/core/src/http/testing/harness.ts', false],
        ['services/core/src/http/testing/harness.ts', 'services/core/src/repositories/testing/scratchDatabase.ts', false],
        // Near misses: a module named after testing, outside a testing/ directory.
        ['services/core/src/http/application.ts', 'services/core/src/http/testingHelpers.ts', false],
        ['services/core/src/http/application.ts', 'services/core/src/http/requestProof.ts', false],
    ] as const) {
        assert.equal(forbids(rule, from, to), refused, `${from} -> ${to}`);
    }
});

test('a request route reaches no account operation: the subject\'s sessions and the account\'s own routes are walled off the binding\'s request path', () => {
    // account-operations-off-the-request-path: a logout everywhere, a barrier and a readmission are the account's, never a
    // request's. Both halves, and nothing else.
    const rule = config.forbidden.find((r) => r.name === 'account-operations-off-the-request-path');
    assert.ok(rule, 'missing rule: account-operations-off-the-request-path');
    assert.equal(rule.severity, 'error');
    assert.deepEqual([Object.keys(rule.to).sort(), Object.keys(rule.from).sort()], [['path', 'reachable'], ['path', 'pathNot']]);
    // Through any module between: a module that only hands the operations on is a way around a rule on a direct import.
    assert.equal((rule.to as { reachable?: unknown }).reachable, true);
    const walled = ['services/core/src/session/subjectSessions.ts', 'services/core/src/http/account/sessionsRoute.ts', 'services/core/src/http/account/index.ts'];
    const open = ['services/core/src/session/sessions.ts', 'services/core/src/session/mint.ts', 'services/core/src/session/subjectSessions.test.ts',
        'services/core/src/session/subjectSessions.ts.bak', 'services/core/src/http/accounting.ts', 'services/core/src/http/jobRoute.ts'];
    for (const from of ['services/core/src/http/jobRoute.ts', 'services/core/src/http/logoutRoute.ts', 'services/core/src/http/authenticationExchange.ts',
        'services/core/src/http/application.ts', 'services/core/src/http/testing/harness.ts', 'services/core/src/http/accounting.ts']) {
        for (const to of walled) assert.ok(forbids(rule, from, to), `${from} -> ${to} is refused`);
        for (const to of open) assert.ok(!forbids(rule, from, to), `${from} -> ${to} is not this rule's`);
    }
    // The account's own routes, and the suites, may.
    for (const from of ['services/core/src/http/account/sessionsRoute.ts', 'services/core/src/http/jobRoute.test.ts', 'services/core/src/http/account/x.test.ts']) {
        assert.ok(!forbids(rule, from, walled[0]), `${from} may import the subject's sessions`);
    }
    // A module outside the binding is not this rule's to refuse.
    assert.ok(!forbids(rule, 'services/core/src/ingest/document/stageOne.ts', walled[0]));
});

// @lesson -- an agent's tool that ran the answer or another agent would call the chat model past the steps that bound it: the agent's tools
// and the computation's reach neither the direct answer, nor the agent, nor what runs them -- red with the rule's `reachable` taken away, a
// tool reaching the agent through a module between cruises clean.
test('@lesson an agent\'s tools reach no answer: the tools and the computation\'s tool are refused the direct answer, the agent and what runs them, through any module between; the rule run over a sandbox', async () => {
    const rule = config.forbidden.find((r) => r.name === 'answer-tools-reach-no-answer');
    assert.ok(rule, 'missing rule: answer-tools-reach-no-answer');
    assert.equal(rule.severity, 'error');
    assert.deepEqual([Object.keys(rule.to).sort(), Object.keys(rule.from).sort()], [['path', 'reachable'], ['path']]);
    assert.equal((rule.to as { reachable?: unknown }).reachable, true, 'through any module between');
    const walled = ['services/core/src/answer/direct.ts', 'services/core/src/answer/agent.ts', 'services/core/src/answer/serve.ts'];
    const open = ['services/core/src/answer/prompts.ts', 'services/core/src/answer/contract.ts', 'services/core/src/search/tools.ts', 'services/core/src/answer/agent.test.ts',
        'services/core/src/answer/directions.ts'];
    for (const from of ['services/core/src/answer/tools.ts', 'services/core/src/answer/private.ts']) {
        for (const to of walled) assert.ok(forbids(rule, from, to), `${from} -> ${to} is refused`);
        for (const to of open) assert.ok(!forbids(rule, from, to), `${from} -> ${to} is not this rule's`);
    }
    // What runs the tools, and the suites, may reach both: not this rule's sources.
    for (const from of ['services/core/src/answer/agent.ts', 'services/core/src/answer/serve.ts', 'services/core/src/answer/tools.test.ts', 'services/core/src/search/tools.ts']) {
        assert.ok(!forbids(rule, from, walled[1]!), `${from} is not a tool of the answer`);
    }
    const modules: Record<string, string> = {
        'services/core/src/answer/agent.ts': "import { tool } from './tools.ts';\nexport const agent = (): string => tool();\n",
        'services/core/src/answer/direct.ts': "export const direct = (): string => 'answer';\n",
        'services/core/src/answer/serve.ts': "import { agent } from './agent.ts';\nimport { direct } from './direct.ts';\nexport const serve = (): string => agent() + direct();\n",
        // The refused: a tool that reaches the agent through a module between, and a computation that imports the direct answer.
        'services/core/src/answer/between.ts': "import { agent } from './agent.ts';\nexport const between = (): string => agent();\n",
        'services/core/src/answer/tools.ts': "import { between } from './between.ts';\nexport const tool = (): string => typeof between;\n",
        'services/core/src/answer/private.ts': "import { direct } from './direct.ts';\nexport const computed = (): string => direct();\n",
    };
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'boundaries-answer-')));
    try {
        for (const [file, text] of Object.entries(modules)) {
            mkdirSync(join(dir, dirname(file)), { recursive: true });
            writeFileSync(join(dir, file), text);
        }
        const { doNotFollow, tsPreCompilationDeps, enhancedResolveOptions } = config.options;
        const { output } = await cruise(['services'], {
            baseDir: dir, validate: true, ruleSet: { forbidden: [rule] }, doNotFollow, tsPreCompilationDeps, enhancedResolveOptions,
        });
        assert.ok(typeof output !== 'string', 'a cruise result, not a report');
        assert.deepEqual(output.modules.map((m) => m.source).sort(), Object.keys(modules).sort(), 'the sandbox, and it alone, cruised');
        const refused = output.summary.violations.filter((v) => v.rule.name === rule.name).map((v) => `${v.from} -> ${v.to}`).sort();
        assert.deepEqual(refused, ['services/core/src/answer/private.ts -> services/core/src/answer/direct.ts',
            'services/core/src/answer/tools.ts -> services/core/src/answer/agent.ts'], 'each tool, and no module that runs them');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

/** The modules of the masker the client's rule admits: the completion's chat model, and the release's destination. */
const MASKER_MODEL_CLIENT = 'services/masker/src/model/chat.ts';
const MASKER_RELEASE = 'services/masker/src/model/release.ts';
const MASKER_MODEL_CLIENTS: readonly string[] = [MASKER_MODEL_CLIENT, MASKER_RELEASE];

/** The masker's modules that reach the model's client in `graph` past its two modules: each, by the path it first reaches the client by. */
function pastItsModules(graph: ICruiseResult): string[] {
    return graph.modules.map((m) => m.source).filter((source) => source.startsWith(MASKER) && !MASKER_MODEL_CLIENTS.includes(source)).flatMap((start) => {
        const reached = reach(graph, [start], (source) => !MASKER_MODEL_CLIENTS.includes(source));
        const client = [...reached].find(([module]) => module.startsWith('packages/model-client/'));
        return client === undefined ? [] : [client[1].join(' -> ')];
    }).sort();
}

/** The one module of the masker that imports its chat model, with its suite: the composition, which builds it. */
const MASKER_CHAT_COMPOSER = 'services/masker/src/server/compose.ts';

/** The one module of the masker that imports the composition, beside the server's suites: the process's entry. */
const MASKER_ENTRY = 'services/masker/src/server/main.ts';

/** The masker's modules that reach its chat model in `graph` past its composition: each, by the path it first reaches it by. */
function pastTheComposition(graph: ICruiseResult): string[] {
    const admitted = [MASKER_CHAT_COMPOSER, MASKER_CHAT_COMPOSER.replace(/\.ts$/, '.test.ts'), ...MASKER_MODEL_CLIENTS];
    return graph.modules.map((m) => m.source).filter((source) => source.startsWith(MASKER) && !admitted.includes(source)).flatMap((start) => {
        const reached = reach(graph, [start], (source) => source !== MASKER_CHAT_COMPOSER);
        const path = MASKER_MODEL_CLIENTS.map((client) => reached.get(client)).find((p) => p !== undefined);
        return path === undefined ? [] : [path.join(' -> ')];
    }).sort();
}

/** The masker's modules that reach its composition in `graph`, but its entry and the server's suites: each, by the path it first reaches it by. */
function pastTheEntry(graph: ICruiseResult): string[] {
    const admitted = (source: string) => source === MASKER_ENTRY || source === MASKER_CHAT_COMPOSER || /^services\/masker\/src\/server\/[^/]+\.test\.ts$/.test(source);
    return graph.modules.map((m) => m.source).filter((source) => source.startsWith(MASKER) && !admitted(source)).flatMap((start) => {
        const path = reach(graph, [start]).get(MASKER_CHAT_COMPOSER);
        return path === undefined ? [] : [path.join(' -> ')];
    }).sort();
}

// @lesson -- every model the system calls reads masked text but the release's destination, the marked names alone: a module of the masker
// that reaches a provider's client other than its completion's chat model and its release, directly, through a package or through a tool
// its suite imports, sends the model whatever it holds; and one that reaches either past the composition, or that past its entry, can.
test('@lesson the masker reaches the model\'s client through its completion\'s chat model and its release\'s destination alone, those two through its composition alone and the composition through its entry alone: any third masker module, its suites included, refused each; no package but the client imports it; the masker\'s whole closure, past each, reaches it nowhere', async () => {
    const rule = config.forbidden.find((r) => r.name === 'masker-reaches-no-model-client');
    const packages = config.forbidden.find((r) => r.name === 'no-package-reaches-the-model-client');
    const composer = config.forbidden.find((r) => r.name === 'masker-composes-its-chat-model');
    const entry = config.forbidden.find((r) => r.name === 'masker-composition-is-its-entry');
    assert.ok(rule && packages && composer && entry, 'missing rule: one of the model client\'s, the chat model\'s or the composition\'s');
    assert.deepEqual([rule.severity, packages.severity, composer.severity, entry.severity], ['error', 'error', 'error', 'error']);
    assert.deepEqual([Object.keys(composer.to).sort(), Object.keys(composer.from).sort()], [['path'], ['path', 'pathNot']]);
    assert.deepEqual([Object.keys(entry.to).sort(), Object.keys(entry.from).sort()], [['path'], ['path', 'pathNot']]);
    for (const from of ['services/masker/src/calls/replyRender.ts', 'services/masker/src/server/server.ts', 'services/masker/src/log/events.ts', 'services/masker/src/calls/x.test.ts']) {
        assert.ok(forbids(entry, from, MASKER_CHAT_COMPOSER), `${from} -> the composition is refused`);
    }
    for (const from of [MASKER_ENTRY, 'services/masker/src/server/compose.test.ts', 'services/masker/src/server/settingFiles.test.ts', 'tools/product/up.ts']) {
        assert.ok(!forbids(entry, from, MASKER_CHAT_COMPOSER), `${from} is admitted, or no module of the masker`);
    }
    for (const from of ['services/masker/src/log/events.ts', 'services/masker/src/calls/completion.ts', 'services/masker/src/calls/replyRender.ts',
        'services/masker/src/server/server.ts', 'services/masker/src/server/main.ts', 'services/masker/src/server/composeOther.ts']) {
        for (const to of MASKER_MODEL_CLIENTS) assert.ok(forbids(composer, from, to), `${from} -> ${to} is refused`);
    }
    for (const from of [MASKER_CHAT_COMPOSER, 'services/masker/src/server/compose.test.ts', 'tools/sealed/testing/world.ts']) {
        for (const to of MASKER_MODEL_CLIENTS) assert.ok(!forbids(composer, from, to), `${from} is admitted, or no module of the masker`);
    }
    assert.deepEqual([Object.keys(rule.to).sort(), Object.keys(rule.from).sort()], [['path'], ['path', 'pathNot']]);
    assert.deepEqual([Object.keys(packages.to).sort(), Object.keys(packages.from).sort()], [['path'], ['path', 'pathNot']]);
    for (const from of ['services/masker/src/server/compose.ts', 'services/masker/src/calls/completion.ts', 'services/masker/src/model/port.ts',
        'services/masker/src/model/chat.test.ts', 'services/masker/src/model/testing/chatDouble.ts', 'services/masker/ner-runtime/x.ts']) {
        assert.ok(forbids(rule, from, 'packages/model-client/src/index.ts'), `${from} -> the model client is refused`);
        assert.ok(!forbids(rule, from, 'packages/masker-wire/src/index.ts'), `${from} -> the masker's wire is not this rule's`);
    }
    for (const admitted of MASKER_MODEL_CLIENTS) assert.ok(!forbids(rule, admitted, 'packages/model-client/src/index.ts'), `${admitted}, one of the two modules admitted`);
    for (const third of ['services/masker/src/model/third.ts', 'services/masker/src/model/release.test.ts', 'services/masker/src/calls/release.ts']) {
        assert.ok(forbids(rule, third, 'packages/model-client/src/index.ts'), `${third}, a third module, refused`);
    }
    for (const from of ['services/core/src/model/policy.ts', 'tools/model-calls/cli.ts', 'packages/model-client/src/client.ts']) {
        assert.ok(!forbids(rule, from, 'packages/model-client/src/index.ts'), `${from} is not the masker`);
    }
    assert.ok(forbids(packages, 'packages/masker-wire/src/index.ts', 'packages/model-client/src/index.ts'), 'a package between');
    assert.ok(!forbids(packages, 'packages/model-client/src/json.ts', 'packages/model-client/src/client.ts'), 'the client\'s own');
    const modules: Record<string, string> = {
        'packages/model-client/src/index.ts': "export const chat = (): string => 'a model';\n",
        'packages/relay/src/chat.ts': "export { chat } from '../../model-client/src/index.ts';\n",
        'packages/relay/src/harmless.ts': 'export const harmless = 1;\n',
        'tools/relay.ts': "export { chat } from '../packages/model-client/src/index.ts';\n",
        // The admitted: the two modules, and the masker's modules that reach the client through them.
        'services/masker/src/model/chat.ts': "export { chat } from '../../../../packages/model-client/src/index.ts';\n",
        'services/masker/src/model/release.ts': "export { chat as release } from '../../../../packages/model-client/src/index.ts';\n",
        'services/masker/src/server/compose.ts': "export { chat } from '../model/chat.ts';\nexport { release } from '../model/release.ts';\n",
        // A third module of the masker that imports the client, refused beside the two.
        'services/masker/src/model/third.ts': "export { chat } from '../../../../packages/model-client/src/index.ts';\n",
        // The refused: a module and a suite of the masker that import the client, one through a package between, one through a tool;
        // a module that imports the chat model, and a suite that reaches it through a tool.
        'services/masker/src/rendered.ts': "export { chat } from './model/chat.ts';\n",
        'services/masker/src/composed.ts': "export { chat } from './server/compose.ts';\n",
        'tools/chatRelay.ts': "export { chat } from '../services/masker/src/model/chat.ts';\n",
        'services/masker/src/chatTooled.test.ts': "export { chat } from '../../../tools/chatRelay.ts';\n",
        'services/masker/src/direct.ts': "export { chat } from '../../../packages/model-client/src/index.ts';\n",
        'services/masker/src/direct.test.ts': "export { chat } from '../../../packages/model-client/src/index.ts';\n",
        'services/masker/src/bridged.ts': "export { chat } from '../../../packages/relay/src/chat.ts';\n",
        'services/masker/src/tooled.test.ts': "export { chat } from '../../../tools/relay.ts';\n",
        // The permitted beside them: the masker reaching a harmless package, and the core reaching the client.
        'services/masker/src/usesHarmless.ts': "export { harmless } from '../../../packages/relay/src/harmless.ts';\n",
        'services/core/src/model/usesChat.ts': "export { chat } from '../../../../packages/model-client/src/index.ts';\n",
    };
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'boundaries-model-client-')));
    try {
        for (const [file, text] of Object.entries(modules)) {
            mkdirSync(join(dir, dirname(file)), { recursive: true });
            writeFileSync(join(dir, file), text);
        }
        const { doNotFollow, tsPreCompilationDeps, enhancedResolveOptions } = config.options;
        const { output } = await cruise(['services', 'packages', 'tools'], {
            baseDir: dir, validate: true, ruleSet: { forbidden: [rule, packages, composer, entry] }, doNotFollow, tsPreCompilationDeps, enhancedResolveOptions,
        });
        assert.ok(typeof output !== 'string', 'a cruise result, not a report');
        assert.deepEqual(output.modules.map((m) => m.source).sort(), Object.keys(modules).sort(), 'the sandbox, and it alone, cruised');
        const refused = output.summary.violations.map((v) => `${v.rule.name}: ${v.from} -> ${v.to}`).sort();
        assert.deepEqual(refused, [
            'masker-composes-its-chat-model: services/masker/src/rendered.ts -> services/masker/src/model/chat.ts',
            'masker-composition-is-its-entry: services/masker/src/composed.ts -> services/masker/src/server/compose.ts',
            'masker-reaches-no-model-client: services/masker/src/direct.test.ts -> packages/model-client/src/index.ts',
            'masker-reaches-no-model-client: services/masker/src/direct.ts -> packages/model-client/src/index.ts',
            'masker-reaches-no-model-client: services/masker/src/model/third.ts -> packages/model-client/src/index.ts',
            'no-package-reaches-the-model-client: packages/relay/src/chat.ts -> packages/model-client/src/index.ts',
        ], 'each module that imports the client but the two modules, the client\'s own and the core\'s');
        // The rules read an import; the walk reads every module between, a tool among them, past the one module.
        assert.deepEqual(pastItsModules(output), [
            'services/masker/src/bridged.ts -> packages/relay/src/chat.ts -> packages/model-client/src/index.ts',
            'services/masker/src/direct.test.ts -> packages/model-client/src/index.ts',
            'services/masker/src/direct.ts -> packages/model-client/src/index.ts',
            'services/masker/src/model/third.ts -> packages/model-client/src/index.ts',
            'services/masker/src/tooled.test.ts -> tools/relay.ts -> packages/model-client/src/index.ts',
        ]);
        assert.deepEqual(pastTheComposition(output), [
            'services/masker/src/chatTooled.test.ts -> tools/chatRelay.ts -> services/masker/src/model/chat.ts',
            'services/masker/src/rendered.ts -> services/masker/src/model/chat.ts',
        ]);
        assert.deepEqual(pastTheEntry(output), ['services/masker/src/composed.ts -> services/masker/src/server/compose.ts']);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
    // The tree: the masker reaches the client, and through its two modules alone.
    const graph = await treeCruise(join(import.meta.dirname, '..'));
    assert.deepEqual(pastItsModules(graph), [], 'no masker module reaches the client past its chat model and its release');
    for (const admitted of MASKER_MODEL_CLIENTS) assert.ok(reach(graph, [admitted]).has('packages/model-client/src/index.ts'), `the control: ${admitted} reaches it`);
    assert.deepEqual(pastTheComposition(graph), [], 'no masker module reaches the chat model or the release past its composition');
    for (const admitted of MASKER_MODEL_CLIENTS) assert.ok(reach(graph, [MASKER_CHAT_COMPOSER]).has(admitted), `the control: the composition reaches ${admitted}`);
    assert.deepEqual(pastTheEntry(graph), [], 'no masker module reaches the composition but its entry and the server\'s suites');
    assert.ok(reach(graph, [MASKER_ENTRY]).has(MASKER_CHAT_COMPOSER), 'the control: the entry reaches it');
});

// @lesson -- red where no-circular exempts a cycle inside a service's src/schema/: two table files there in a cycle are admitted
// while the same pair outside is refused. The schema holds no cycle to grant, so a cycle there is refused as one anywhere.
test('a cycle between two table files of a service\'s src/schema/ is refused as a cycle anywhere: the rule, run by dependency-cruiser over a sandbox', async () => {
    const rule = config.forbidden.find((r) => r.name === 'no-circular');
    assert.ok(rule, 'missing rule: no-circular');
    const modules: Record<string, string> = {
        'services/core/src/schema/tableA.ts': "import { b } from './tableB.ts';\nexport const a = (): string => b();\n",
        'services/core/src/schema/tableB.ts': "import { a } from './tableA.ts';\nexport const b = (): string => typeof a;\n",
        // The positive control: the same pair outside the schema's directory.
        'services/core/src/ingest/cycleA.ts': "import { d } from './cycleB.ts';\nexport const c = (): string => d();\n",
        'services/core/src/ingest/cycleB.ts': "import { c } from './cycleA.ts';\nexport const d = (): string => typeof c;\n",
    };
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'boundaries-cycle-')));
    try {
        for (const [file, text] of Object.entries(modules)) {
            mkdirSync(join(dir, dirname(file)), { recursive: true });
            writeFileSync(join(dir, file), text);
        }
        const { doNotFollow, tsPreCompilationDeps, enhancedResolveOptions } = config.options;
        const { output } = await cruise(['services'], {
            baseDir: dir, validate: true, ruleSet: { forbidden: [rule] }, doNotFollow, tsPreCompilationDeps, enhancedResolveOptions,
        });
        assert.ok(typeof output !== 'string', 'a cruise result, not a report');
        assert.deepEqual(output.modules.map((m) => m.source).sort(), Object.keys(modules).sort(), 'the sandbox, and it alone, cruised');
        // A cycle is reported once, from the module the cruise met first in it.
        const refused = output.summary.violations.filter((v) => v.rule.name === 'no-circular').map((v) => dirname(v.from)).sort();
        assert.deepEqual(refused, ['services/core/src/ingest', 'services/core/src/schema'], 'each cycle, the schema\'s as the control\'s');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

/** The masker's three rules that follow the imports through any module between, by name. */
const MASKER_REACHES = ['masker-reaches-no-database', 'masker-reaches-no-database-package', 'masker-reaches-no-core'] as const;

test('the masker reaches no database client, no database package and no core: the clauses of its three reachable rules', () => {
    // The two halves of each rule, read as the path evaluator above reads them, and nothing else in either: the
    // modules walled off, the near misses that are not, and every module of the masker as a source, its suites among
    // them, which these rules hold as no-cross-service-internals does.
    const rules = MASKER_REACHES.map((name) => config.forbidden.find((r) => r.name === name));
    for (const [i, rule] of rules.entries()) {
        assert.ok(rule, `missing rule: ${MASKER_REACHES[i]}`);
        assert.equal(rule.severity, 'error', rule.name);
        assert.deepEqual([Object.keys(rule.to).sort(), Object.keys(rule.from).sort()], [['path', 'reachable'], ['path']], rule.name);
        assert.equal((rule.to as { reachable?: unknown }).reachable, true, `${rule.name} follows the imports through any module between`);
    }
    const [driver, databasePackage, core] = rules as Rule[];
    const sources = ['services/masker/src/pipeline/readings.ts', 'services/masker/src/detectors/ip.ts',
        'services/masker/src/maskedBy.test.ts', 'services/masker/src/testing/corpus/generate.ts', 'services/masker/ner-runtime/x.ts'];
    for (const [rule, walled, open] of [
        [driver, ['node_modules/postgres/src/index.js', 'node_modules/pg/lib/index.js', 'node_modules/drizzle-orm/index.js',
            'packages/db/node_modules/postgres/cjs/src/index.js', 'postgres', 'pg', 'drizzle-orm/pg-core'],
            ['node_modules/pg-connection-string/index.js', 'node_modules/postgresql-ish/index.js', 'packages/db/src/index.ts', 'pgvector']],
        [databasePackage, ['packages/db/src/index.ts', 'packages/db/src/client.ts', 'packages/db/package.json'],
            ['packages/dbx/src/index.ts', 'packages/kernel-contract/src/db.ts', 'services/core/src/db/x.ts', 'services/masker/src/packages/db/x.ts']],
        [core, ['services/core/src/ingest/document/records.ts', 'services/core/src/ingest/contract.ts', 'services/core/src/schema/index.ts',
            'services/core/db/x.ts'],
            ['services/coreish/src/x.ts', 'services/masker/src/core/x.ts', 'packages/core/src/x.ts', 'packages/relay/services/core/x.ts']],
    ] as const) {
        for (const from of sources) {
            for (const to of walled) assert.ok(forbids(rule, from, to), `${rule.name}: ${from} -> ${to} is refused`);
            for (const to of open) assert.ok(!forbids(rule, from, to), `${rule.name}: ${from} -> ${to} is not this rule's`);
        }
        // Only the masker is this rule's to hold: the core reaching its own database is the core's business.
        for (const from of ['services/core/src/repositories/memories.ts', 'packages/db/src/index.ts', 'services/maskerish/src/x.ts', 'packages/x/services/masker/y.ts']) {
            assert.ok(!forbids(rule, from, walled[0]), `${rule.name}: ${from} is not the masker`);
        }
    }
});

/**
 * The sandbox each of the masker's three reachable rules runs over alone, by the gate's own engine, since run together the rules hide one
 * another: without the three, the masker reaching packages/db, directly or through a module of packages/, and the core through one, cruise
 * clean, a driver met only by no-raw-sql-outside-repositories. Never the tree, and removed whatever happens.
 */
const MASKER_SANDBOX = {
    db: 'packages/db/src/index.ts',
    coreModule: 'services/core/src/ingest/document/records.ts',
    viaDb: 'packages/relay/src/database.ts',
    viaDriver: 'packages/relay/src/driver.ts',
    viaCore: 'packages/relay/src/core.ts',
} as const;
const maskerModule = (name: string) => `services/masker/src/${name}`;
const MASKER_SANDBOX_MODULES: Record<string, string> = {
    [MASKER_SANDBOX.db]: "import postgres from 'postgres';\nexport const connectDatabase = () => postgres;\n",
    [MASKER_SANDBOX.coreModule]: 'export const recordsOf = (): number => 0;\n',
    [MASKER_SANDBOX.viaDb]: "export { connectDatabase } from '../../db/src/index.ts';\n",
    [MASKER_SANDBOX.viaDriver]: "import postgres from 'postgres';\nexport const client = postgres;\n",
    [MASKER_SANDBOX.viaCore]: "export { recordsOf } from '../../../services/core/src/ingest/document/records.ts';\n",
    'packages/relay/src/harmless.ts': 'export const harmless = 1;\n',
    [maskerModule('directDriver.ts')]: "import postgres from 'postgres';\nexport const client = postgres;\n",
    [maskerModule('bridgedDriver.ts')]: "export { client } from '../../../packages/relay/src/driver.ts';\n",
    [maskerModule('directDatabase.ts')]: "export { connectDatabase } from '../../../packages/db/src/index.ts';\n",
    [maskerModule('bridgedDatabase.ts')]: "export { connectDatabase } from '../../../packages/relay/src/database.ts';\n",
    [maskerModule('directCore.ts')]: "export { recordsOf } from '../../core/src/ingest/document/records.ts';\n",
    [maskerModule('bridgedCore.ts')]: "export { recordsOf } from '../../../packages/relay/src/core.ts';\n",
    [maskerModule('bridgedDatabase.test.ts')]: "export { connectDatabase } from '../../../packages/relay/src/database.ts';\n",
    [maskerModule('bridgedCore.test.ts')]: "export { recordsOf } from '../../../packages/relay/src/core.ts';\n",
    [maskerModule('pipeline/own.ts')]: 'export const own = 1;\n',
    [maskerModule('pipeline/usesOwn.ts')]: "export { own } from './own.ts';\n",
    [maskerModule('usesHarmless.ts')]: "export { harmless } from '../../../packages/relay/src/harmless.ts';\n",
    'services/core/src/repositories/usesDatabase.ts': "export { connectDatabase } from '../../../../packages/db/src/index.ts';\n",
};

/** What one of the masker's reachable rules refuses over the sandbox: [rule, from, to, via], sorted. */
async function maskerSandboxRefusals(name: (typeof MASKER_REACHES)[number]): Promise<string[][]> {
    const rule = config.forbidden.find((r) => r.name === name);
    assert.ok(rule, `missing rule: ${name}`);
    // Resolved first: on macOS the temporary directory is reached through a link.
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'boundaries-masker-')));
    try {
        for (const [file, text] of Object.entries(MASKER_SANDBOX_MODULES)) {
            mkdirSync(join(dir, dirname(file)), { recursive: true });
            writeFileSync(join(dir, file), text);
        }
        const { doNotFollow, tsPreCompilationDeps, enhancedResolveOptions } = config.options;
        const { output } = await cruise(['services', 'packages'], {
            baseDir: dir, validate: true, ruleSet: { forbidden: [rule] }, doNotFollow, tsPreCompilationDeps, enhancedResolveOptions,
        });
        assert.ok(typeof output !== 'string', 'a cruise result, not a report');
        // The sandbox, and it alone, cruised: its modules, and the driver it names, unresolved in a sandbox.
        assert.deepEqual(output.modules.map((x) => x.source).sort(), [...Object.keys(MASKER_SANDBOX_MODULES), 'postgres'].sort());
        return output.summary.violations.map((v) => [v.rule.name, v.from, v.to, (v.via ?? []).map((d) => d.name).join(' -> ')]).sort();
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

test('the masker reaches no database client, directly, through a module between or through the database package, its suites included: the rule, run by dependency-cruiser over a sandbox', async () => {
    const { db, viaDb, viaDriver } = MASKER_SANDBOX;
    const name = 'masker-reaches-no-database';
    assert.deepEqual(await maskerSandboxRefusals(name), [
        [name, maskerModule('bridgedDatabase.test.ts'), 'postgres', `${viaDb} -> ${db} -> postgres`],
        [name, maskerModule('bridgedDatabase.ts'), 'postgres', `${viaDb} -> ${db} -> postgres`],
        [name, maskerModule('bridgedDriver.ts'), 'postgres', `${viaDriver} -> postgres`],
        [name, maskerModule('directDatabase.ts'), 'postgres', `${db} -> postgres`],
        [name, maskerModule('directDriver.ts'), 'postgres', 'postgres'],
    ]);
});

test('the masker reaches no module of the database package, directly or through a module between, its suites included: the rule, run by dependency-cruiser over a sandbox', async () => {
    const { db, viaDb } = MASKER_SANDBOX;
    const name = 'masker-reaches-no-database-package';
    assert.deepEqual(await maskerSandboxRefusals(name), [
        [name, maskerModule('bridgedDatabase.test.ts'), db, `${viaDb} -> ${db}`],
        [name, maskerModule('bridgedDatabase.ts'), db, `${viaDb} -> ${db}`],
        [name, maskerModule('directDatabase.ts'), db, db],
    ]);
});

test('the masker reaches no module of the core, directly or through a package: the rule, run by dependency-cruiser over a sandbox', async () => {
    const { coreModule, viaCore } = MASKER_SANDBOX;
    const name = 'masker-reaches-no-core';
    assert.deepEqual(await maskerSandboxRefusals(name), [
        [name, maskerModule('bridgedCore.test.ts'), coreModule, `${viaCore} -> ${coreModule}`],
        [name, maskerModule('bridgedCore.ts'), coreModule, `${viaCore} -> ${coreModule}`],
        [name, maskerModule('directCore.ts'), coreModule, coreModule],
    ]);
});

test('the core reaches no module of the masker, directly or through any module between, its suites included: the clauses of the rule', () => {
    // core-reaches-no-masker: the masker holds every key the core must never hold, and the core carries what the masker seals.
    // The two halves of the rule, read as the path evaluator above reads them: the modules walled off, the near misses that are
    // not, every module of the core as a source, its suites and their helpers among them, and no other.
    const rule = config.forbidden.find((r) => r.name === 'core-reaches-no-masker');
    assert.ok(rule, 'missing rule: core-reaches-no-masker');
    assert.equal(rule.severity, 'error');
    assert.deepEqual([Object.keys(rule.to).sort(), Object.keys(rule.from).sort()], [['path', 'reachable'], ['path']]);
    assert.equal((rule.to as { reachable?: unknown }).reachable, true, 'it follows the imports through any module between');
    const sources = ['services/core/src/repositories/enclaveWraps.ts', 'services/core/src/repositories/enclaveWraps.test.ts',
        'services/core/src/repositories/testing/scratchDatabase.ts', 'services/core/src/schema/identity-access.ts', 'services/core/db/x.ts'];
    const walled = ['services/masker/src/custody/types.ts', 'services/masker/src/pipeline/mask.ts', 'services/masker/src/custody/types.test.ts',
        'services/masker/ner-runtime/x.ts'];
    const open = ['services/maskerish/src/x.ts', 'packages/anchor/src/verify.ts', 'services/core/src/masker/x.ts', 'packages/relay/services/masker/x.ts', 'crypto'];
    for (const from of sources) {
        for (const to of walled) assert.ok(forbids(rule, from, to), `${from} -> ${to} is refused`);
        for (const to of open) assert.ok(!forbids(rule, from, to), `${from} -> ${to} is not this rule's`);
    }
    // Only the core is this rule's to hold: the masker reaching its own modules, a package, a tool, near misses.
    for (const from of ['services/masker/src/pipeline/mask.ts', 'packages/anchor/src/verify.ts', 'tools/custody/coreHoldsNoKey.test.ts',
        'services/coreish/src/x.ts', 'packages/x/services/core/y.ts']) {
        assert.ok(!forbids(rule, from, walled[0]), `${from} is not the core`);
    }
});

test('the core reaches no module of the masker, directly, through a package between, for a type or from a suite, where no-cross-service-internals sees a direct import alone: the rule, run by dependency-cruiser over a sandbox', async () => {
    // Each rule alone, as the config holds it, over a sandbox the test writes and removes whatever happens: the masker's
    // custody reached by the core directly, through a module of packages/, for a type, and from a suite; and the permission
    // -- the core's own modules, a package that reaches nothing of the masker, the masker reaching its own -- which no rule
    // may refuse. Beside it no-cross-service-internals, over the same sandbox, refuses the direct imports and passes the one
    // through a package: the gap core-reaches-no-masker closes.
    const custody = 'services/masker/src/custody/types.ts';
    const relay = 'packages/relay/src/custody.ts';
    const coreModule = (name: string) => `services/core/src/${name}`;
    const modules: Record<string, string> = {
        [custody]: "export const MASKER_SECRET_PREFIX = 'x';\nexport type SelfWrap = { blob: Uint8Array };\n",
        'services/masker/src/custody/mint.ts': "export { MASKER_SECRET_PREFIX } from './types.ts';\n",
        [relay]: "export { MASKER_SECRET_PREFIX } from '../../../services/masker/src/custody/types.ts';\n",
        'packages/relay/src/harmless.ts': 'export const harmless = 1;\n',
        [coreModule('directCustody.ts')]: "export { MASKER_SECRET_PREFIX } from '../../masker/src/custody/types.ts';\n",
        [coreModule('bridgedCustody.ts')]: "export { MASKER_SECRET_PREFIX } from '../../../packages/relay/src/custody.ts';\n",
        [coreModule('typeOfCustody.ts')]: "import type { SelfWrap } from '../../masker/src/custody/types.ts';\nexport type Wrap = SelfWrap;\n",
        [coreModule('repositories/bridgedCustody.test.ts')]: "export { MASKER_SECRET_PREFIX } from '../../../../packages/relay/src/custody.ts';\n",
        [coreModule('own.ts')]: 'export const own = 1;\n',
        [coreModule('usesOwn.ts')]: "export { own } from './own.ts';\n",
        [coreModule('usesHarmless.ts')]: "export { harmless } from '../../../packages/relay/src/harmless.ts';\n",
        // @lesson -- red where doNotFollow matches node_modules as a substring and not as a path segment: this module, whose name
        // holds it, is then neither cruised nor followed.
        [coreModule('node_modules_relay.ts')]: "export { MASKER_SECRET_PREFIX } from '../../masker/src/custody/types.ts';\n",
        [coreModule('viaNodeModulesRelay.ts')]: "export { MASKER_SECRET_PREFIX } from './node_modules_relay.ts';\n",
    };
    const names = ['core-reaches-no-masker', 'no-cross-service-internals'];
    const [rule, direct] = names.map((n) => config.forbidden.find((r) => r.name === n));
    assert.ok(rule && direct, `missing rule: ${names.join(' or ')}`);
    // Resolved first, as the sandboxes above are: on macOS the temporary directory is reached through a link.
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'boundaries-core-')));
    try {
        for (const [file, text] of Object.entries(modules)) {
            mkdirSync(join(dir, dirname(file)), { recursive: true });
            writeFileSync(join(dir, file), text);
        }
        const { doNotFollow, tsPreCompilationDeps, enhancedResolveOptions } = config.options;
        const refusedBy = async (alone: Rule): Promise<string[][]> => {
            const { output } = await cruise(['services', 'packages'], {
                baseDir: dir, validate: true, ruleSet: { forbidden: [alone] }, doNotFollow, tsPreCompilationDeps, enhancedResolveOptions,
            });
            assert.ok(typeof output !== 'string', 'a cruise result, not a report');
            assert.deepEqual(output.modules.map((m) => m.source).sort(), Object.keys(modules).sort(), 'the sandbox, and it alone, cruised');
            return output.summary.violations.map((v) => [v.rule.name, v.from, v.to, (v.via ?? []).map((d) => d.name).join(' -> ')]).sort();
        };
        assert.deepEqual(await refusedBy(rule), [
            [rule.name, coreModule('bridgedCustody.ts'), custody, `${relay} -> ${custody}`],
            [rule.name, coreModule('directCustody.ts'), custody, custody],
            [rule.name, coreModule('node_modules_relay.ts'), custody, custody],
            [rule.name, coreModule('repositories/bridgedCustody.test.ts'), custody, `${relay} -> ${custody}`],
            [rule.name, coreModule('typeOfCustody.ts'), custody, custody],
            [rule.name, coreModule('viaNodeModulesRelay.ts'), custody, `${coreModule('node_modules_relay.ts')} -> ${custody}`],
        ]);
        assert.deepEqual(await refusedBy(direct), [
            [direct.name, coreModule('directCustody.ts'), custody, ''],
            [direct.name, coreModule('node_modules_relay.ts'), custody, ''],
            [direct.name, coreModule('typeOfCustody.ts'), custody, ''],
        ], 'the rule on a direct import passes the custody reached through a package');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('the cruise leaves out installed packages alone: doNotFollow names the node_modules segment, never a substring of a module\'s name', () => {
    // @lesson -- red where doNotFollow's path is unanchored: a module whose path holds node_modules then drops from the cruise,
    // and so from every rule, and none of its imports is followed: services/core/src/node_modules_relay.ts carries the core to
    // the masker past core-reaches-no-masker, and the masker to the core past masker-reaches-no-core.
    const pattern = new RegExp((config.options.doNotFollow as { path: string }).path);
    for (const installed of ['node_modules', 'node_modules/postgres/src/index.js', 'packages/db/node_modules/postgres/cjs/src/index.js',
        '/private/tmp/clone/node_modules/jose/dist/webapi/index.js']) {
        assert.match(installed, pattern, `${installed} is an installed package, not followed`);
    }
    for (const ours of ['services/core/src/node_modules_relay.ts', 'packages/no_node_modules_here/x.ts', 'services/masker/src/my_node_modules.ts',
        'tools/node_modules.test.ts', 'services/core/src/node_modulesish/x.ts',
        // A directory of ours whose name ends in the word: 'node_modules/|node_modules$' drops it.
        'services/core/src/my_node_modules/relay.ts']) {
        assert.doesNotMatch(ours, pattern, `${ours} is a module of this repository, cruised and followed`);
    }
});

/** The core's one module that keeps the masker's wraps, as opaque bytes. */
const WRAP_STORE = 'services/core/src/repositories/enclaveWraps.ts';

/**
 * The specifiers a module names only in declarations Node erases whole, `import type` and `export type`. An inline
 * `import { type X }` is not one: Node strips the specifier and keeps `import {}`, which loads the module -- measured on
 * the repository's Node --, though the cruise marks both edges type-only.
 */
function erasedSpecifiers(base: string, source: string): Set<string> {
    const file = ts.createSourceFile(source, readFileSync(join(base, source), 'utf8'), ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
    const erased = new Set<string>();
    const loaded = new Set<string>();
    for (const statement of file.statements) {
        const specifier = (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) && statement.moduleSpecifier
            && ts.isStringLiteral(statement.moduleSpecifier) ? statement.moduleSpecifier.text : undefined;
        if (specifier === undefined) continue;
        const whole = ts.isImportDeclaration(statement) ? statement.importClause?.isTypeOnly === true : (statement as ts.ExportDeclaration).isTypeOnly;
        (whole ? erased : loaded).add(specifier);
    }
    for (const specifier of loaded) erased.delete(specifier);
    return erased;
}

/**
 * What `from` reaches in a cruise's graph over the sources under `base`, each by the path it is first reached by: along every
 * dependency, or along those Node loads when the module runs -- all but an import or re-export declared type-only whole, which Node
 * erases. The closures' one walk, reach() of tools/boundaries/maskerClosure.ts, told which edges to follow.
 */
function reachOf(result: ICruiseResult, base: string, from: string, runtimeOnly: boolean): Map<string, readonly string[]> {
    const erasedBy = new Map<string, Set<string>>();
    const erased = (source: string): Set<string> => {
        if (!erasedBy.has(source)) erasedBy.set(source, erasedSpecifiers(base, source));
        return erasedBy.get(source) as Set<string>;
    };
    const paths = reach(result, [from], (source, d) => !(runtimeOnly && d.dependencyTypes.includes('type-only') && erased(source).has(d.module)));
    paths.delete(from);
    return paths;
}

/**
 * What a wrap repository may not reach, each as `from -> ... -> to`: node:crypto along what runs, for no key comes through what
 * Node strips and the schema's type import of BearerSecretHash reaches it along every edge; the masker or the anchor along any edge.
 * The database package is walked too: its own modules reach no node:crypto; its driver does, to authenticate, in a package not followed.
 */
function wrapStoreReaches(result: ICruiseResult, base: string, from: string): string[] {
    const refused: string[] = [];
    for (const [to, path] of reachOf(result, base, from, true)) if (/^(node:)?crypto$/.test(to)) refused.push(path.join(' -> '));
    for (const [to, path] of reachOf(result, base, from, false)) if (/^(services\/masker\/|packages\/anchor\/)/.test(to)) refused.push(path.join(' -> '));
    return refused.sort();
}


test('a wrap repository is refused node:crypto at run time, directly or through a module between, and a module of the masker or the anchor along any edge: the law, over a sandbox cruised with the tree\'s options', async () => {
    // The law below reads the tree; this runs its walk over a sandbox the test writes and removes whatever happens, each
    // repository a case: node:crypto loaded directly and through a module between, the anchor through a module between, a
    // type of the masker's; and the two it passes -- a type of a module that loads node:crypto, which Node never loads
    // from here, and a repository of the ORM's helpers alone.
    const repository = (name: string) => `services/core/src/repositories/${name}`;
    const modules: Record<string, string> = {
        [repository('directCrypto.ts')]: "import { createHash } from 'node:crypto';\nexport const hash = createHash;\n",
        [repository('bridgedCrypto.ts')]: "export { hash } from '../hashing.ts';\n",
        'services/core/src/hashing.ts': "import { createHash } from 'node:crypto';\nexport const hash = createHash;\nexport type Hash = ReturnType<typeof createHash>;\n",
        [repository('typeOfHashing.ts')]: "import type { Hash } from '../hashing.ts';\nexport type Digest = Hash;\n",
        // @lesson -- an inline type specifier loads its module at run time, as `import {}`.
        [repository('inlineTypeOfHashing.ts')]: "import { type Hash } from '../hashing.ts';\nexport type Digest = Hash;\n",
        [repository('bridgedAnchor.ts')]: "export { verify } from '../anchorRelay.ts';\n",
        'services/core/src/anchorRelay.ts': "export { verifyCertificate as verify } from '../../../packages/anchor/src/verify.ts';\n",
        'packages/anchor/src/verify.ts': 'export const verifyCertificate = 1;\n',
        [repository('typeOfMasker.ts')]: "import type { SelfWrap } from '../../../masker/src/custody/types.ts';\nexport type Wrap = SelfWrap;\n",
        'services/masker/src/custody/types.ts': 'export type SelfWrap = { blob: Uint8Array };\n',
        [repository('clean.ts')]: "import { columns } from '../columns.ts';\nexport const read = columns;\n",
        'services/core/src/columns.ts': 'export const columns = 1;\n',
    };
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'boundaries-wraps-')));
    try {
        for (const [file, text] of Object.entries(modules)) {
            mkdirSync(join(dir, dirname(file)), { recursive: true });
            writeFileSync(join(dir, file), text);
        }
        const { doNotFollow, tsPreCompilationDeps, enhancedResolveOptions } = config.options;
        const { output } = await cruise(['services', 'packages'], { baseDir: dir, doNotFollow, tsPreCompilationDeps, enhancedResolveOptions });
        assert.ok(typeof output !== 'string', 'a cruise result, not a report');
        const cases = Object.keys(modules).filter((m) => m.startsWith(repository(''))).sort();
        assert.deepEqual(cases.map((m) => [m, wrapStoreReaches(output, dir, m)]), [
            [repository('bridgedAnchor.ts'), [`${repository('bridgedAnchor.ts')} -> services/core/src/anchorRelay.ts -> packages/anchor/src/verify.ts`]],
            [repository('bridgedCrypto.ts'), [`${repository('bridgedCrypto.ts')} -> services/core/src/hashing.ts -> crypto`]],
            [repository('clean.ts'), []],
            [repository('directCrypto.ts'), [`${repository('directCrypto.ts')} -> crypto`]],
            [repository('inlineTypeOfHashing.ts'), [`${repository('inlineTypeOfHashing.ts')} -> services/core/src/hashing.ts -> crypto`]],
            [repository('typeOfHashing.ts'), []],
            [repository('typeOfMasker.ts'), [`${repository('typeOfMasker.ts')} -> services/masker/src/custody/types.ts`]],
        ]);
        // What the walk along what runs leaves out, and nothing more: along every edge, the type reaches node:crypto.
        assert.deepEqual(reachOf(output, dir, repository('typeOfHashing.ts'), false).get('crypto'),
            [repository('typeOfHashing.ts'), 'services/core/src/hashing.ts', 'crypto']);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('on the tree, the wrap repository reaches no node:crypto at run time and no module of the masker or the anchor along any edge; the same walk finds node:crypto where the tree loads it', async () => {
    const repo = join(import.meta.dirname, '..');
    const graph = await treeCruise(repo);
    assert.ok(graph.modules.some((m) => m.source === WRAP_STORE), 'the repository is cruised');
    assert.deepEqual(wrapStoreReaches(graph, repo, WRAP_STORE), []);
    // The positive control, by the same walk on the same graph: the bearer's derivation loads node:crypto, by design.
    assert.deepEqual(reachOf(graph, repo, 'services/core/src/bearer/bearerSecret.ts', true).get('crypto'), ['services/core/src/bearer/bearerSecret.ts', 'crypto']);
    // @lesson -- what the repository loads, module by module, names no cryptography either, the web's included, which no import
    // shows: its own code and every local module of its run-time closure, whatever its root -- a module of tools/ it loaded goes
    // unread otherwise -- and its code extension; not a builtin, nothing under node_modules.
    const closure = [WRAP_STORE, ...[...reachOf(graph, repo, WRAP_STORE, true).keys()].filter((m) => /\.(ts|mts|cts|js|mjs|cjs)$/.test(m) && !/(^|\/)node_modules\//.test(m))];
    assert.ok(closure.includes('services/core/src/repositories/postgresError.ts') && closure.includes('services/core/src/schema/identity-access.ts'), 'the closure is read');
    const named: string[] = [];
    for (const module of closure) {
        const file = ts.createSourceFile(module, readFileSync(join(repo, module), 'utf8'), ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
        const visit = (node: ts.Node): void => {
            if (ts.isIdentifier(node) && CRYPTOGRAPHY.test(node.text)) named.push(`${module}: ${node.text}`);
            ts.forEachChild(node, visit);
        };
        visit(file);
    }
    assert.deepEqual(named, []);
});

/** The identifiers of Node's and the web's cryptography a module that holds no key never names. */
const CRYPTOGRAPHY = /^(crypto|subtle|webcrypto|KeyObject|CryptoKey|JsonWebKey|createCipheriv|createDecipheriv|createSecretKey|createPrivateKey|diffieHellman|hkdfSync)$/;

test('the wrap repository\'s shapes carry a wrap as a Uint8Array and no key, and its own code names no cryptography: each export read by the compiler', () => {
    const program = ts.createProgram([WRAP_STORE], { allowImportingTsExtensions: true, noEmit: true, module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext, strict: true });
    const checker = program.getTypeChecker();
    const source = program.getSourceFile(WRAP_STORE);
    assert.ok(source, WRAP_STORE);
    // Its own code: no import that names cryptography, the masker or the anchor, not even a type's, and no identifier of
    // Node's or the web's cryptography -- the global crypto and its subtle among them, which no import shows.
    const specifiers = source.statements.filter(ts.isImportDeclaration).map((s) => (s.moduleSpecifier as ts.StringLiteral).text);
    assert.ok(specifiers.includes('../schema/index.ts'), 'the imports are read');
    assert.deepEqual(specifiers.filter((s) => /crypto|masker|anchor/i.test(s)), []);
    const named: string[] = [];
    const visit = (node: ts.Node): void => {
        if (ts.isIdentifier(node) && CRYPTOGRAPHY.test(node.text)) named.push(node.text);
        ts.forEachChild(node, visit);
    };
    visit(source);
    assert.deepEqual(named, []);
    // Each shape that holds a wrap holds the columns and the bytes, the bytes a Uint8Array, and nothing else: no key.
    const moduleSymbol = checker.getSymbolAtLocation(source);
    assert.ok(moduleSymbol);
    const exported = checker.getExportsOfModule(moduleSymbol);
    // @lesson -- the exports are an exact set, so that an export no law has read -- an opener, a key's shape -- is red here
    // until it is read and added to the set.
    assert.deepEqual(exported.map((s) => s.getName()).sort(), [
        'EnclaveWrap', 'EnclaveWrapPurpose', 'EnclaveWrapStoreFailure', 'EpochWrapToStore', 'ROTATION_PAGE_MAX', 'RootWrapToStore', 'WrapAlreadyMinted',
        'WrapCursor', 'deleteWrapsRewrapped', 'insertEpochWrap', 'insertRootWrap', 'readRewrap', 'readWrapsSealedUnder', 'writeRewrappedWraps',
    ]);
    const typeOf = (name: string) => {
        const symbol = exported.find((s) => s.getName() === name);
        assert.ok(symbol, name);
        return checker.getDeclaredTypeOfSymbol(symbol);
    };
    const shape = (name: string) => Object.fromEntries(checker.getPropertiesOfType(typeOf(name))
        .map((p) => [p.getName(), checker.typeToString(checker.getTypeOfSymbolAtLocation(p, source))]));
    const bytes = checker.typeToString(checker.getTypeOfSymbolAtLocation(checker.getPropertyOfType(typeOf('EnclaveWrap'), 'ciphertext')!, source));
    assert.match(bytes, /^Uint8Array(<ArrayBufferLike>)?$/);
    assert.deepEqual(shape('EnclaveWrap'), { projectId: 'string', purpose: '1 | 2 | 4', clusterId: 'string | null', counter: 'number', keyId: 'string', ciphertext: bytes });
    assert.deepEqual(shape('RootWrapToStore'), { projectId: 'string', generation: 'number', keyId: 'string', ciphertext: bytes });
    assert.deepEqual(shape('EpochWrapToStore'), { projectId: 'string', clusterId: 'string', epoch: 'number', keyId: 'string', ciphertext: bytes });
    assert.deepEqual(shape('WrapCursor'), { projectId: 'string', clusterId: 'string | null', counter: 'number' });
    assert.equal(checker.typeToString(typeOf('EnclaveWrapPurpose')), '1 | 2 | 4');
    // And no export's type names a key, whatever it is.
    for (const symbol of exported) {
        const type = symbol.flags & (ts.SymbolFlags.TypeAlias | ts.SymbolFlags.Interface) ? checker.getDeclaredTypeOfSymbol(symbol) : checker.getTypeOfSymbolAtLocation(symbol, source);
        assert.doesNotMatch(checker.typeToString(type, undefined, ts.TypeFormatFlags.NoTruncation), /KeyObject|CryptoKey|JsonWebKey|webcrypto/i, symbol.getName());
    }
});

test('the authentication exchange hands on nothing of the mint: no re-export, no export of its own whose type is the mint\'s', () => {
    // session-mint-only-in-the-exchange lets this one module import the mint, so what it exports is what a request path
    // could take of it: the exchange's route, its options and its bounds, read off the module by the compiler, and nothing
    // else.
    const file = 'services/core/src/http/authenticationExchange.ts';
    const program = ts.createProgram([file], { allowImportingTsExtensions: true, noEmit: true, module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext, strict: true });
    const checker = program.getTypeChecker();
    const source = program.getSourceFile(file);
    assert.ok(source, file);
    const reExports = source.statements.filter((s) => ts.isExportDeclaration(s));
    assert.deepEqual(reExports.map((s) => s.getText(source)), [], 'no export ... from, no export *, no export { } of an imported name');
    const moduleSymbol = checker.getSymbolAtLocation(source);
    assert.ok(moduleSymbol);
    const exported = checker.getExportsOfModule(moduleSymbol);
    assert.deepEqual(exported.map((s) => s.getName()).sort(), ['AuthenticationExchangeOptions', 'EXCHANGE_BODY_LIMIT_BYTES', 'EXCHANGE_BODY_STRUCTURE', 'createAuthenticationExchange']);
    for (const symbol of exported) {
        const resolved = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
        for (const declaration of resolved.getDeclarations() ?? []) {
            assert.equal(declaration.getSourceFile().fileName.endsWith(file), true, `${symbol.getName()} is declared in the exchange`);
            const type = checker.typeToString(checker.getTypeAtLocation(declaration), undefined, ts.TypeFormatFlags.NoTruncation);
            assert.doesNotMatch(type, /SessionMint|Minted|MintRefusal|mint\(/, `${symbol.getName()}: ${type}`);
        }
    }
});

test('no library is named by two identity rules', () => {
    // The law the defect breaks. A library in both prohibitions is a prohibition in two
    // rules, and each rule can only exempt its own barrier, so the barrier file is refused
    // under the other rule's name. Computed from the config rather than enumerated, so a
    // third rule naming one of these libraries fails here without anyone remembering.
    const server = librariesOf(identityServerBarrier!);
    const client = librariesOf(identityClientBarrier!);
    assert.deepEqual(server.filter((l) => client.includes(l)), [],
        'a library in two rules is a prohibition in two rules with an exemption in one');
    assert.deepEqual(client, ['oidc-client-ts'], 'the client-only entry');
    // The server set is closed too: an open one lets a library added to that alternation (`@auth0/.+`, measured) pass this suite,
    // and lets prose name two of the libraries as if they were all of them. The set lives here; prose that needs it names this
    // file, not a copy.
    assert.deepEqual(server, ['openid-client', 'jose', '@zitadel/.+', '@keycloak/.+', 'keycloak-.+'],
        'a library added to the server barrier is a prohibition nobody declared');
    assert.doesNotMatch('oidc-client-ts', new RegExp(identityServerBarrier!.to!.path!));
    for (const serverOnly of ['jose', 'openid-client', 'node_modules/keycloak-connect/index.js',
        'node_modules/@zitadel/node/dist/index.js', 'node_modules/@keycloak/keycloak-admin-client/lib/index.js']) {
        assert.match(serverOnly, new RegExp(identityServerBarrier!.to!.path!));
        assert.doesNotMatch(serverOnly, new RegExp(identityClientBarrier!.to!.path!));
    }
});

test('every library an identity rule names is refused everywhere but behind its own barrier', () => {
    // Narrowing a prohibition is only safe if nothing stopped being forbidden. This is
    // that claim, over all path-expressed rules rather than the two identity ones.
    for (const rule of [identityServerBarrier!, identityClientBarrier!]) {
        const doors = doorsOf(rule);
        for (const library of librariesOf(rule)) {
            for (const form of [specimen(library), `node_modules/${specimen(library)}/index.js`]) {
                for (const from of IDENTITY_PATHS.filter((p) => !doors.includes(p))) {
                    assert.ok(pathRules.some((r) => forbids(r, from, form)),
                        `${from} importing ${form} is refused by no rule at all`);
                }
            }
        }
    }
});

test('nothing in the config refuses the imports the server identity barrier exists to permit', () => {
    // The defect, as a law: the two files behind the server barrier must be able to import the libraries that barrier is drawn
    // around, or the provider swap the identity port keeps a configuration change goes red for a reason that is no client's.
    const doors = doorsOf(identityServerBarrier!).sort();
    assert.deepEqual(doors, ['packages/auth-server/src/jwks.ts', 'packages/auth-server/src/oidcVerifier.ts']);
    for (const library of librariesOf(identityServerBarrier!)) {
        for (const form of [specimen(library), `node_modules/${specimen(library)}/index.js`]) {
            for (const door of doors) {
                const refusing = pathRules.filter((r) => forbids(r, door, form)).map((r) => r.name);
                assert.deepEqual(refusing, [],
                    `${door} importing ${form} is what the server barrier exists to permit`);
            }
        }
    }
});

// The MIRROR of that law is NOT closed, and pinned here: the SERVER rule has no app-side exemption, so an app's door is refused
// EVERY library that rule names -- `jose`, the one of them installed, is the one an app could trip by accident -- and for those a
// provider swap is no configuration change. An exemption nobody has exercised is the half of a rule that is usually wrong, and no
// app's door holds such a library. The split is by which barrier can exempt a library, never by its runtime; the set below is read
// off the rule, so a library added there arrives here.
test('the client barrier door is refused every library the server rule names', () => {
    const door = 'apps/web/src/auth/authClient.ts';
    assert.ok(doorsOf(identityClientBarrier!).includes(door), 'the client barrier door');
    const refusers = (lib: string) => pathRules.filter((r) => forbids(r, door, lib)).map((r) => r.name);
    // The one library the door may hold.
    assert.deepEqual(librariesOf(identityClientBarrier!).map((l) => [l, refusers(specimen(l))]),
        [['oidc-client-ts', []]]);
    // And every library it may not, with the rule that refuses it named.
    assert.deepEqual(
        librariesOf(identityServerBarrier!).map((l) => [l, refusers(specimen(l))]),
        librariesOf(identityServerBarrier!).map((l) => [l, ['oidc-only-behind-the-server-barrier']]));
    assert.equal(librariesOf(identityServerBarrier!).length, 5, 'five, not two');
});

// @lesson — the kernel package is split between two rules: no-authorization-outside-the-kernel leaves out (to.pathNot) only the
// package's src/, which kernel-authorization-single-entry covers, so that an import from services/ of any other file of the
// package named after a predicate is still refused by one rule. The table below is that seam, read through both rules at once.
// @lesson — every name of the pattern (a predicate's name, or a module of the package) and both halves of its (^|/) anchor have a row
// of their own, so that a name or a half dropped from the pattern turns its own row red.
test('a module named after a predicate is refused by exactly one kernel rule, wherever it sits', () => {
    const copy = config.forbidden.find((r) => r.name === 'no-authorization-outside-the-kernel');
    const entry = config.forbidden.find((r) => r.name === 'kernel-authorization-single-entry');
    assert.ok(copy, 'missing rule: no-authorization-outside-the-kernel');
    assert.ok(entry, 'missing rule: kernel-authorization-single-entry');
    assert.equal(copy.severity, 'error');
    assert.equal(entry.severity, 'error');
    const from = 'services/core/src/ingest/writeGate.ts';
    const refusers = (to: string) => [copy, entry].filter((r) => forbids(r, from, to)).map((r) => r.name);
    const secondCopy = ['no-authorization-outside-the-kernel'];
    const deepImport = ['kernel-authorization-single-entry'];
    const seam: Array<[target: string, refusedBy: string[]]> = [
        // One row per name in to.path, each matched by that name and no other, so a name
        // dropped from the pattern turns its own row red. Written out rather than read off
        // the rule, because a list derived from the pattern shrinks with it.
        ['services/core/src/ingest/canReadMemory.ts', secondCopy],
        ['services/core/src/ingest/allowsSharedMemory.ts', secondCopy],
        ['services/core/src/ingest/isPersonalFact.ts', secondCopy],
        ['services/core/src/ingest/memorySchemaMembership.ts', secondCopy],
        ['services/core/src/ingest/memoryAttribution.ts', secondCopy],
        ['services/core/src/ingest/spaceWrite.ts', secondCopy],
        ['services/core/src/ingest/spaceRead.ts', secondCopy],
        ['services/core/src/ingest/schemaMembership.ts', secondCopy],
        ['services/core/src/ingest/groundingBody.ts', secondCopy],
        ['services/core/src/ingest/memoryRead.ts', secondCopy],
        // A directory named after one, through the `/` that may follow a name, and a module
        // at the repository root, through the `^` that may precede one.
        ['services/core/src/ingest/schemaMembership/index.ts', secondCopy],
        ['spaceWrite.ts', secondCopy],
        // Inside the package and outside its src/: the targets a pathNot of the whole package would let through.
        ['packages/kernel-authorization/lib/canReadMemory.ts', secondCopy],
        ['packages/kernel-authorization/lib/spaceWrite.ts', secondCopy],
        // The near miss a pathNot without its final slash would wave through.
        ['packages/kernel-authorization/src-old/groundingBody.ts', secondCopy],
        // The kernel's own source: behind the entry point, and not a copy of itself.
        ['packages/kernel-authorization/src/spaceWrite.ts', deepImport],
        ['packages/kernel-authorization/src/spaceRead.ts', deepImport],
        ['packages/kernel-authorization/src/schemaMembership.ts', deepImport],
        ['packages/kernel-authorization/src/groundingBody.ts', deepImport],
        ['packages/kernel-authorization/src/memoryRead.ts', deepImport],
        // Refused by neither, on purpose: the published door; the modules that read the facts
        // a Space write and a Space read are decided on without being copies of the decisions;
        // and a segment that only ends in an anchored name, which the (^|/) is there to let pass.
        ['packages/kernel-authorization/src/index.ts', []],
        ['services/core/src/repositories/spaceWriteFacts.ts', []],
        ['services/core/src/repositories/spaceReadFacts.ts', []],
        ['services/core/src/ingest/myspaceWrite.ts', []],
        // And the suite that holds the read rule's SQL to the kernel's, named after neither.
        ['services/core/src/repositories/storeReadRule.test.ts', []],
    ];
    assert.deepEqual(seam.map(([to]) => [to, refusers(to)]), seam);
});

test('the masker reaches no package and loads no module by name: the clauses of the two rules', () => {
    const pkg = config.forbidden.find((r) => r.name === 'masker-reaches-no-package');
    const loads = config.forbidden.find((r) => r.name === 'masker-loads-no-module-by-name');
    assert.ok(pkg && loads);
    for (const rule of [pkg, loads]) {
        assert.equal(rule.severity, 'error', rule.name);
        assert.equal((rule.to as { reachable?: unknown }).reachable, true, `${rule.name} follows the imports through any module between`);
    }
    const from = 'services/masker/src/pipeline/mask.ts';
    for (const to of ['node_modules/mysql2/index.js', 'node_modules/@neondatabase/serverless/index.js', 'packages/db/node_modules/kysely/dist/index.js', 'node_modules/drizzle-orm/index.js']) {
        assert.ok(forbids(pkg, from, to), `${pkg.name}: ${to} is refused`);
    }
    for (const to of ['packages/relay/src/x.ts', 'services/masker/src/x.ts', 'tools/english/check.ts', 'crypto', 'node:crypto']) {
        assert.ok(!forbids(pkg, from, to), `${pkg.name}: ${to} is not this rule's`);
    }
    for (const to of ['module', 'node:module', 'vm', 'node:vm', 'worker_threads', 'node:worker_threads', 'node:sqlite', 'sqlite', 'inspector',
        'node:inspector/promises', 'repl', 'cluster', 'node:wasi']) {
        assert.ok(forbids(loads, from, to), `${loads.name}: ${to} is refused`);
    }
    for (const to of ['crypto', 'node:crypto', 'node:http', 'modules', 'node:module/x', 'services/masker/src/module.ts', 'node_modules/vm/index.js']) {
        assert.ok(!forbids(loads, from, to), `${loads.name}: ${to} is not this rule's`);
    }
    assert.ok(!forbids(pkg, 'services/core/src/x.ts', 'node_modules/mysql2/index.js') && !forbids(loads, 'services/core/src/x.ts', 'module'), 'the core is not the masker');
});

test('the masker loads no module by name, reaches no package and imports nothing that does not resolve, directly or through a module between, its suites included: the rules, run by dependency-cruiser over a sandbox', async () => {
    // @lesson -- without these rules, createRequire under another name or called inline, a package that wraps a driver, and a
    // driver not among the three named reach the database with gate 2 green.
    const names = ['masker-loads-no-module-by-name', 'masker-reaches-no-package', 'masker-imports-nothing-unresolved', 'judgment-builtins-in-the-judgment-alone'];
    const rules = names.map((n) => config.forbidden.find((r) => r.name === n));
    rules.forEach((r, i) => assert.ok(r, `missing rule: ${names[i]}`));
    const modules: Record<string, string> = {
        'packages/relay/src/vm.ts': "import vm from 'node:vm';\nexport const run = vm;\n",
        'packages/relay/src/wrapped.ts': "export { connect } from 'somedb';\n",
        'node_modules/somedb/package.json': '{"name":"somedb","version":"1.0.0","main":"index.js"}\n',
        'node_modules/somedb/index.js': 'export const connect = () => 0;\n',
        [maskerModule('viaCreateRequire.ts')]: "import { createRequire } from 'node:module';\nconst load = createRequire(import.meta.url);\nexport const pg: unknown = load('postgres');\n",
        [maskerModule('viaBuiltinCall.ts')]: "export const loader: unknown = process.getBuiltinModule('node:module');\n",
        [maskerModule('bridgedVm.ts')]: "export { run } from '../../../packages/relay/src/vm.ts';\n",
        [maskerModule('sqlite.test.ts')]: "import { DatabaseSync } from 'node:sqlite';\nexport const db = DatabaseSync;\n",
        [maskerModule('workers.ts')]: "import { Worker } from 'node:worker_threads';\nexport const worker = Worker;\n",
        [maskerModule('directPackage.ts')]: "export { connect } from 'somedb';\n",
        [maskerModule('bridgedPackage.ts')]: "export { connect } from '../../../packages/relay/src/wrapped.ts';\n",
        [maskerModule('missingPackage.ts')]: "export { connect } from 'not-installed-db';\n",
        [maskerModule('inspects.ts')]: "import { Session } from 'node:inspector';\nexport const session = Session;\n",
        // A process: product code refused where it imports one, a package's among it, the common judgment's file alone taken; a suite,
        // which reads the repository through git, not.
        'packages/relay/src/spawns.ts': "import { execFileSync } from 'node:child_process';\nexport const run = execFileSync;\n",
        [maskerModule('spawns.ts')]: "import { fork } from 'node:child_process';\nexport const start = fork;\n",
        [maskerModule('bridgedSpawn.ts')]: "export { run } from '../../../packages/relay/src/spawns.ts';\n",
        [maskerModule('testing/gitFiles.ts')]: "import { execFileSync } from 'node:child_process';\nexport const git = execFileSync;\n",
        [maskerModule('readsGit.test.ts')]: "import { execFileSync } from 'node:child_process';\nexport const git = execFileSync;\n",
        'packages/masker-wire/src/settingFiles.ts': "import { execFileSync } from 'node:child_process';\nexport const acl = execFileSync;\n",
        [maskerModule('judges.ts')]: "export { acl } from '../../../packages/masker-wire/src/settingFiles.ts';\n",
        // The permission: Node's modules that load nothing by name, the masker's own, and the core's own loader.
        [maskerModule('hashes.ts')]: "import { createHash } from 'node:crypto';\nexport const hash = createHash;\n",
        [maskerModule('client.ts')]: "import http from 'node:http';\nexport const client = http;\n",
        [maskerModule('pipeline/own.ts')]: 'export const own = 1;\n',
        [maskerModule('pipeline/usesOwn.ts')]: "export { own } from './own.ts';\n",
        'services/core/src/loader.ts': "import { createRequire } from 'node:module';\nexport const loader = createRequire;\n",
    };
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'boundaries-loaders-')));
    try {
        for (const [file, text] of Object.entries(modules)) {
            mkdirSync(join(dir, dirname(file)), { recursive: true });
            writeFileSync(join(dir, file), text);
        }
        const { doNotFollow, tsPreCompilationDeps, enhancedResolveOptions, detectProcessBuiltinModuleCalls } = config.options;
        const { output } = await cruise(['services', 'packages'], {
            baseDir: dir, validate: true, ruleSet: { forbidden: rules as Rule[] }, doNotFollow, tsPreCompilationDeps, enhancedResolveOptions,
            detectProcessBuiltinModuleCalls,
        });
        assert.ok(typeof output !== 'string', 'a cruise result, not a report');
        const refused = output.summary.violations.map((v) => [v.rule.name, v.from, v.to, (v.via ?? []).map((d) => d.name).join(' -> ')]).sort();
        assert.deepEqual(refused, EXPECTED_LOADER_REFUSALS);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
/** What the sandbox's three rules refuse, and nothing else: Node's ordinary modules, the masker's own, and the core's loader pass. */
const EXPECTED_LOADER_REFUSALS: string[][] = [
    ['judgment-builtins-in-the-judgment-alone', 'packages/relay/src/spawns.ts', 'child_process', ''],
    ['judgment-builtins-in-the-judgment-alone', 'services/masker/src/spawns.ts', 'child_process', ''],
    ['masker-imports-nothing-unresolved', 'services/masker/src/missingPackage.ts', 'not-installed-db', ''],
    ['masker-loads-no-module-by-name', 'services/masker/src/bridgedVm.ts', 'vm', 'packages/relay/src/vm.ts -> vm'],
    ['masker-loads-no-module-by-name', 'services/masker/src/inspects.ts', 'inspector', 'inspector'],
    ['masker-loads-no-module-by-name', 'services/masker/src/sqlite.test.ts', 'node:sqlite', 'node:sqlite'],
    ['masker-loads-no-module-by-name', 'services/masker/src/viaBuiltinCall.ts', 'module', 'module'],
    ['masker-loads-no-module-by-name', 'services/masker/src/viaCreateRequire.ts', 'module', 'module'],
    ['masker-loads-no-module-by-name', 'services/masker/src/workers.ts', 'worker_threads', 'worker_threads'],
    ['masker-reaches-no-package', 'services/masker/src/bridgedPackage.ts', 'node_modules/somedb/index.js', 'packages/relay/src/wrapped.ts -> node_modules/somedb/index.js'],
    ['masker-reaches-no-package', 'services/masker/src/directPackage.ts', 'node_modules/somedb/index.js', 'node_modules/somedb/index.js'],
];

test('a service\'s product code reaches, outside the repository, only what its list names: the clauses of the core\'s rule and the masker\'s', () => {
    const core = config.forbidden.find((r) => r.name === 'core-reaches-only-what-it-lists');
    const masker = config.forbidden.find((r) => r.name === 'masker-reaches-only-what-it-lists');
    assert.ok(core && masker);
    for (const rule of [core, masker]) {
        assert.equal(rule.severity, 'error', rule.name);
        assert.equal((rule.to as { reachable?: unknown }).reachable, true, `${rule.name} follows the imports through any module between`);
    }
    const from = 'services/core/src/repositories/enclaveWraps.ts';
    // Refused: Node's modules that load code by a name, load native code or start a process, whatever their spelling --
    // node:test's run and node:sqlite's loadExtension among them --, a package not declared, a specifier that resolves to
    // nothing, a data: URL; and near misses of what is listed.
    for (const to of ['module', 'node:module', 'vm', 'node:vm', 'worker_threads', 'inspector', 'node:inspector/promises', 'repl', 'cluster', 'node:wasi',
        'node:test', 'node:sqlite', 'node:sea', 'os', 'node:stream/web', 'node_modules/watskeburt/dist/main.js', 'node_modules/rechoir/index.js',
        'node_modules/zodiac/index.js', 'node_modules/postgres-extra/index.js', 'not-installed-db', 'data:text/javascript,export default 1', 'https://example.invalid/x.js',
        'cryptography', 'node:crypto/x']) {
        assert.ok(forbids(core, from, to), `${core.name}: ${to} is refused`);
    }
    // Listed: the builtins the core runs with, by either name; every package package.json declares, installed at the top or
    // nested; and the repository's own modules, which are other rules'.
    const declared = Object.keys((JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8')) as { dependencies: Record<string, string> }).dependencies);
    assert.deepEqual(declared.sort(), ['drizzle-orm', 'jose', 'oidc-client-ts', 'postgres', 'zod']);
    // node:child_process and node:stream listed for the common judgment of the starts, which alone imports them (judgment-builtins-in-the-judgment-alone).
    for (const to of ['buffer', 'crypto', 'node:crypto', 'dns', 'node:dns', 'fs', 'http', 'node:http', 'net', 'path', 'child_process', 'node:stream', ...declared.map((p) => `node_modules/${p}/index.js`),
        'packages/db/node_modules/postgres/cjs/src/index.js', 'services/core/src/x.ts', 'packages/db/src/index.ts', 'tools/x.ts']) {
        assert.ok(!forbids(core, from, to), `${core.name}: ${to} is listed`);
    }
    // Not declared as a dependency: a devDependency installed for the tools is refused to the product code.
    for (const to of ['node_modules/dependency-cruiser/src/main/index.mjs', 'node_modules/typescript/lib/typescript.js']) assert.ok(forbids(core, from, to), to);
    // The masker's list, its own: no package, no node:net or node:path, node:fs/promises and node:url.
    const product = 'services/masker/src/pipeline/mask.ts';
    for (const to of ['node:test', 'vm', 'net', 'path', 'dns', 'node:dns', 'node_modules/zod/index.js', 'not-installed-db']) assert.ok(forbids(masker, product, to), `${masker.name}: ${to} is refused`);
    for (const to of ['buffer', 'crypto', 'fs', 'fs/promises', 'node:fs/promises', 'http', 'https', 'node:tls', 'url', 'node:child_process', 'stream', 'services/masker/src/x.ts']) {
        assert.ok(!forbids(masker, product, to), `${masker.name}: ${to} is listed`);
    }
    // The product code alone, as the loader law reads it: the suites and their helpers are not the lists', nor another service's.
    for (const [rule, own] of [[core, 'core'], [masker, 'masker']] as const) {
        for (const source of [`services/${own}/src/x.test.ts`, `services/${own}/src/x.test.mts`, `services/${own}/src/repositories/testing/helper.ts`,
            own === 'core' ? 'services/masker/src/pipeline/mask.ts' : 'services/core/src/x.ts', 'packages/relay/src/x.ts', 'tools/x.ts', `services/${own}ish/src/x.ts`]) {
            assert.ok(!forbids(rule, source, 'node:vm'), `${rule.name}: ${source} is not its product code`);
        }
        assert.ok(forbids(rule, `services/${own}/src/x.ts`, 'node:vm') && forbids(rule, `services/${own}/db/x.ts`, 'node:vm'), `${rule.name}: the product code`);
    }
});

test('a service\'s product code reaches, outside the repository, only what its list names, directly or through a module between, wherever it sits: the rules, run by dependency-cruiser over a sandbox', async () => {
    // @lesson -- loaders refused by name leave the class open: node:vm's runInThisContext, Module._load and a bare registerHooks bring the
    // masker's secret store into the core's process, from the core or from a package it reaches, and node:vm node:crypto into the wrap
    // repository; with those refused by name, node:test's run, an installed package the cruise does not follow and a data: URL still bring
    // it, node:sqlite's loadExtension native code, node:test and a package a process. A list of what may be reached closes the class: each
    // of those is here, refused, and the permission beside them.
    const coreModule = (name: string) => `services/core/src/${name}`;
    const modules: Record<string, string> = {
        // What passes a refusal of loaders by name: node:test's run, node:sqlite, an installed package no package.json declares,
        // a data: URL and a specifier that resolves to nothing.
        [coreModule('runsFiles.ts')]: "import { run } from 'node:test';\nexport const runs = run;\n",
        [coreModule('sqliteExtension.ts')]: "import { DatabaseSync } from 'node:sqlite';\nexport const db = DatabaseSync;\n",
        'node_modules/gitsha/package.json': '{"name":"gitsha","version":"1.0.0","main":"index.js"}\n',
        'node_modules/gitsha/index.js': 'export const sha = () => 0;\n',
        [coreModule('undeclaredPackage.ts')]: "export { sha } from 'gitsha';\n",
        [coreModule('dataUrl.ts')]: "export const m = () => import('data:text/javascript,export default 1');\n",
        [coreModule('missingPackage.ts')]: "export { connect } from 'not-installed-db';\n",
        // The masker's: node:test's run in its product code, and node:net, which its list does not hold.
        'services/masker/src/runsFiles.ts': "import { run } from 'node:test';\nexport const runs = run;\n",
        'services/masker/src/sockets.ts': "import net from 'node:net';\nexport const sockets = net;\n",
        // The permission: a package package.json declares, Node's modules the lists hold, the suites, the masker's own.
        'node_modules/zod/package.json': '{"name":"zod","version":"1.0.0","main":"index.js"}\n',
        'node_modules/zod/index.js': 'export const z = 1;\n',
        [coreModule('declaredPackage.ts')]: "export { z } from 'zod';\n",
        [coreModule('server.ts')]: "import http from 'node:http';\nimport net from 'node:net';\nexport const server = [http, net];\n",
        'services/masker/src/reads.ts': "import { readFile } from 'node:fs/promises';\nimport { fileURLToPath } from 'node:url';\nexport const reads = [readFile, fileURLToPath];\n",
        'services/masker/src/runs.test.ts': "import { run } from 'node:test';\nexport const runs = run;\n",
        // The loaders by name: node:vm, node:module, a builtin call, a worker and a process, directly and through a module between.
        [coreModule('viaVm.ts')]: "import { runInThisContext } from 'node:vm';\nexport const run = runInThisContext;\n",
        [coreModule('viaModuleLoad.ts')]: "import Module from 'node:module';\nexport const load: unknown = (Module as unknown as { _load: unknown })._load;\n",
        [coreModule('viaRegisterHooks.ts')]: "import { registerHooks } from 'node:module';\nexport const hooks = registerHooks;\n",
        [coreModule('viaBuiltinCall.ts')]: "export const vm: unknown = process.getBuiltinModule('node:vm');\n",
        [coreModule('workers.ts')]: "import { Worker } from 'node:worker_threads';\nexport const worker = Worker;\n",
        'packages/relay/src/vm.ts': "import vm from 'node:vm';\nexport const run = vm;\n",
        [coreModule('bridgedVm.ts')]: "export { run } from '../../../packages/relay/src/vm.ts';\n",
        [coreModule('repositories/enclaveWraps.ts')]: "export { digest } from './digestHelper.ts';\n",
        [coreModule('repositories/digestHelper.ts')]: "import { runInThisContext } from 'node:vm';\nexport const digest = runInThisContext;\n",
        'packages/relay/src/spawns.ts': "import { execFileSync } from 'node:child_process';\nexport const run = execFileSync;\n",
        [coreModule('spawns.ts')]: "import { fork } from 'node:child_process';\nexport const start = fork;\n",
        [coreModule('bridgedSpawn.ts')]: "export { run } from '../../../packages/relay/src/spawns.ts';\n",
        // The permission: the core's suites and their helpers, Node's modules that load nothing by name, a package the
        // core does not reach, and the masker, whose own rules these are not.
        [coreModule('bearer/watches.test.ts')]: "import { syncBuiltinESMExports } from 'node:module';\nexport const watch = syncBuiltinESMExports;\n",
        [coreModule('http/server.test.ts')]: "import { spawn } from 'node:child_process';\nexport const serve = spawn;\n",
        [coreModule('repositories/testing/loader.ts')]: "import { createRequire } from 'node:module';\nexport const loader = createRequire;\n",
        [coreModule('hashes.ts')]: "import { createHash } from 'node:crypto';\nexport const hash = createHash;\n",
        'packages/relay/src/unreached.ts': "import vm from 'node:vm';\nexport const unreached = vm;\n",
        'services/masker/src/loader.ts': "import { createRequire } from 'node:module';\nexport const loader = createRequire;\n",
    };
    const names = ['core-reaches-only-what-it-lists', 'masker-reaches-only-what-it-lists', 'judgment-builtins-in-the-judgment-alone'];
    const rules = names.map((n) => config.forbidden.find((r) => r.name === n));
    rules.forEach((r, i) => assert.ok(r, `missing rule: ${names[i]}`));
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'boundaries-core-loaders-')));
    try {
        for (const [file, text] of Object.entries(modules)) {
            mkdirSync(join(dir, dirname(file)), { recursive: true });
            writeFileSync(join(dir, file), text);
        }
        const { doNotFollow, tsPreCompilationDeps, enhancedResolveOptions, detectProcessBuiltinModuleCalls } = config.options;
        const { output } = await cruise(['services', 'packages'], {
            baseDir: dir, validate: true, ruleSet: { forbidden: rules as Rule[] }, doNotFollow, tsPreCompilationDeps, enhancedResolveOptions,
            detectProcessBuiltinModuleCalls,
        });
        assert.ok(typeof output !== 'string', 'a cruise result, not a report');
        const refused = output.summary.violations.map((v) => [v.rule.name, v.from, v.to, (v.via ?? []).map((d) => d.name).join(' -> ')]).sort();
        assert.deepEqual(refused, EXPECTED_LIST_REFUSALS);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
/**
 * What the two lists refuse in the sandbox, and nothing else: each loader and bypass above, and the masker's own loader,
 * which the masker's list refuses too. A declared package, the builtins listed, the suites and a module nothing reaches pass.
 */
const EXPECTED_LIST_REFUSALS: string[][] = [
    ['core-reaches-only-what-it-lists', 'services/core/src/bridgedVm.ts', 'vm', 'packages/relay/src/vm.ts -> vm'],
    // The data: URL resolves to nothing, and the cruise names it without its media type.
    ['core-reaches-only-what-it-lists', 'services/core/src/dataUrl.ts', 'data:export default 1', 'data:export default 1'],
    ['core-reaches-only-what-it-lists', 'services/core/src/missingPackage.ts', 'not-installed-db', 'not-installed-db'],
    ['core-reaches-only-what-it-lists', 'services/core/src/repositories/digestHelper.ts', 'vm', 'vm'],
    ['core-reaches-only-what-it-lists', 'services/core/src/repositories/enclaveWraps.ts', 'vm', 'services/core/src/repositories/digestHelper.ts -> vm'],
    ['core-reaches-only-what-it-lists', 'services/core/src/runsFiles.ts', 'node:test', 'node:test'],
    ['core-reaches-only-what-it-lists', 'services/core/src/sqliteExtension.ts', 'node:sqlite', 'node:sqlite'],
    ['core-reaches-only-what-it-lists', 'services/core/src/undeclaredPackage.ts', 'node_modules/gitsha/index.js', 'node_modules/gitsha/index.js'],
    ['core-reaches-only-what-it-lists', 'services/core/src/viaBuiltinCall.ts', 'vm', 'vm'],
    ['core-reaches-only-what-it-lists', 'services/core/src/viaModuleLoad.ts', 'module', 'module'],
    ['core-reaches-only-what-it-lists', 'services/core/src/viaRegisterHooks.ts', 'module', 'module'],
    ['core-reaches-only-what-it-lists', 'services/core/src/viaVm.ts', 'vm', 'vm'],
    ['core-reaches-only-what-it-lists', 'services/core/src/workers.ts', 'worker_threads', 'worker_threads'],
    ['judgment-builtins-in-the-judgment-alone', 'packages/relay/src/spawns.ts', 'child_process', ''],
    ['judgment-builtins-in-the-judgment-alone', 'services/core/src/spawns.ts', 'child_process', ''],
    ['masker-reaches-only-what-it-lists', 'services/masker/src/loader.ts', 'module', 'module'],
    ['masker-reaches-only-what-it-lists', 'services/masker/src/runsFiles.ts', 'node:test', 'node:test'],
    ['masker-reaches-only-what-it-lists', 'services/masker/src/sockets.ts', 'net', 'net'],
];

// @lesson -- node:stream and node:child_process are the common judgment's alone, the file both services' starts judge their files
// with. Red with another module of either service's product closure importing one, wherever it sits.
test('@lesson each service\'s product code reaches node:child_process and node:stream through the common judgment of the starts alone, wherever a module of its closure sits: the tree read by the gate\'s own cruise; the rule\'s clauses beside it', async () => {
    const rule = config.forbidden.find((r) => r.name === 'judgment-builtins-in-the-judgment-alone');
    assert.ok(rule, 'missing rule: judgment-builtins-in-the-judgment-alone');
    assert.equal(rule.severity, 'error');
    for (const [from, to, refused] of [
        ['services/core/src/process/main.ts', 'node:child_process', true], ['services/masker/src/server/compose.ts', 'stream', true],
        ['packages/anchor/src/index.ts', 'node:stream', true], ['packages/masker-wire/src/settingFiles.ts', 'node:child_process', false],
        ['packages/masker-wire/src/settingFiles.ts', 'node:stream', false], ['services/core/src/x.test.ts', 'node:child_process', false],
        ['services/masker/src/testing/x.ts', 'stream', false], ['services/core/src/x.ts', 'node:stream/web', false], ['apps/cli/src/gb.ts', 'node:child_process', false],
    ] as const) {
        assert.equal(forbids(rule, from, to), refused, `${from} -> ${to}`);
    }
    const graph = await treeCruise(join(import.meta.dirname, '..'));
    const importers = (startsHere: (source: string) => boolean) => {
        const reached = reach(graph, graph.modules.map((m) => m.source).filter(startsHere));
        return graph.modules.filter((m) => reached.has(m.source) && m.dependencies.some((d) => /^(node:)?(child_process|stream)$/.test(d.resolved))).map((m) => m.source).sort();
    };
    const maskerProduct = (source: string) => source.startsWith(MASKER) && !/(\.test\.[cm]?[tj]s$|(^|\/)testing\/)/.test(source);
    assert.deepEqual([importers(isCoreProduct), importers(maskerProduct)], [['packages/masker-wire/src/settingFiles.ts'], ['packages/masker-wire/src/settingFiles.ts']]);
});

/** The tags' package, gbtag/1 as both services read it, and its one rule. */
const GBTAG_RULE = 'gbtag-reaches-nothing-but-crypto-and-fs';
const gbtagModule = (name: string) => `packages/gbtag/src/${name}`;

test('the tags\' package reaches nothing of the repository outside it, and outside the repository Node\'s crypto and fs alone, its suites aside: the clauses of its rule', () => {
    // The two halves of the rule, read as the path evaluator above reads them, and nothing else in either: what both services
    // would reach through the package is walled off, near misses of what it may reach among it.
    const rule = config.forbidden.find((r) => r.name === GBTAG_RULE);
    assert.ok(rule, `missing rule: ${GBTAG_RULE}`);
    assert.equal(rule.severity, 'error');
    assert.deepEqual([Object.keys(rule.to).sort(), Object.keys(rule.from).sort()], [['path', 'pathNot', 'reachable'], ['path', 'pathNot']]);
    assert.equal((rule.to as { reachable?: unknown }).reachable, true, 'it follows the imports through any module between');
    const sources = [gbtagModule('grammar.ts'), gbtagModule('escape.ts'), gbtagModule('unicode.ts'), gbtagModule('index.ts'), gbtagModule('views/later.mts')];
    // A module of either service, of another package or of the tools; Node's other modules, whatever their spelling; any
    // installed package, one under the package's own directory among them; what resolves to nothing.
    const walled = ['services/masker/src/entities.ts', 'services/core/src/ingest/contract.ts', 'packages/masker-wire/src/index.ts',
        'packages/gbtagish/src/x.ts', 'tools/files.ts', 'path', 'node:path', 'node:test', 'module', 'node:vm', 'child_process', 'url',
        'fs/promises', 'node:fs/promises', 'cryptography', 'node:crypto/x', 'node_modules/zod/index.js', 'packages/gbtag/node_modules/x/index.js',
        'zod', 'not-installed', 'data:export default 1'];
    // Its own modules and files, and Node's crypto and fs by either name.
    const open = [gbtagModule('grammar.ts'), gbtagModule('unicodeUnassigned.txt'), 'packages/gbtag/package.json', 'crypto', 'node:crypto', 'fs', 'node:fs'];
    for (const from of sources) {
        for (const to of walled) assert.ok(forbids(rule, from, to), `${from} -> ${to} is refused`);
        for (const to of open) assert.ok(!forbids(rule, from, to), `${from} -> ${to} is open`);
    }
    // Its suites and their helpers are not its product code, nor is a module outside it, the services that reach it among them.
    for (const from of [gbtagModule('escape.test.ts'), gbtagModule('grammar.test.mts'), gbtagModule('testing/strings.ts'), 'services/masker/src/entities.ts',
        'services/core/src/ingest/contract.ts', 'packages/gbtagish/src/x.ts', 'packages/relay/packages/gbtag/x.ts']) {
        assert.ok(!forbids(rule, from, 'node:path'), `${from} is not the package's product code`);
    }
});

test('the tags\' package reaches nothing of the repository outside it, and outside the repository Node\'s crypto and fs alone, directly or through a module between: the rule, run by dependency-cruiser over a sandbox', async () => {
    // The rule alone, as the config holds it, over a sandbox the test writes and removes whatever happens: the masker's
    // vocabulary and the core's contract reached directly, through a module of the package and through a package between;
    // Node's other modules, directly and through a module of the package, a near miss of fs among them; an installed
    // package. And the permission, which it may not refuse: the package's own modules, Node's crypto and fs by either name,
    // a suite of it that reads a file, and the two services reaching the package.
    const vocabulary = 'services/masker/src/entities.ts';
    const contract = 'services/core/src/ingest/contract.ts';
    const relay = 'packages/relay/src/types.ts';
    const modules: Record<string, string> = {
        [vocabulary]: "export const NAME_TYPES = ['PERSON'] as const;\n",
        [contract]: 'export const ENTITY_ANCHOR = /^x$/;\n',
        [relay]: "export { NAME_TYPES } from '../../../services/masker/src/entities.ts';\n",
        [gbtagModule('directMasker.ts')]: "export { NAME_TYPES } from '../../../services/masker/src/entities.ts';\n",
        [gbtagModule('directCore.ts')]: "export { ENTITY_ANCHOR } from '../../../services/core/src/ingest/contract.ts';\n",
        [gbtagModule('throughOwn.ts')]: "export { NAME_TYPES } from './directMasker.ts';\n",
        [gbtagModule('throughPackage.ts')]: "export { NAME_TYPES } from '../../relay/src/types.ts';\n",
        [gbtagModule('paths.ts')]: "import { join } from 'node:path';\nexport const paths = join;\n",
        [gbtagModule('throughPaths.ts')]: "export { paths } from './paths.ts';\n",
        [gbtagModule('promises.ts')]: "import { readFile } from 'node:fs/promises';\nexport const reads = readFile;\n",
        'node_modules/zod/package.json': '{"name":"zod","version":"1.0.0","main":"index.js"}\n',
        'node_modules/zod/index.js': 'export const z = 1;\n',
        [gbtagModule('package.ts')]: "export { z } from 'zod';\n",
        // The permission.
        [gbtagModule('hashes.ts')]: "import { createHash } from 'node:crypto';\nimport crypto from 'crypto';\nexport const hashes = [createHash, crypto];\n",
        [gbtagModule('reads.ts')]: "import { readFileSync } from 'node:fs';\nimport fs from 'fs';\nexport const reads = [readFileSync, fs];\n",
        [gbtagModule('index.ts')]: "export { hashes } from './hashes.ts';\nexport { reads } from './reads.ts';\n",
        [gbtagModule('reads.test.ts')]: "import { test } from 'node:test';\nimport { readFileSync } from 'node:fs';\nimport { join } from 'node:path';\n"
            + "export const suite = [test, () => readFileSync(join(import.meta.dirname, 'x.txt'), 'utf8')];\n",
        'services/masker/src/usesTags.ts': "export { hashes } from '../../../packages/gbtag/src/index.ts';\n",
        'services/core/src/usesTags.ts': "export { reads } from '../../../packages/gbtag/src/index.ts';\n",
    };
    const rule = config.forbidden.find((r) => r.name === GBTAG_RULE);
    assert.ok(rule, `missing rule: ${GBTAG_RULE}`);
    // Resolved first, as the sandboxes above are: on macOS the temporary directory is reached through a link.
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'boundaries-gbtag-')));
    try {
        for (const [file, text] of Object.entries(modules)) {
            mkdirSync(join(dir, dirname(file)), { recursive: true });
            writeFileSync(join(dir, file), text);
        }
        const { doNotFollow, tsPreCompilationDeps, enhancedResolveOptions } = config.options;
        const { output } = await cruise(['services', 'packages'], {
            baseDir: dir, validate: true, ruleSet: { forbidden: [rule] }, doNotFollow, tsPreCompilationDeps, enhancedResolveOptions,
        });
        assert.ok(typeof output !== 'string', 'a cruise result, not a report');
        const refused = output.summary.violations.map((v) => [v.rule.name, v.from, v.to, (v.via ?? []).map((d) => d.name).join(' -> ')]).sort();
        assert.deepEqual(refused, [
            [GBTAG_RULE, gbtagModule('directCore.ts'), contract, contract],
            [GBTAG_RULE, gbtagModule('directMasker.ts'), vocabulary, vocabulary],
            [GBTAG_RULE, gbtagModule('package.ts'), 'node_modules/zod/index.js', 'node_modules/zod/index.js'],
            [GBTAG_RULE, gbtagModule('paths.ts'), 'path', 'path'],
            [GBTAG_RULE, gbtagModule('promises.ts'), 'fs/promises', 'fs/promises'],
            [GBTAG_RULE, gbtagModule('throughOwn.ts'), vocabulary, `${gbtagModule('directMasker.ts')} -> ${vocabulary}`],
            [GBTAG_RULE, gbtagModule('throughPackage.ts'), relay, relay],
            [GBTAG_RULE, gbtagModule('throughPackage.ts'), vocabulary, `${relay} -> ${vocabulary}`],
            [GBTAG_RULE, gbtagModule('throughPaths.ts'), 'path', `${gbtagModule('paths.ts')} -> path`],
        ]);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

const GBTAG_SERVICES_RULE = 'gbtag-reaches-no-service';

test('no module of the tags\' package, its suites and their helpers included, reaches a service, directly or through a module between: the clauses of its rule, and the rule run by dependency-cruiser over a sandbox', async () => {
    const rule = config.forbidden.find((r) => r.name === GBTAG_SERVICES_RULE);
    assert.ok(rule, `missing rule: ${GBTAG_SERVICES_RULE}`);
    assert.equal(rule.severity, 'error');
    assert.deepEqual([Object.keys(rule.to).sort(), Object.keys(rule.from).sort()], [['path', 'reachable'], ['path']]);
    assert.equal((rule.to as { reachable?: unknown }).reachable, true, 'it follows the imports through any module between');
    for (const from of [gbtagModule('escape.test.ts'), gbtagModule('grammar.ts'), gbtagModule('testing/strings.ts')]) {
        for (const to of ['services/core/src/ingest/contract.ts', 'services/masker/src/entities.ts']) assert.ok(forbids(rule, from, to), `${from} -> ${to} is refused`);
        for (const to of [gbtagModule('grammar.ts'), 'node:test', 'node:fs', 'packages/masker-wire/src/index.ts']) assert.ok(!forbids(rule, from, to), `${from} -> ${to} is open`);
    }
    for (const from of ['services/core/src/ingest/contract.ts', 'packages/gbtagish/src/x.ts']) assert.ok(!forbids(rule, from, 'services/masker/src/entities.ts'), `${from} is no module of the package`);
    // Over a sandbox: a suite that imports the core's contract, a helper that hands the masker's vocabulary on, a suite through
    // the helper; and the permission, a suite that reads the contract as text and a service that reaches the package.
    const contract = 'services/core/src/ingest/contract.ts';
    const vocabulary = 'services/masker/src/entities.ts';
    const modules: Record<string, string> = {
        [contract]: 'export const ENTITY_ANCHOR = /^x$/;\n',
        [vocabulary]: "export const NAME_TYPES = ['PERSON'] as const;\n",
        [gbtagModule('importsCore.test.ts')]: "import { ENTITY_ANCHOR } from '../../../services/core/src/ingest/contract.ts';\nexport const suite = ENTITY_ANCHOR;\n",
        [gbtagModule('testing/relay.ts')]: "export { NAME_TYPES } from '../../../../services/masker/src/entities.ts';\n",
        [gbtagModule('throughRelay.test.ts')]: "import { NAME_TYPES } from './testing/relay.ts';\nexport const suite = NAME_TYPES;\n",
        [gbtagModule('readsAsText.test.ts')]: "import { readFileSync } from 'node:fs';\nimport { join } from 'node:path';\n"
            + "export const suite = () => readFileSync(join(import.meta.dirname, '../../../services/core/src/ingest/contract.ts'), 'utf8');\n",
        [gbtagModule('index.ts')]: 'export const TAGS = 1;\n',
        'services/core/src/usesTags.ts': "export { TAGS } from '../../../packages/gbtag/src/index.ts';\n",
    };
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'boundaries-gbtag-services-')));
    try {
        for (const [file, text] of Object.entries(modules)) {
            mkdirSync(join(dir, dirname(file)), { recursive: true });
            writeFileSync(join(dir, file), text);
        }
        const { doNotFollow, tsPreCompilationDeps, enhancedResolveOptions } = config.options;
        const { output } = await cruise(['services', 'packages'], {
            baseDir: dir, validate: true, ruleSet: { forbidden: [rule] }, doNotFollow, tsPreCompilationDeps, enhancedResolveOptions,
        });
        assert.ok(typeof output !== 'string', 'a cruise result, not a report');
        const refused = output.summary.violations.map((v) => [v.rule.name, v.from, v.to, (v.via ?? []).map((d) => d.name).join(' -> ')]).sort();
        assert.deepEqual(refused, [
            [GBTAG_SERVICES_RULE, gbtagModule('importsCore.test.ts'), contract, contract],
            [GBTAG_SERVICES_RULE, gbtagModule('testing/relay.ts'), vocabulary, vocabulary],
            [GBTAG_SERVICES_RULE, gbtagModule('throughRelay.test.ts'), vocabulary, `${gbtagModule('testing/relay.ts')} -> ${vocabulary}`],
        ]);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('the masker\'s closure holds what it reaches through any module between, from its suites too, wherever it sits, and names Node\'s modules, packages and what did not resolve apart: the closure, over a sandbox cruised with the tree\'s configuration', async () => {
    // The closure the law reads and the real model's job in CI reads a change against (tools/boundaries/maskerClosure.ts). A relay
    // outside the masker passes a law that reads services/masker/ alone: here a module of packages/ the masker reaches through
    // another, one only a suite reaches, and two that nothing of the masker reaches, one of them reaching a module the masker reaches.
    const repo = join(import.meta.dirname, '..');
    const modules: Record<string, string> = {
        [maskerModule('mask.ts')]: "import { relay } from '../../../packages/relay/src/one.ts';\nimport { createHash } from 'node:crypto';\nexport const mask = [relay, createHash];\n",
        'packages/relay/src/one.ts': "export { two as relay } from './two.ts';\n",
        'packages/relay/src/two.ts': 'export const two = 2;\n',
        [maskerModule('mask.test.ts')]: "import { helper } from '../../../tools/helper.ts';\nexport const suite = helper;\n",
        'tools/helper.ts': "import { join } from 'node:path';\nexport const helper = join;\n",
        [maskerModule('wraps.ts')]: "export { connect } from 'somedb';\nexport { gone } from 'not-installed-db';\n",
        'node_modules/somedb/package.json': '{"name":"somedb","version":"1.0.0","main":"index.js"}\n',
        'node_modules/somedb/index.js': 'export const connect = () => 0;\n',
        'packages/unreached/src/alone.ts': 'export const alone = 1;\n',
        'services/core/src/reachesTwo.ts': "export { two } from '../../../packages/relay/src/two.ts';\n",
    };
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'boundaries-closure-')));
    try {
        for (const [file, text] of Object.entries(modules)) {
            mkdirSync(join(dir, dirname(file)), { recursive: true });
            writeFileSync(join(dir, file), text);
        }
        mkdirSync(join(dir, 'apps'));
        for (const file of ['.dependency-cruiser.cjs', 'tsconfig.json']) copyFileSync(join(repo, file), join(dir, file));
        assert.deepEqual(await maskerClosure(dir), {
            modules: ['packages/relay/src/one.ts', 'packages/relay/src/two.ts',
                maskerModule('mask.test.ts'), maskerModule('mask.ts'), maskerModule('wraps.ts'), 'tools/helper.ts'],
            builtins: ['crypto', 'path'],
            packages: ['node_modules/somedb/index.js'],
            unresolved: ['not-installed-db'],
        });
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('on the tree, the masker\'s closure holds each of its modules, reaches no package and nothing unresolved, and its command line prints its modules one a line', async () => {
    const repo = join(import.meta.dirname, '..');
    const closure = await maskerClosure(repo);
    // Every module of the masker is where the closure starts, so each is in it, and nothing else under services/masker/.
    const own = repoFiles(repo).filter((f) => f.startsWith(MASKER) && f.endsWith('.ts'));
    assert.ok(own.length > 50, `${own.length} modules of the masker`);
    assert.deepEqual(closure.modules.filter((m) => m.startsWith(MASKER)), own);
    assert.deepEqual([closure.packages, closure.unresolved], [[], []], 'gate 2 refuses both to the masker');
    // The permission's anchor: the masker hashes with Node's own crypto, which the closure names apart.
    assert.ok(closure.builtins.includes('crypto'), closure.builtins.join(' '));
    assert.deepEqual(closure.modules.filter((m) => closure.builtins.includes(m) || m.includes('node_modules')), []);
    assert.deepEqual([...closure.modules].sort(), closure.modules, 'sorted');
    const printed = ranToItsEnd([join(repo, 'tools', 'boundaries', 'maskerClosure.ts')], { cwd: tmpdir(), env: process.env });
    assert.equal(printed.status, 0, printed.stderr);
    assert.equal(printed.stdout, closure.modules.map((m) => `${m}\n`).join(''), 'from any working directory');
});

/** Each module of `modules`, read from disk under `repo`, that loads by a spelling hiddenLoads reads, with what it holds. */
function loadsByName(repo: string, modules: readonly string[]): Record<string, string[]> {
    return Object.fromEntries(modules.map((m) => [m, hiddenLoads(m, readFileSync(join(repo, m), 'utf8'))]).filter(([, found]) => found.length > 0));
}

/**
 * The core's loader law: each module the core's product code reaches, wherever it sits, that loads by a name the cruise
 * cannot follow -- the core's closure read as the masker's is, by the same walk (tools/boundaries/maskerClosure.ts).
 */
async function coreLoadsByName(repo: string): Promise<Record<string, string[]>> {
    return loadsByName(repo, (await coreClosure(repo)).modules);
}

test('@lesson no module in the masker\'s closure loads code or a native module by a spelling the cruise cannot follow, each form read by its own case', async () => {
    // A computed import(), getBuiltinModule in any spelling, createRequire, require, module.register, process.dlopen and process.binding,
    // import.meta.resolve, eval, Function and a call through .constructor load what no static gate can follow. None is used in the
    // masker's closure: a need for one is a change of this law.
    // @lesson -- a named import of getBuiltinModule, and a relay's import(name) in a module OUTSIDE the masker that only hands an import
    // on, pass a law that reads the directory: the law reads the closure (the sandbox below runs both end to end).
    for (const [text, hidden] of [
        // getBuiltinModule in every ordinary spelling: a named import, aliased, destructured from process or
        // globalThis.process, read by dot or by bracket, called -- with a literal argument or without. The masker imports
        // node:crypto directly and needs none of these.
        ["import { getBuiltinModule } from 'node:process';\nexport const m = getBuiltinModule('node:module');", ['getBuiltinModule']],
        ["import { getBuiltinModule as g } from 'node:process';\nexport const m = g('node:sqlite');", ['getBuiltinModule']],
        ['export const m = (p: typeof process) => { const { getBuiltinModule } = p; return getBuiltinModule("node:module"); };', ['getBuiltinModule']],
        ["export const m = process.getBuiltinModule('node:module');", ['getBuiltinModule']],
        ['export const m = globalThis.process.getBuiltinModule("node:vm");', ['getBuiltinModule']],
        ['export const m = (n: string) => process.getBuiltinModule(n);', ['getBuiltinModule']],
        // The require a node:module handle hands back, however it is reached.
        ["import { createRequire } from 'node:module';\nexport const r = createRequire(import.meta.url);", ['createRequire']],
        ['export const r = (m: { createRequire: (u: string) => unknown }) => m.createRequire(import.meta.url);', ['createRequire']],
        ['export const x = (req: (s: string) => unknown) => req("postgres");\nexport const y = () => require("postgres");', ['require']],
        ['export const x = (mod: { require: (s: string) => unknown }) => mod.require("postgres");', ['require']],
        // A module loader hook, a native load off the global process, a specifier resolved for a load.
        ['export const h = (m: { register: (s: string) => void }) => m.register("./hook.ts");', ['module.register']],
        ['export const h = (m: { registerHooks: (o: unknown) => void }) => m.registerHooks({});', ['module.register']],
        ['export const n = () => process.dlopen({ exports: {} }, "./addon.node");', ['process.dlopen']],
        ['export const n = (s: string) => process.binding(s);', ['process.binding']],
        ['export const n = (s: string) => process._linkedBinding(s);', ['process.binding']],
        ['export const u = (s: string) => import.meta.resolve(s);', ['import.meta.resolve']],
        // A computed import, the relay's included; eval, Function, a constructor call, a computed global member.
        ["export const a = () => import('post' + 'gres');", ["import('post' + 'gres')"]],
        ['export const a = (n: string) => import(n);', ['import(n)']],
        ['export const a = (n: string) => import(`${n}`);', ['import(`${n}`)']],
        ["export const a = () => globalThis.eval('1');", ['eval']],
        ["export const a = () => (0, eval)('1');", ['eval']],
        ["export const a = () => Reflect.construct(Function, ['return 1']);", ['Function']],
        ["export const a = () => (async () => 0).constructor('return 1');", ["(async () => 0).constructor('return 1')"]],
        ["export const a = (n: string) => globalThis[n as 'x'];", ["globalThis[n as 'x']"]],
        ["export const a = () => globalThis['eval'];", ["globalThis['eval']"]],
        ["export const a = () => process['getBuiltinModule']('node:module');", ["process['getBuiltinModule']"]],
        // Another program put in this process's place, a CommonJS module object's own loaders, a loader's key read through a
        // cast, or on any object.
        ['export const n = (f: string) => process.execve!(f, [], process.env);', ['process.execve']],
        ["export const l = (m: { constructor: { _load: (s: string) => unknown } }) => m.constructor._load('node:vm');", ['Module._load']],
        ["export const c = (m: { _compile: (s: string, f: string) => void }) => m._compile('0', 'x.js');", ['Module._compile']],
        ["export const r = (m: { _resolveFilename: (s: string) => string }) => m._resolveFilename('x');", ['Module._resolveFilename']],
        ["export const m = (process as unknown as Record<string, (s: string) => unknown>)['getBuiltinModule']('node:vm');",
            ["(process as unknown as Record<string, (s: string) => unknown>)['getBuiltinModule']"]],
        ["export const e = (globalThis as unknown as Record<string, (s: string) => unknown>)['eval']('1');",
            ["(globalThis as unknown as Record<string, (s: string) => unknown>)['eval']"]],
        ["export const b = (p: Record<string, (s: string) => unknown>) => p['binding']('spawn_sync');", ["p['binding']"]],
        ['export const g = (n: string) => (globalThis as unknown as Record<string, unknown>)[n];', ['(globalThis as unknown as Record<string, unknown>)[n]']],
        // Two forms at once come back sorted and de-duplicated, so a module with several is one failure with every one named.
        ["import { getBuiltinModule } from 'node:process';\nexport const r = getBuiltinModule('node:module').createRequire(import.meta.url);", ['createRequire', 'getBuiltinModule']],
        // The permission: a dynamic import of one string, Node's modules by a normal import, the benign reads of process
        // and import.meta, a word in a string or a comment. The masker's honest spellings, which must stay green.
        ["export const a = () => import('./x.ts');", []],
        ['export const a = () => import(`./x.ts`);', []],
        ["import { createHash } from 'node:crypto';\nexport const h = createHash('sha256');", []],
        ['export const p = [process.argv, process.env.HOME, process.stderr];', []],
        ['export const u = [import.meta.url, import.meta.dirname, import.meta.filename];', []],
        ["export const evaluate = 'eval'; // not eval( but a word", []],
        ["export const register = 1; export const binding = 2; // our own names, not a method call", []],
        ["export const k = (o: Record<string, number>, n: string) => [o['count'], o[n]];", []],
    ] as const) {
        assert.deepEqual(hiddenLoads('x.ts', text), [...hidden], `the law's own reading of ${JSON.stringify(text)}`);
    }
    // Every module the masker reaches, through any module between, wherever it sits, read from disk: none loads by name.
    const repo = join(import.meta.dirname, '..');
    const { modules } = await maskerClosure(repo);
    const own = modules.filter((f) => f.startsWith(MASKER));
    assert.ok(own.length > 50, `${own.length} modules of the masker`);
    assert.deepEqual(modules.filter((f) => /\.(js|cjs|mjs|jsx|tsx|cts|mts)$/.test(f)), [], 'TypeScript alone');
    assert.deepEqual(loadsByName(repo, modules), {});
});

test('@lesson the law reads process destructured and process reached through the global object, and a read of .constructor that escapes; what reads no loader stays green', () => {
    // @lesson -- a law that reads process.binding's dot form misses its destructuring and a computed member of process reached through
    // the global object; and a read of .constructor called later, under an alias, builds an import of jose a check of imports alone
    // (tools/clients/joseImports.ts) passes. Every form at once, so a reading that misses several names each one.
    const forms: ReadonlyArray<readonly [string, readonly string[]]> = [
        // process destructured, under its own name, renamed, reached through the global object or a cast, nested, assigned, a default.
        ["const { binding } = process;\nexport const b = binding('spawn_sync');", ['process.binding']],
        ['export const { dlopen } = process;', ['process.dlopen']],
        ['export const { _linkedBinding: linked } = process;', ['process.binding']],
        ['export const { execve } = process;', ['process.execve']],
        ['export const { binding } = globalThis.process;', ['process.binding']],
        ["export const { binding } = globalThis['process'];", ['process.binding']],
        ['export const { dlopen } = (process as unknown as { dlopen: () => void });', ['process.dlopen']],
        ['export const { process: { binding } } = globalThis;', ['process.binding']],
        ['let binding: unknown;\n({ binding } = process);\nexport { binding };', ['process.binding']],
        ['export function f({ dlopen } = process) { return dlopen; }', ['process.dlopen']],
        ['export const f = (k: string) => { const { [k]: loaded } = process as unknown as Record<string, unknown>; return loaded; };',
            ['{ [k]: loaded } = process as unknown as Record<string, unknown>']],
        // A member of process reached through the global object, by a name decided at run time.
        ["export const f = (k: string) => globalThis.process[k as 'env'];", ["globalThis.process[k as 'env']"]],
        ["export const f = (k: string) => globalThis['process'][k as 'env'];", ["globalThis['process'][k as 'env']"]],
        // .constructor read and then called elsewhere -- the alias of the lesson above --, constructed, called through call(), by
        // bracket, destructured, in parentheses, handed to Reflect.
        ["const C = (() => 0).constructor;\nexport const m = C('return import(\"jose\")');", ['(() => 0).constructor']],
        ["export const m = new ((() => 0).constructor as FunctionConstructor)('return 1');", ['(() => 0).constructor']],
        ["export const m = (() => 0).constructor.call(null, 'return 1');", ['(() => 0).constructor']],
        ["export const m = (() => 0)['constructor']('return 1');", ["(() => 0)['constructor']('return 1')"]],
        ["export const m = new (() => 0).constructor('return 1');", ["new (() => 0).constructor('return 1')"]],
        ['export const { constructor: C } = (() => 0);', ['{ constructor: C } = (() => 0)']],
        ["export const m = ((() => 0).constructor)('return 1');", ['(() => 0).constructor']],
        ["export const m = Reflect.apply((() => 0).constructor, null, ['return 1']);", ['(() => 0).constructor']],
        // The permission: what reads no loader. The core's own destructuring of a member named binding off a request
        // (services/core/src/session/mint.ts); a member of that name read under another; process's benign members, destructured and
        // by a literal key; a member declared by such a name, a type's member, a class's constructor; a constructor compared or named.
        ['const { signal, binding } = request;', []],
        ['const binding = operation.keyBinding;\nconst { keyBinding: bound } = operation;', []],
        ["const { env, argv } = process;\nconst { env: e } = globalThis.process;\nexport const p = [process['env'], globalThis.process.env.HOME, globalThis['process'].argv];", []],
        ['export const o = { binding: 2, dlopen: 3 };\ntype T = { binding: string; constructor: unknown };\nexport class A { constructor(readonly x: number) {} }', []],
        ["export const plain = (x: object) => x.constructor === Object || x.constructor.name === 'Object' || typeof x.constructor === 'function';", []],
    ];
    assert.deepEqual(forms.map(([text]) => [text, hiddenLoads('x.ts', text)]), forms.map(([text, hidden]) => [text, [...hidden]]));
});

test('@lesson the law reads a loader imported or re-exported by name from process, process and the global object held by a comma, a logical or a conditional expression or read off the global object itself; and a lawful read of .constructor through parentheses and casts stays green', () => {
    // A named import is the module system's own destructuring of process, and the clients' check (tools/clients/joseImports.ts), which
    // reads their roots with this law, refuses node:process nowhere. A comma's right side, a branch of ?? || && and ?:, and the global
    // object read off itself hold process or the global object without naming it. A lawful read of .constructor -- compared, its name
    // read -- stays lawful through parentheses or a cast. Every form at once, so a reading that misses several names each one.
    const forms: ReadonlyArray<readonly [string, readonly string[]]> = [
        // A loader imported by name from process, renamed, by a string's name; re-exported by name, renamed, or every member at once.
        ["import { binding } from 'node:process';\nexport const b = binding('spawn_sync');", ['process.binding']],
        ["import { dlopen } from 'node:process';\nexport const d = dlopen;", ['process.dlopen']],
        ["import { _linkedBinding as l } from 'process';\nexport const x = l;", ['process.binding']],
        ["import { execve } from 'node:process';\nexport const e = execve;", ['process.execve']],
        ["import { 'dlopen' as d } from 'node:process';\nexport const x = d;", ['process.dlopen']],
        ["export { dlopen } from 'node:process';", ['process.dlopen']],
        ["export { binding as b } from 'process';", ['process.binding']],
        ["export * from 'node:process';", ["export * from 'node:process';"]],
        ["export * as p from 'process';", ["export * as p from 'process';"]],
        // process held by a comma's right side, by each branch of a logical or a conditional expression, destructured or read by a
        // name decided at run time; the global object likewise, and read off itself.
        ['export const { binding } = (0, process);', ['process.binding']],
        ['export const { dlopen } = process ?? {};', ['process.dlopen']],
        ['export const { dlopen } = ({} as never) || process;', ['process.dlopen']],
        ['declare const c: boolean;\nexport const { execve } = c && process;', ['process.execve']],
        ['declare const c: boolean;\nexport const { dlopen } = c ? {} : process;', ['process.dlopen']],
        ["export const f = (k: string) => (0, process)[k as 'env'];", ["(0, process)[k as 'env']"]],
        ["export const f = (k: string) => (0, globalThis)[k as 'eval'];", ["(0, globalThis)[k as 'eval']"]],
        ["export const f = (k: string) => (globalThis.self ?? global)[k as 'eval'];", ["(globalThis.self ?? global)[k as 'eval']"]],
        ['export const { binding } = globalThis.globalThis.process;', ['process.binding']],
        ["export const { binding } = globalThis['global'].process;", ['process.binding']],
        ["export const f = (k: string) => globalThis.globalThis[k as 'eval'];", ["globalThis.globalThis[k as 'eval']"]],
        ['export const { process: { dlopen } } = globalThis.global;', ['process.dlopen']],
        // A read of .constructor that escapes stays refused through the same wrappers: called, an operand of instanceof, a switch's
        // discriminant, a call's argument -- none of them a comparison of the law's.
        ["export const m = ((() => 0).constructor as FunctionConstructor)('return 1');", ['(() => 0).constructor']],
        ['export const i = (a: object, b: object) => a instanceof (b.constructor as never);', ['b.constructor']],
        ['export const s = (x: object) => { switch (x.constructor) { case Object: return 1; default: return 0; } };', ['x.constructor']],
        ['export const o = (x: object) => Object.is(x.constructor, Object);', ['x.constructor']],
        // The permission: lawful reads of .constructor through parentheses, a cast, a satisfies or a non-null assertion -- its name, a
        // comparison of ===, !==, == or !=, a typeof --; a benign member of process imported by name, or through ??; a member named
        // binding imported from a module of ours, or destructured off another object through a comma or ??.
        ['export class E extends Error { constructor() { super(); this.name = (this.constructor as { name: string }).name; } }', []],
        ['export const plain = (x: object) => (x.constructor) === Object;', []],
        ['export const plain = (x: object) => (x.constructor as unknown) !== Object;', []],
        ['export const plain = (x: object) => (x.constructor satisfies unknown) == Object || (x.constructor)! != Object;', []],
        ["export const plain = (x: object) => typeof (x.constructor as unknown) === 'function' && (x.constructor)!.name === 'Object';", []],
        ["import { argv, env } from 'node:process';\nexport const a = [argv, env.HOME];", []],
        ['export const { env } = process ?? {};', []],
        ["import { binding } from './binding.ts';\nexport const b = binding;", []],
        ['declare const request: { binding: string };\nexport const { binding } = (0, request) ?? {};', []],
        // A loader's type alone, imported or re-exported: no value of it is loaded, and these rows hold that exemption.
        ["import type { dlopen } from 'node:process';\nexport type D = typeof dlopen;", []],
        ["import { type dlopen } from 'node:process';\nexport type D = typeof dlopen;", []],
        ["export type { dlopen } from 'node:process';", []],
    ];
    assert.deepEqual(forms.map(([text]) => [text, hiddenLoads('x.ts', text)]), forms.map(([text, hidden]) => [text, [...hidden]]));
});

test('the law reads the masker\'s closure and refuses two bypasses, each by name -- a loader\'s named import in the masker, a relay outside it --: run over a sandbox the test writes', async () => {
    // Two bypasses, as the suite's own fixtures, never live under services/ or packages/: the named import of getBuiltinModule in a
    // masker module, and the relay -- a module outside the masker that only hands an import on, which the masker imports and calls.
    // With the closure computed by the tree's own configuration and hiddenLoads reading each module of it, the named import is refused
    // in the masker and the relay where it sits, for the closure reaches it; a scan of the masker's directory alone sees the first, never
    // the relay.
    const repo = join(import.meta.dirname, '..');
    const named = maskerModule('namedImport.ts');
    const relay = 'packages/name-relay/one.ts';
    const entry = maskerModule('relayEntry.ts');
    const modules: Record<string, string> = {
        [named]: "import { getBuiltinModule } from 'node:process';\n"
            + 'export const loader = getBuiltinModule(\'node:module\').createRequire(import.meta.url);\n'
            + "export const driver: unknown = loader('postgres');\n",
        [relay]: 'export const load = (name: string): Promise<unknown> => import(name);\n',
        [entry]: "import { load } from '../../../packages/name-relay/one.ts';\nexport const child = load('node:child_process');\n",
        // The permission, in the same sandbox: the masker's honest modules, read and found clean.
        [maskerModule('honest.ts')]: "import { createHash } from 'node:crypto';\nimport { load } from './loads.ts';\nexport const h = [createHash, load];\n",
        [maskerModule('loads.ts')]: "export const load = () => import('./honest.ts');\n",
    };
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'boundaries-name-relay-')));
    try {
        for (const [file, text] of Object.entries(modules)) {
            mkdirSync(join(dir, dirname(file)), { recursive: true });
            writeFileSync(join(dir, file), text);
        }
        mkdirSync(join(dir, 'apps'));
        for (const file of ['.dependency-cruiser.cjs', 'tsconfig.json']) copyFileSync(join(repo, file), join(dir, file));
        const { modules: closure } = await maskerClosure(dir);
        assert.ok(closure.includes(relay), 'the relay, outside the masker, is in the closure');
        assert.deepEqual(loadsByName(dir, closure), {
            [named]: ['createRequire', 'getBuiltinModule'],
            [relay]: ['import(name)'],
        }, 'the named import in the masker and the relay outside it, each refused by name; the honest modules clean');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('@lesson gate 2\'s status is 0 or 1, never the number of violations: a status keeps it modulo 256, and 256 of them would pass', () => {
    // dependency-cruiser's command line exits with its count of violations, which a status keeps modulo 256: 256 of them print and
    // exit 0. The gate runs it through tools/boundaries/cruise.ts, which reads the count in process.
    const repo = join(import.meta.dirname, '..');
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'boundaries-status-')));
    try {
        writeFileSync(join(dir, 'boundaries.cjs'), "module.exports = { forbidden: [{ name: 'no-b', severity: 'error', from: { path: '^src/a/' }, to: { path: '^src/b/' } }] };\n");
        mkdirSync(join(dir, 'src', 'a'), { recursive: true });
        mkdirSync(join(dir, 'src', 'b'), { recursive: true });
        writeFileSync(join(dir, 'src', 'b', 'b.ts'), 'export const b = 1;\n');
        writeFileSync(join(dir, 'src', 'a', 'clean.ts'), 'export const a = 1;\n');
        const gate = () => spawnSync(join(repo, 'tools', 'node'), [join(repo, 'tools', 'boundaries', 'cruise.ts'), '--config', 'boundaries.cjs', '--output-type', 'err', 'src'],
            { cwd: dir, encoding: 'utf8', timeout: 120_000 });
        const clean = gate();
        assert.equal(clean.status, 0, clean.stdout + clean.stderr);
        for (let i = 0; i < 256; i++) writeFileSync(join(dir, 'src', 'a', `a${i}.ts`), "export { b } from '../b/b.ts';\n");
        const many = gate();
        assert.match(many.stdout + many.stderr, /256 dependency violations/);
        assert.equal(many.status, 1, many.stdout.slice(-300));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
    assert.deepEqual([statusOf(0), statusOf(1), statusOf(256), statusOf(512)], [0, 1, 1, 1]);
});

test('the core loads nothing by a name the cruise cannot follow: no computed load in any module its product code reaches, wherever it sits, which core-reaches-no-masker could not see', async () => {
    // @lesson -- red where a module the core reaches loads by a computed import(), createRequire under another name or a Worker on a
    // URL, which core-reaches-no-masker passes, seeing an import alone: the masker's loader law, run over the core.
    // @lesson -- red where the law reads the core's directory alone: a relay in a package the core imports then loads the masker's
    // secret store into the core's process. The law reads the core's closure through every module between, as the masker's law
    // reads the masker's (the sandbox below runs that program).
    const repo = join(import.meta.dirname, '..');
    const { modules } = await coreClosure(repo);
    // Every product module of the core is where the closure starts, of every code extension Node loads, not .ts alone; and the
    // closure goes past the core's directory, into the packages it runs with.
    assert.deepEqual(modules.filter(isCoreProduct), repoFiles(repo).filter(isCoreProduct), 'every product module of the core, and no other of its directory');
    assert.ok(modules.includes('services/core/src/repositories/enclaveWraps.ts') && modules.length > 50, 'the core is read');
    assert.ok(modules.includes('packages/db/src/index.ts') && modules.some((m) => m.startsWith('packages/kernel-authorization/')), 'the packages it runs with are read');
    assert.deepEqual(modules.filter((m) => !m.startsWith(CORE) && !m.startsWith('packages/')), [], 'nothing outside the core and its packages, today');
    // TypeScript alone, as the masker's closure.
    // @lesson -- a CommonJS module holds `module`, whose constructor's _load loads node:vm with the law green.
    assert.deepEqual(modules.filter((f) => /\.(js|cjs|mjs|jsx|tsx|cts|mts)$/.test(f)), [], 'TypeScript alone');
    assert.deepEqual(await coreLoadsByName(repo), {});
});

test('the core\'s loader law reads the core\'s closure and refuses a relay where it sits, outside the core; the core\'s lawful imports pass: run over a sandbox the test writes', async () => {
    // A relay in a package -- a module that only hands an import on -- which a module of the core imports and calls with the URL of
    // the masker's secret store, as the suite's own fixture, never live under services/ or packages/: core-reaches-no-masker sees no
    // import of the masker and the core's directory holds no load by name, both green, but the core's closure reaches the relay and
    // the law refuses it there. The permission beside it: a module of the core, one of a package and an installed package imported
    // statically, Node's crypto, and a dynamic import of one string.
    const repo = join(import.meta.dirname, '..');
    const relay = 'packages/loader-relay/src/load.ts';
    const probe = 'services/core/src/loaderProbe.ts';
    const coreModule = (name: string) => `services/core/src/${name}`;
    const modules: Record<string, string> = {
        [relay]: 'export const load = (name: string): Promise<Record<string, unknown>> => import(name);\n',
        [probe]: "import { load } from '../../../packages/loader-relay/src/load.ts';\n"
            + "export const probe = () => load(new URL('../../masker/src/custody/secretStore.ts', import.meta.url).href);\n",
        'services/masker/src/custody/secretStore.ts': 'export const parseSecrets = (text: string) => text;\n',
        // The permission.
        [coreModule('lawful.ts')]: "import { createHash } from 'node:crypto';\nimport { own } from './own.ts';\nimport { pkg } from '../../../packages/lawful/src/pkg.ts';\n"
            + "import { connect } from 'somedb';\nexport const lawful = [createHash, own, pkg, connect, () => import('./own.ts')];\n",
        [coreModule('own.ts')]: 'export const own = 1;\n',
        'packages/lawful/src/pkg.ts': "export { two as pkg } from './two.ts';\n",
        'packages/lawful/src/two.ts': 'export const two = 2;\n',
        'node_modules/somedb/package.json': '{"name":"somedb","version":"1.0.0","main":"index.js"}\n',
        'node_modules/somedb/index.js': 'export const connect = () => 0;\n',
    };
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'boundaries-loader-relay-')));
    try {
        for (const [file, text] of Object.entries(modules)) {
            mkdirSync(join(dir, dirname(file)), { recursive: true });
            writeFileSync(join(dir, file), text);
        }
        mkdirSync(join(dir, 'apps'));
        for (const file of ['.dependency-cruiser.cjs', 'tsconfig.json']) copyFileSync(join(repo, file), join(dir, file));
        const closure = await coreClosure(dir);
        assert.ok(closure.modules.includes(relay), 'the relay, outside the core, is in its closure');
        assert.ok(['packages/lawful/src/pkg.ts', 'packages/lawful/src/two.ts'].every((m) => closure.modules.includes(m)) && closure.packages.includes('node_modules/somedb/index.js'),
            'the lawful imports are followed: a module of a package, through another, and an installed package');
        assert.ok(!closure.modules.includes('services/masker/src/custody/secretStore.ts'), 'the secret store is reached by no import the cruise can follow');
        // The rule sees no import of the masker, and the directory alone no load by name.
        const rule = config.forbidden.find((r) => r.name === 'core-reaches-no-masker') as Rule;
        const { doNotFollow, tsPreCompilationDeps, enhancedResolveOptions } = config.options;
        const { output } = await cruise(['services', 'packages'], { baseDir: dir, validate: true, ruleSet: { forbidden: [rule] }, doNotFollow, tsPreCompilationDeps, enhancedResolveOptions });
        assert.ok(typeof output !== 'string', 'a cruise result, not a report');
        assert.deepEqual(output.summary.violations, [], 'core-reaches-no-masker passes the relay');
        assert.deepEqual(loadsByName(dir, closure.modules.filter(isCoreProduct)), {}, 'the core\'s directory alone, as the law read it at 6e8d61f, passes the relay');
        // The law: the relay refused by name where it sits, and nothing else -- the probe and the lawful imports clean.
        assert.deepEqual(await coreLoadsByName(dir), { [relay]: ['import(name)'] });
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
