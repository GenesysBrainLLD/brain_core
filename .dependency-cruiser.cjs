/**
 * Service boundaries, enforced in CI. Each is cheap to satisfy while the code is small and expensive to retrofit once violations pile up:
 * that asymmetry is the whole argument for writing a rule before the code it governs.
 *
 * This is the LINT half of the boundary. The other half is in the database and cannot be bypassed by an import: one Postgres schema per
 * service, two roles per service -- its schema's owner and the role it runs as --, no cross-schema GRANT (services/core/db/grants.sql).
 * A lint is worked around with an import; a missing GRANT is not. Neither half is sufficient alone.
 *
 * Run:  ./tools/check-boundaries     (depcruise over services, packages, apps)
 */

// One rule of this file: dependency-cruiser's shape, a reachability rule's too, narrowed to one pattern per clause. An array for `path`
// or `pathNot` is schema-valid and the tool enforces it, but every law of tools/boundaries.test.ts reads them with `new RegExp(...)`,
// where `['a','b']` becomes `/a,b/`, and its `packageRules` selects on `to.path.includes('node_modules')`, false of an array: a `to.path`
// written as a one-element array drops its rule from that selection silently. `BoundaryRule` says so to the compiler.

/** @typedef {(import('dependency-cruiser').IRegularForbiddenRuleType & {
 *   to: { path?: string, pathNot?: string }, from: { path?: string, pathNot?: string },
 * }) | (import('dependency-cruiser').IReachabilityForbiddenRuleType & {
 *   to: { path?: string, pathNot?: string, reachable: boolean }, from: { path?: string, pathNot?: string },
 * })} BoundaryRule */

/**
 * TWO deployables, and only ONE owns a schema: `core`, which owns every table and is not separable -- a count derived from which schema
 * ownerships can be separated, not preferred. Adding an entry to SCHEMA_OWNERS is a schema-ownership decision, not a refactor.
 */
const SCHEMA_OWNERS = ['core'];

/**
 * `masker` is the second deployable and owns NO tables, so it has no role and needs no GRANT: its boundary is
 * enforced by the absence of one, and the rules below keep it so: the first query that appears in it turns CI red.
 */
const SCHEMA_LESS_SERVICES = ['masker'];

// A forbidden npm package as a path, for every package prohibition here (tools/boundaries.test.ts asserts it). Three things hold at once,
// or a prohibition matches nothing while reading like one that works: (1) the RESOLVED path matches, `node_modules/<name>/`, nested too;
// (2) so does the bare specifier of a package not installed; (3) the prohibitions carry no dependencyTypes, the pattern matching no local module:
// `['npm']` means "declared in package.json" and drops `npm-no-pkg` and `unresolved`. `/` or `(/|$)` after a name spares `pg-connection-string`.
/** @param {string} alternation */
const NPM = (alternation) => `((^|/)node_modules/(${alternation})/|^(${alternation})(/|$))`;

/**
 * Node's modules a service's product code may reach, which load no code by a name and start no process -- the core's dns its OAuth fetch of
 * a client's metadata, each address checked --, beside the common judgment's (JUDGMENT_BUILTINS) and package.json's packages; nothing else.
 * @type {Record<string, readonly string[]>}
 */
const PRODUCT_BUILTINS = {
  core: ['buffer', 'crypto', 'dns', 'fs', 'http', 'https', 'net', 'path', 'tls'],
  masker: ['buffer', 'crypto', 'fs', 'fs/promises', 'http', 'https', 'tls', 'url'],
};

/** The common judgment of both services' starts, the files their settings name (packages/masker-wire/src/settingFiles.ts). */
const COMMON_JUDGMENT = 'packages/masker-wire/src/settingFiles.ts';
/**
 * Node's modules the common judgment alone imports, both services reaching them through it alone (judgment-builtins-in-the-judgment-alone):
 * node:stream, the streams the handshake a start makes with itself runs on; node:child_process, the system's ls, which lists a secret's
 * ACL on macOS, whose mode carries none of it.
 */
const JUDGMENT_BUILTINS = ['child_process', 'stream'];

/** package.json's dependencies; none where it cannot be read (a sandbox's copy of this file alone), which refuses every package. */
const DEPENDENCIES = (() => {
  try {
    return Object.keys(require('./package.json').dependencies ?? {});
  } catch {
    return [];
  }
})();

/** Not a module of the repository: an installed package, or anything outside its four roots -- Node's own, a bare specifier, a URL. */
const OUTSIDE = '(^|/)node_modules/|^(?!(services|packages|apps|tools)(/|$))';

/** @param {string} name */
const literally = (name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** What OUTSIDE may hold for a service: its builtins, by either name, and its packages. @param {readonly string[]} builtins @param {readonly string[]} packages */
const LISTED = (builtins, packages) => [`^(node:)?(${builtins.map(literally).join('|')})$`,
  ...(packages.length > 0 ? [`(^|/)node_modules/(${packages.map(literally).join('|')})/`] : [])].join('|');

/** The modules of the masker that import a model provider's client: the completion's chat model, and the release's destination (masker-reaches-no-model-client). */
const MASKER_MODEL_CLIENTS = ['services/masker/src/model/chat.ts', 'services/masker/src/model/release.ts'];
/** The one module of the masker that imports those two, with its suite: the composition, which builds them (masker-composes-its-chat-model). */
const MASKER_CHAT_COMPOSER = 'services/masker/src/server/compose.ts';
/** The one module of the masker that imports the composition, beside the server's suites: the process's entry (masker-composition-is-its-entry). */
const MASKER_ENTRY = 'services/masker/src/server/main.ts';

/** A service's product code: not a suite, not a suite's helper (tools/boundaries/maskerClosure.ts, isCoreProduct). */
const PRODUCT_CODE_NOT = '(^|/)testing/|\\.test\\.[cm]?[tj]s$';

/** A schema owner's table definitions are importable only from inside that service. */
/** @type {BoundaryRule[]} */
const schemaOwnership = SCHEMA_OWNERS.map((svc) => ({
  name: `schema-owner-${svc}`,
  comment:
    `Only the ${svc} service may import its own table definitions. A table reached from `
    + `two services is not a boundary, it is a shared mutable. Give the table an owner and `
    + `an API, or accept that the two are one deployable.`,
  severity: 'error',
  from: { pathNot: `^services/${svc}/` },
  to: { path: `^services/${svc}/src/schema/` },
}));

// A schema-less service stays schema-less, so the deployable count is falsifiable: a table, a role or a query in `masker` turns CI red
// and the count changes deliberately. One rule per way the boundary breaks, so a violation names it: a `to` clause takes one restriction,
// and dependency-cruiser refuses the whole config over an `anyOf`. The rules on the driver, packages/db and the schema owner follow the
// imports through any module between, as a rule on a direct import alone lets a relay through; they hold the suites, which set up no table.
/** @type {BoundaryRule[]} */
const schemaLess = SCHEMA_LESS_SERVICES.flatMap((svc) => [
  {
    name: `${svc}-owns-no-schema`,
    comment:
      `${svc} owns no tables, which is why it needs no Postgres role: no module of it reads or writes a table, and the `
      + `boundary is the absence of a role. A first table here changes which deployable owns the schema, which `
      + `docs/architecture/repository.md states: it is changed there, not in a diff alone.`,
    severity: 'error',
    from: { path: `^services/${svc}/` },
    to: { path: '^services/[^/]+/src/schema/' },
  },
  {
    name: `${svc}-reaches-no-database`,
    comment:
      `${svc} owns no tables, so it has no reason to hold a database client, directly or `
      + `through any module between. The absent GRANT would stop a query at runtime; this `
      + `stops it at review time, and names the decision that would have to change first.`,
    severity: 'error',
    from: { path: `^services/${svc}/` },
    to: { path: NPM('drizzle-orm|pg|postgres'), reachable: true },
  },
  {
    name: `${svc}-reaches-no-database-package`,
    comment:
      `${svc} reaches no module of packages/db, the database client and its connection, `
      + `directly or through any module between: the package is where the driver is wrapped, `
      + `so a module of it reached from here is a query one step away.`,
    severity: 'error',
    from: { path: `^services/${svc}/` },
    to: { path: '^packages/db/', reachable: true },
  },
  {
    name: `${svc}-reaches-no-package`,
    comment:
      `${svc} reaches no npm package, directly or through any module between: it needs none, and a `
      + `database client is one, whatever its name -- the rule above names three, and a package that wraps `
      + `one, or a client it does not name, passes a rule by name. A package `
      + `${svc} needs is an exception made here, and said in docs/architecture/repository.md. Its bare specifier, a `
      + `package not installed, is the rule below's.`,
    severity: 'error',
    from: { path: `^services/${svc}/` },
    to: { path: '(^|/)node_modules/', reachable: true },
  },
  {
    name: `${svc}-imports-nothing-unresolved`,
    comment:
      `What ${svc} imports resolves: a package not installed stays its bare specifier, which no path of `
      + `the rule above can tell from a module of Node's own (gate 12 refuses it too, while it is not `
      + `installed).`,
    severity: 'error',
    from: { path: `^services/${svc}/` },
    to: { couldNotResolve: true },
  },
  {
    name: `${svc}-loads-no-module-by-name`,
    comment:
      `${svc} reaches none of Node's modules that load code by a name the cruise cannot follow -- `
      + `node:module (createRequire), node:vm, node:worker_threads -- nor node:sqlite, a database client `
      + `of Node's own, directly or through any module between, nor node:inspector, node:repl, node:cluster `
      + `and node:wasi, which run code they are handed too. A driver, packages/db or the core loaded through `
      + `createRequire under another name, or through getBuiltinModule imported by name from node:process and `
      + `called inline, is no import of what it loads: the rules that name those see nothing, and no suite turns `
      + `red. What a static gate cannot follow -- getBuiltinModule `
      + `in any spelling, createRequire, require, module.register, process.dlopen or binding, import.meta.resolve, `
      + `a computed import(), eval, Function, a call through .constructor, a computed member of the global object -- `
      + `a law of tools/boundaries.test.ts refuses across the masker's whole reachable closure, a module outside the `
      + `masker that only hands a load on among it (tools/boundaries/maskerClosure.ts), not the directory alone. The `
      + `limit it declares is narrow: a loader whose identity is hidden from the parser -- a name the masker `
      + `assembles at run time, or a function it is handed with no loader spelling in its own source -- passes it, and `
      + `meets the boundary's other half, no credential and no GRANT.`,
    severity: 'error',
    from: { path: `^services/${svc}/` },
    to: { path: '^(node:)?(module|vm|worker_threads|sqlite|inspector|inspector/promises|repl|cluster|wasi)$', reachable: true },
  },
  {
    name: `${svc}-reaches-only-what-it-lists`,
    comment:
      `${svc}'s product code reaches, outside the repository, only Node's modules PRODUCT_BUILTINS lists for it -- and no `
      + `package (${svc}-reaches-no-package) --, directly or through any module between (above, PRODUCT_BUILTINS). The rules `
      + `above refuse by name, ${svc}-loads-no-module-by-name in the suites too, and a name they do not list passes them: `
      + `node:test's run, which loads a file into the caller's process or starts a child, is none of theirs. A list refuses `
      + `whatever it does not hold, and holds the product code alone, since every suite imports node:test.`,
    severity: 'error',
    from: { path: `^services/${svc}/`, pathNot: PRODUCT_CODE_NOT },
    to: { path: OUTSIDE, pathNot: LISTED([...PRODUCT_BUILTINS[svc], ...JUDGMENT_BUILTINS], []), reachable: true },
  },
  ...SCHEMA_OWNERS.map((owner) => /** @satisfies {BoundaryRule} */ ({
    name: `${svc}-reaches-no-${owner}`,
    comment:
      `${svc} reaches no module of ${owner}, the service that owns the schema, directly or `
      + `through any module between, a package among them: no-cross-service-internals sees `
      + `a direct import alone. What ${svc} needs of ${owner} arrives over the wire.`,
    severity: 'error',
    from: { path: `^services/${svc}/` },
    to: { path: `^services/${owner}/`, reachable: true },
  })),
]);

// A NAMED const, and that is load-bearing rather than a style choice. Measured: with the
// same annotation written above `module.exports = { ... }` directly, tsc ignores it
// entirely -- a `to.pathNo` typo, a bad dependencyTypes enum and an unknown `options` key
// all typecheck clean, and so does `@type {number}`. Through a const, all four go red.
/** @type {BoundaryRule[]} */
const forbidden = [
    ...schemaOwnership,
    ...schemaLess,

    {
      name: 'core-reaches-no-masker',
      comment:
        'The core reaches no module of the masker, directly or through any module between, a package among them, its '
        + 'suites included, not even for a type. The masker holds what the core must never hold -- its private keys, the '
        + 'workspaces\' roots, the epoch keys, K_wrap and the names its secrets are configured by -- and the core carries '
        + 'what the masker seals without opening it. What the core keeps of a wrap it keeps '
        + 'in its own types, the columns and the bytes. no-cross-service-internals sees a direct import alone, which a '
        + 'package between passes: this rule closes that from the core\'s side, masker-reaches-no-core from the masker\'s. '
        + 'A test that runs both, the masker minting and the core storing, is neither service\'s suite, and '
        + 'lives outside both (tools/). tools/boundaries.test.ts holds its clauses and runs it over a sandbox. The rule sees '
        + 'an import, not every way to a module: a computed import(), a require made by createRequire, a Worker started on a '
        + 'URL pass it. The loader law the masker\'s closure is read with is run over the core\'s closure too, every module '
        + 'its product code reaches wherever it sits (over the core\'s directory alone, a relay in a package would pass '
        + 'it), and refuses the first two there. A Worker started on a URL, which the law does not read, '
        + 'core-reaches-only-what-it-lists refuses with the module that holds it. And what a load would bring holds no key, '
        + 'which is in the masker\'s process alone, and no file of the core may name the masker\'s secrets '
        + '(tools/custody/coreHoldsNoKey.test.ts).',
      severity: 'error',
      from: { path: '^services/core/' },
      to: { path: '^services/masker/', reachable: true },
    },

    {
      name: 'core-reaches-only-what-it-lists',
      comment:
        'The core\'s product code reaches, outside the repository, only Node\'s modules PRODUCT_BUILTINS lists for it and the '
        + 'packages package.json declares, directly or through any module between, wherever it sits (above, PRODUCT_BUILTINS). '
        + 'A list, because names leave a way through: node:vm and node:module can load the masker\'s secret store into the '
        + 'core\'s process, and with those and node:child_process refused by name the store can still load through '
        + 'node:test\'s run, an installed package the cruise does not follow or a data: URL, native code through '
        + 'node:sqlite\'s loadExtension, and a process start through node:test or a package. The core\'s suites may reach '
        + 'more, as the loader law reads the product code alone (tools/boundaries/maskerClosure.ts): several of them reach '
        + 'node:module or node:child_process.',
      severity: 'error',
      from: { path: '^services/core/', pathNot: PRODUCT_CODE_NOT },
      to: { path: OUTSIDE, pathNot: LISTED([...PRODUCT_BUILTINS.core, ...JUDGMENT_BUILTINS], DEPENDENCIES), reachable: true },
    },

    {
      name: 'judgment-builtins-in-the-judgment-alone',
      comment:
        'No module of a service or of a package imports a module of JUDGMENT_BUILTINS but the common judgment of the starts, a '
        + 'suite or a testing module: so that both services\' product code reaches node:stream and node:child_process through '
        + 'that file alone, which starts one process, the system\'s ls on macOS at the start, its path written out, and no '
        + 'other. The rule reads the modules a service\'s code can reach (the testing modules are the suites\' alone: '
        + 'testing-only-in-suites); tools/boundaries.test.ts holds it across each service\'s whole product closure, wherever '
        + 'a module of it sits, and runs it over a sandbox.',
      severity: 'error',
      from: { path: '^(services|packages)/', pathNot: `${PRODUCT_CODE_NOT}|^${literally(COMMON_JUDGMENT)}$` },
      to: { path: `^(node:)?(${JUDGMENT_BUILTINS.join('|')})$` },
    },

    {
      name: 'no-cross-service-internals',
      comment:
        'Services talk through a package or over the wire, never into each other. '
        + 'A direct import is the coupling that makes two deployables one.',
      severity: 'error',
      from: { path: '^services/([^/]+)/' },
      to: { path: '^services/([^/]+)/', pathNot: '^services/$1/' },
    },

    {
      name: 'kernel-authorization-single-entry',
      comment:
        'packages/kernel-authorization holds the authorization behaviour -- who may read what, what counts as personal, '
        + 'a schema\'s membership --: ONE copy, never copy-paste — duplicating an authorization '
        + 'rule is the most direct way to produce a hole. Deep imports fork the rule by '
        + 'letting a caller reach past the published surface, so only the entry point is '
        + 'importable. The index asserts a single copy of each name the package exports, '
        + 'runnable as `./tools/codemap check kernel-authorization-single-copy`.',
      severity: 'error',
      from: { pathNot: '^packages/kernel-authorization/' },
      to: { path: '^packages/kernel-authorization/src/', pathNot: '^packages/kernel-authorization/src/index\\.ts$' },
    },

    {
      name: 'no-authorization-outside-the-kernel',
      comment:
        'An authorization predicate defined outside the kernel package is a second copy '
        + 'by another name. Move it into packages/kernel-authorization and import it. '
        + 'NOTE what this rule can and cannot see: `to.path` matches a module PATH, not '
        + 'a symbol, so it catches an imported file named after a predicate and nothing '
        + 'else: after one of the predicate names it lists, or after a module of this package. '
        + 'Both lists are written by hand into to.path, so a module the package adds is '
        + "watched here only once it is named there. The kernel's module names match a "
        + 'whole path segment, because services/core/src/repositories/spaceWriteFacts.ts '
        + 'and spaceReadFacts.ts read the facts a Space write and a Space read are decided '
        + 'on and are not copies of the decisions. '
        + 'Of the package, only targets under its src/ are left out, to '
        + 'kernel-authorization-single-entry, which covers that directory and no other: a '
        + 'deep import into src/ is reported once, not also as a second copy, and a file '
        + "named after a predicate anywhere else, in the package or not, is this rule's. "
        + 'tools/boundaries.test.ts pins that seam. The real check is on the index, over '
        + 'symbol declarations, with the names read off what the package exports: '
        + '`./tools/codemap check kernel-authorization-single-copy`. This rule is the '
        + 'cheap half and is kept for the import it does catch; do not read it as the '
        + 'guarantee.',
      severity: 'error',
      from: { pathNot: '^packages/kernel-authorization/' },
      to: {
        path: '(canReadMemory|allowsSharedMemory|isPersonalFact|memorySchemaMembership|memoryAttribution'
          + '|(^|/)(spaceWrite|spaceRead|schemaMembership|groundingBody|memoryRead)(\\.|/))',
        pathNot: '^packages/kernel-authorization/src/',
      },
    },

    {
      name: 'kernel-discarded-has-no-package',
      comment:
        'The shared kernel has two packages, the contracts and the authorization, and no third: a registry of '
        + 'collections and a single global DI container have no package here, packages/kernel-discarded, and there '
        + 'must not be one. If this path exists at all, CI is red.',
      severity: 'error',
      from: {},
      to: { path: '^packages/kernel-discarded/' },
    },

    {
      name: 'oidc-only-behind-the-server-barrier',
      comment:
        'The application speaks only OIDC, and one module knows which '
        + 'IdP is behind it, so swapping one provider for another stays a configuration change. '
        + 'The port this rule guards is '
        + 'verify(token) → { subject, email?, emailVerified? }: email_verified is the provider\'s '
        + 'claim rather than an authoritative column of ours, so it has to reach '
        + 'the application as a claim. This rule is the SOLE AUTHORITY over '
        + 'openid-client and @zitadel/.+, in every path but the two it exempts, APPS '
        + 'INCLUDED: oidc-only-behind-the-client-barrier names oidc-client-ts alone, '
        + 'because the exemption above lives only here and a '
        + 'prohibition in two rules with an exemption in one refuses the barrier file '
        + 'itself. Two consequences a reader needs. A CLIENT-side import of either one '
        + 'fails under THIS name rather than the client rule name. And this rule has '
        + 'no app-side exemption, so an app authClient importing ANY of the patterns '
        + 'in the to.path below is refused too: jose is the one a first app could trip by '
        + 'accident, the only one of them this repository installs. An app that needs one has no '
        + 'exemption yet, a known limit pinned in tools/boundaries.test.ts, which '
        + 'reads the set off this rule instead of restating it; not a gate the first app is '
        + 'meant to turn green. Which runtime a library targets is NOT what this rule sorts '
        + 'on and must not be read as it: the split is by which barrier can exempt which '
        + 'library. @keycloak/.+ because Keycloak is the provider the deploy runs, '
        + 'whose libraries are scoped -- @keycloak/keycloak-admin-client, the administrative client -- as well as '
        + 'keycloak-*, and keycloak-.+ matches no scoped path. The port speaks to the provider with the platform\'s fetch '
        + '(packages/auth-server/src/providerHttps.ts), and the realm\'s configuration as code too (tools/idp/keycloak.ts).',
      severity: 'error',
      from: { pathNot: '^packages/auth-server/src/(oidcVerifier|jwks)\\.ts$' },
      to: { path: NPM('openid-client|jose|@zitadel/.+|@keycloak/.+|keycloak-.+') },
    },

    {
      name: 'auth-server-single-entry',
      comment:
        'The identity barrier has one door. packages/auth-server/src/index.ts publishes a '
        + 'pinned configuration and verify(token); the factory behind it takes a CLOCK and a '
        + 'KEY-SET TRANSPORT, and neither of those belongs to a caller — a supplied clock '
        + 'makes every token valid forever, and a supplied transport points the root of trust '
        + 'somewhere else. Those two seams exist so the suites can drive key rotation and cache '
        + 'staleness without a network and without a sleep, and a deep import is how they '
        + 'escape. Same shape as kernel-authorization-single-entry for '
        + 'the same reason, and the port it protects is verify(token), the identity port.',
      severity: 'error',
      from: { pathNot: '^packages/auth-server/' },
      to: {
        path: '^packages/auth-server/src/',
        pathNot: '^packages/auth-server/src/index\\.ts$',
      },
    },

    {
      name: 'session-mint-only-in-the-exchange',
      comment:
        'A session is minted at an authentication, and read at every request with no call to the '
        + 'identity provider. The server cannot tell a refreshed provider token from a new authentication\'s, so the mint '
        + 'mints for either, as often as it is called: what keeps a request from minting is that the request path is '
        + 'handed the read interface alone, services/core/src/session/sessions.ts (prove, resolve, logout), and the mint, '
        + 'services/core/src/session/mint.ts, the one operation that takes a provider token, is the authentication '
        + 'exchange\'s. A module that is not the exchange importing it is how a binding would mint a session, and call the '
        + 'provider, at every request or refresh. THE EXCHANGE is the path exempted below, '
        + 'services/core/src/http/authenticationExchange.ts. The suites may import the '
        + 'mint, since they mint the sessions they read, and no module but a suite may import a suite '
        + '(no-import-of-a-suite). What the rule cannot see is what the exchange itself hands on: it re-exports nothing of '
        + 'the mint and exports nothing whose type is the mint\'s, a law of tools/boundaries.test.ts read off the module by '
        + 'the compiler. And it sees an import, not every way to a module: a computed import() passes it. '
        + 'tools/boundaries.test.ts holds the rule\'s two halves.',
      severity: 'error',
      from: { pathNot: '(^services/core/src/http/authenticationExchange\\.ts$|\\.test\\.ts$)' },
      to: { path: '^services/core/src/session/mint\\.ts$' },
    },

    {
      name: 'session-reader-without-the-identity-port',
      comment:
        'The read interface a request is handed, services/core/src/session/sessions.ts, takes no provider token and '
        + 'verifies none, and this rule holds it so, refusing the module any import of '
        + 'the identity port. Two modules of the session layer import it, and a request path may import neither: the '
        + 'mint, services/core/src/session/mint.ts, for the exchange\'s admit (session-mint-only-in-the-exchange), '
        + 'and services/core/src/session/subjectSessions.ts, for a logout everywhere\'s end '
        + 'of the subject\'s sessions at the provider (account-operations-off-the-request-path).',
      severity: 'error',
      from: { path: '^services/core/src/session/sessions\\.ts$' },
      to: { path: '^packages/auth-server/' },
    },

    {
      name: 'answer-tools-reach-no-answer',
      comment:
        'A tool of an agent returns data, never an answer: the agent\'s tools, '
        + 'services/core/src/answer/tools.ts, and the computation\'s, services/core/src/answer/private.ts, reach neither the direct '
        + 'answer, services/core/src/answer/direct.ts, nor the agent, services/core/src/answer/agent.ts, nor what runs them, '
        + 'services/core/src/answer/serve.ts, directly or through any module between. A tool that called either would spend the chat '
        + 'model\'s calls outside the agent\'s steps, which bound them. tools/boundaries.test.ts holds its two halves and runs it over a '
        + 'sandbox; tools/sealed/searchAnswer.test.ts counts the chat model\'s calls, exactly the agent\'s steps.',
      severity: 'error',
      from: { path: '^services/core/src/answer/(tools|private)\\.ts$' },
      to: { path: '^services/core/src/answer/(direct|agent|serve)\\.ts$', reachable: true },
    },

    {
      name: 'masker-reaches-no-model-client',
      comment:
        'Two modules of the masker import packages/model-client: its completion\'s chat model (services/masker/src/model/chat.ts), '
        + 'which sends a model the prompts the core composed of masked text and nothing else, and the release\'s destination '
        + '(services/masker/src/model/release.ts), which sends the one prompt that shows a request\'s marked names, at its last step; no '
        + 'other module of the masker does, its suites included, and no package but the client imports it (no-package-reaches-the-model-client). '
        + 'tools/boundaries.test.ts holds its clauses, runs it over a sandbox, and walks the masker\'s whole closure past those two modules.',
      severity: 'error',
      from: { path: '^services/masker/', pathNot: `^(${MASKER_MODEL_CLIENTS.map(literally).join('|')})$` },
      to: { path: '^packages/model-client/' },
    },

    {
      name: 'masker-composes-its-chat-model',
      comment:
        'No module of the masker imports its chat model (services/masker/src/model/chat.ts) or the release\'s destination '
        + '(services/masker/src/model/release.ts) but its composition, services/masker/src/server/compose.ts, and that composition\'s suite: '
        + 'the composition builds them and hands the server their ports (model/port.ts), which the completion alone calls, so that no other '
        + 'module of the masker can send a model what it holds. tools/boundaries.test.ts holds its clauses, runs it over a sandbox, and walks '
        + 'the masker\'s closure past the composition, where no module between reaches either.',
      severity: 'error',
      from: { path: '^services/masker/', pathNot: `^${literally(MASKER_CHAT_COMPOSER.replace(/\.ts$/, ''))}(\\.test)?\\.ts$` },
      to: { path: `^(${MASKER_MODEL_CLIENTS.map(literally).join('|')})$` },
    },

    {
      name: 'masker-composition-is-its-entry',
      comment:
        'No module of the masker imports its composition (services/masker/src/server/compose.ts) but the process\'s entry, '
        + 'services/masker/src/server/main.ts, and the server\'s suites: what the composition builds, the chat model among it, reaches no '
        + 'other module through it, so that the composition stays the one way to the chat model (masker-composes-its-chat-model). '
        + 'tools/boundaries.test.ts holds its clauses, runs it over a sandbox, and walks the masker\'s closure, where no other module reaches it.',
      severity: 'error',
      from: { path: '^services/masker/', pathNot: `^${literally(MASKER_ENTRY)}$|^services/masker/src/server/[^/]+\\.test\\.ts$` },
      to: { path: `^${literally(MASKER_CHAT_COMPOSER)}$` },
    },

    {
      name: 'no-package-reaches-the-model-client',
      comment:
        'No package imports packages/model-client but the client itself: a package between would carry the client to the masker '
        + 'past the one module masker-reaches-no-model-client admits. The core and the tools reach it as their own modules.',
      severity: 'error',
      from: { path: '^packages/', pathNot: '^packages/model-client/' },
      to: { path: '^packages/model-client/' },
    },

    {
      name: 'no-import-of-a-suite',
      comment:
        'A suite is imported by suites alone. A module that is not a suite and imports one is how a rule that lets suites '
        + 'through -- session-mint-only-in-the-exchange lets them import the mint -- is walked around: the suite '
        + 're-exports what the rule walls in, and the module takes it from the suite. A helper the suites share belongs '
        + 'in a testing/ directory, which is no suite.',
      severity: 'error',
      from: { pathNot: '\\.test\\.ts$' },
      to: { path: '\\.test\\.ts$' },
    },

    {
      name: 'testing-only-in-suites',
      comment:
        'A module under a testing/ directory is the suites\' -- a fixture, a double, the harness and a test\'s keys '
        + '(services/core/src/http/testing/harness.ts, packages/seal/src/testing/signers.ts, which signs what a client would '
        + 'not) -- and is imported by suites and by other testing/ modules alone. A composition of the service that took '
        + 'one would run on what a test holds: so that the service composes with the one verifier of a request\'s proof, '
        + 'and with its configured origins, is this rule\'s, not a convention\'s. '
        + 'tools/boundaries.test.ts holds its two halves.',
      severity: 'error',
      from: { pathNot: '(\\.test\\.ts$|/testing/)' },
      to: { path: '/testing/' },
    },

    {
      name: 'account-operations-off-the-request-path',
      comment:
        'The operations on a subject\'s sessions -- a logout everywhere, a barrier to the next mint, a readmission, '
        + 'services/core/src/session/subjectSessions.ts -- are the account\'s, never a request\'s: a '
        + 'module of the binding that serves requests importing them is how a search or a logout would end every session of '
        + 'a subject. The account\'s own routes, none of them written yet, are to live under '
        + 'services/core/src/http/account/, and the request path imports none of them either. The suites may, since they '
        + 'set the sessions up. It follows the imports through any module between (reachable), so a module that only hands '
        + 'the operations on is caught too, which a rule on a direct import alone would miss. '
        + 'What no import shows is a capability another module carries: the session store the logout reads has the '
        + 'operations on a subject too, and the route\'s suite holds that a logout revokes the presented session alone. '
        + 'tools/boundaries.test.ts holds its two halves.',
      severity: 'error',
      from: { path: '^services/core/src/http/', pathNot: '(^services/core/src/http/account/|\\.test\\.ts$)' },
      to: { path: '^services/core/src/(session/subjectSessions\\.ts$|http/account/)', reachable: true },
    },

    {
      name: 'oidc-only-behind-the-client-barrier',
      comment:
        'The client has the barrier the server has, so that a provider '
        + 'swap stays a configuration change. One authClient '
        + 'module, and only it knows the IdP. ONE ENTRY, oidc-client-ts: openid-client and '
        + '@zitadel/.+ are oidc-only-behind-the-server-barrier\'s, which holds the exemption '
        + 'for the two files behind that barrier. Named here too, they would make this rule '
        + 'print a SERVER path in a CLIENT violation and turn red the provider swap '
        + 'that stays a configuration change. Each library sits in the one '
        + 'rule whose barrier can exempt it, and stays forbidden outside that barrier, '
        + 'which tools/boundaries.test.ts checks rather than this comment. What this rule '
        + 'cannot tell apart is a NON-APP module importing oidc-client-ts: any path '
        + 'but an app authClient is a valid source, so that fires it too, and alone. One '
        + 'limit on that, easy to misread in '
        + 'either direction: tools/check-boundaries cruises services, packages and apps and '
        + 'follows what they import, so a module under tools/ is a source this gate sees only '
        + 'when an import from them reaches it, directly or through another module under '
        + 'tools/ -- as services/core/src/repositories/coreMemoriesInSqlText.test.ts reaches '
        + 'tools/indexer/config.ts. The rule accepts such a path; the gate offers it one only '
        + 'through such an import.',
      severity: 'error',
      from: { pathNot: '^apps/[^/]+/src/auth/authClient\\.ts$' },
      to: { path: NPM('oidc-client-ts') },
    },

    {
      name: 'no-bcrypt',
      comment:
        'A bearer this service stores is 256 bits from a CSPRNG, kept as the SHA-256 of the string presented '
        + '(services/core/src/bearer/bearerSecret.ts): a session\'s, an API key\'s. '
        + 'Such a secret has no dictionary to search, so a slow hash buys nothing against a '
        + 'stolen table and costs every request that presents one. Every package whose name starts with bcrypt, scoped '
        + 'or not, is refused everywhere.',
      severity: 'error',
      from: {},
      to: { path: NPM('bcrypt[^/]*|@[^/]+/bcrypt[^/]*') },
    },

    {
      name: 'orm-only-in-the-data-layer',
      comment:
        'drizzle-orm belongs to repositories and schema modules. A service that reaches '
        + 'for the ORM in a handler writes a query no repository holds, and so a query no '
        + 'index was declared for.',
      severity: 'error',
      from: { pathNot: '(^services/[^/]+/src/(schema|repositories)/|^packages/db/src/)' },
      to: { path: NPM('drizzle-orm') },
    },

    {
      name: 'no-raw-sql-outside-repositories',
      comment:
        'A raw query bypasses both the schema and the indexes declared for the queries '
        + 'the repositories hold. Keep it where the schema is visible.',
      severity: 'error',
      from: { pathNot: '(^services/[^/]+/src/repositories/|^packages/db/src/)' },
      to: { path: NPM('pg|postgres') },
    },

    {
      name: 'zod-v4-only-behind-the-surface',
      comment:
        'zod ships two forms, which count a text\'s length apart: v3 in UTF-16 units, as the guide tells a bound, v4 in code points. The '
        + 'bare \'zod\' is v4, so a module that takes it moves each limit it writes, and nothing says so. packages/surface/src/units.ts alone '
        + 'imports v4, and counts units there for the whole surface, which takes it from packages/surface/src/zod.ts; every other module that '
        + 'imports zod takes \'zod/v3\'.',
      severity: 'error',
      from: { pathNot: '^packages/surface/src/units\\.ts$' },
      to: { path: NPM('zod'), pathNot: '(^|/)node_modules/zod/v3/|^zod/v3(/|$)' },
    },

    {
      name: 'contracts-carry-no-behaviour',
      comment:
        'packages/kernel-contract holds contracts with no behaviour -- types, schemas, the logger, error helpers --, '
        + 'shareable precisely because they decide '
        + 'nothing. A contract package that imports a service or the ORM has started '
        + 'deciding, and is no longer safe to share.',
      severity: 'error',
      from: { path: '^packages/kernel-contract/' },
      to: { pathNot: '^(packages/kernel-contract/|node_modules/zod/)' },
    },

    {
      name: 'gbtag-reaches-nothing-but-crypto-and-fs',
      comment:
        'packages/gbtag is the tag schema gbtag/1 as both services read it -- the strict grammar, the escape, the decoding '
        + 'and the Unicode 17.0 reading they depend on --, one copy: '
        + 'a package, not a module of the masker, because the core reads tags too, and the core reaches no module of the '
        + 'masker (core-reaches-no-masker). Its product code reaches nothing of the repository outside it, directly or through any '
        + 'module between: whatever it reached, both services would reach through it. Outside the repository it reaches '
        + 'Node\'s crypto and fs alone, by either name -- the hash of the runtime\'s Unicode reading, and the table of what '
        + '17.0 leaves unassigned --, which both services\' lists hold (PRODUCT_BUILTINS). Its suites are not its product '
        + 'code (PRODUCT_CODE_NOT): they import node:test and read files, escape.test.ts the core\'s contract as text. '
        + 'tools/boundaries.test.ts holds its clauses and runs it over a sandbox.',
      severity: 'error',
      from: { path: '^packages/gbtag/', pathNot: PRODUCT_CODE_NOT },
      to: { path: '(^|/)node_modules/|^(?!packages/gbtag(/|$))', pathNot: LISTED(['crypto', 'fs'], []), reachable: true },
    },

    {
      name: 'gbtag-reaches-no-service',
      comment:
        'No module of packages/gbtag, its suites and their helpers included, reaches a service, directly or through any module '
        + 'between: the package is what both services read, and a module of it that reached one would be a door between them, '
        + 'a suite too, since the rule above lets its suites through. What a suite needs of a service it reads as text, never '
        + 'by an import: escape.test.ts reads the core\'s contract so. tools/boundaries.test.ts holds its clauses and runs it '
        + 'over a sandbox.',
      severity: 'error',
      from: { path: '^packages/gbtag/' },
      to: { path: '^services/', reachable: true },
    },

    {
      name: 'no-circular',
      comment:
        'A cycle means the two ends cannot be deployed or reasoned about separately, '
        + 'whatever the directory layout claims. No exception, a service\'s src/schema/ '
        + 'included: two table files whose tables each hold a key to a table of the other '
        + 'import each other, so a key that would close a cycle is written as a deferred key '
        + '(services/core/db/deferred-foreign-keys.json), which no import needs.',
      severity: 'error',
      from: {},
      to: { circular: true },
    },

    {
      name: 'no-orphan-schema',
      comment:
        'A table definition nothing imports is dead schema: the DDL is emitted from the '
        + "schema's entry point, so nothing creates it, and no repository reads it. This rule "
        + 'sees a module that imports nothing either; gate 15 refuses a table the index declares '
        + 'and the DDL does not create.',
      severity: 'error',
      from: { orphan: true, path: '^services/[^/]+/src/schema/.+\\.ts$' },
      to: {},
    },

    {
      name: 'not-to-dev-dep',
      comment: 'Production code must not depend on a devDependency.',
      severity: 'error',
      from: { pathNot: '\\.(spec|test)\\.ts$' },
      to: { dependencyTypes: ['npm-dev'] },
    },
];

/** @type {import('dependency-cruiser').IConfiguration} */
const configuration = {
  forbidden,

  options: {
    // A path segment, never a substring: unanchored, 'node_modules' drops from the cruise every module whose name holds it and
    // leaves unread every import of one, so a relay named node_modules_relay.ts would carry the core to the masker past every
    // rule here. The directory itself has no trailing slash when the cruise walks it.
    doNotFollow: { path: '(^|/)node_modules(/|$)' },
    tsPreCompilationDeps: true,
    // process.getBuiltinModule('node:module') is a dependency too: without this, the cruise does not see it.
    detectProcessBuiltinModuleCalls: true,
    tsConfig: { fileName: 'tsconfig.json' },
    enhancedResolveOptions: { exportsFields: ['exports'], conditionNames: ['import', 'require', 'node', 'default'] },
    reporterOptions: { dot: { collapsePattern: '^(services|packages|apps)/[^/]+' } },
  },
};

module.exports = configuration;
