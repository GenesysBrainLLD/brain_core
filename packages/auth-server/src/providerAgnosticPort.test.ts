// The port carries nothing a provider could change, and the code reads no authorization claim: both checked here, never asserted in a comment.
// THIS FILE MAKES THE BARRIER REAL ON THE INSIDE: the boundary rule of .dependency-cruiser.cjs stops other modules importing an identity
// library, and cannot see what this package's own types carry, what its code reads out of a token, or whether a product's name leaked into
// a name. It is the one file of the package that may name an identity provider's product or an authorization claim: a check cannot
// avoid naming what it forbids. The scans below leave out this file by its path, and nothing
// else. Their scope, stated so that the exemptions are visible: the product-name scan reads every file of the package but this one; the
// authorization-claim scan reads the IDENTIFIERS AND STRING LITERALS of the shipped modules, for a comment may discuss a role claim —
// explaining why it is dropped is a comment's work — and a suite has to mint one to prove it dropped.

import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { test } from 'node:test';
import { Node, Project, SyntaxKind } from 'ts-morph';
import { ADMISSION_REFUSAL_REASONS, SIGN_IN_REFUSAL_REASONS, TERMINATION_FAILURE_REASONS, TOKEN_REJECTION_REASONS, USER_STATE_FAILURE_REASONS } from './errors.ts';
import { createOidcTokenVerifier } from './oidcVerifier.ts';
import { generateSigningKey, keySetDocument, mintToken } from './testing/hostileTokens.ts';
import { movableClock, scriptedKeySetEndpoint } from './testing/keySetHarness.ts';
import { PROVIDER_FIELDS } from './testing/providerConfiguration.ts';

const PACKAGE_ROOT = join(import.meta.dirname, '..');
const SOURCE_ROOT = join(PACKAGE_ROOT, 'src');

/** This file, by its path inside the package. The only exemption, and it is named. */
const THIS_FILE = 'src/providerAgnosticPort.test.ts';

/**
 * Identity-provider products. None of these may appear anywhere in the package: which
 * product sits behind the issuer is a value in the deployment's environment, so that a
 * swap is a configuration change, and a name in the source is where that stops being true.
 */
const PRODUCT_NAMES = [
    'zitadel', 'keycloak', 'auth0', 'okta', 'cognito', 'entra', 'azuread',
    'adfs', 'ory', 'authentik', 'logto', 'clerk', 'workos', 'duende', 'identityserver',
    'onelogin', 'jumpcloud', 'fusionauth', 'stytch', 'descope', 'frontegg', 'casdoor',
    'gluu', 'shibboleth', 'propelauth', 'hanko',
];

/**
 * Claims that answer "what may this subject do". The provider says who the user is and nothing more: our own tables decide the rest.
 * Reading a group out of a token is one line, and it couples the authorization model back to the vendor, which is why this is a check
 * and not a convention.
 */
const AUTHORIZATION_CLAIMS = [
    'roles', 'role', 'groups', 'group', 'permissions', 'permission', 'scope', 'scopes',
    'scp', 'entitlements', 'authorities', 'privileges', 'realm_access', 'resource_access',
    'grants', 'acl', 'is_admin', 'isAdmin',
];

/** Property names the published surface may carry. Protocol and configuration, no more. */
const PUBLISHED_PROPERTY_NAMES = [
    // the port's output
    'subject', 'email', 'emailVerified', 'nonce',
    // the port's behaviour: the exchange's two questions, a logout everywhere's half, a caller's signal; the authorization
    // server's sign-in at the provider and its question of a user's state; the caller's step between the token's
    // verification and the provider's question, where the exchange reads its order of the logout
    'verify', 'admit', 'endSessions', 'signal', 'authorizationUrl', 'signedIn', 'stateOf', 'state', 'codeChallenge', 'codeVerifier', 'iss', 'beforeAsking',
    // the pinned configuration
    'issuer', 'audience', 'jwksUri', 'algorithms',
    'clockSkewSeconds', 'keySetFreshSeconds', 'keySetRefetchCooldownSeconds', 'maxTokenAgeSeconds',
    'introspectionUri', 'tokenUri', 'endSessionsUriTemplate', 'client', 'clientId', 'clientSecret',
    'authorizationUri', 'redirectUri', 'userStateUriTemplate',
    // the refusal
    'reason',
    // a configuration's refusal: the field it names
    'field',
];

/** Everything index.ts publishes. Pinned, so widening the port is a visible diff. */
const PUBLISHED_NAMES = [
    'ADMISSION_REFUSAL_REASONS',
    'AdmissionRefusalReason',
    'AdmissionRefused',
    'AuthServerConfigurationError',
    'CONFIGURATION_ENVIRONMENT',
    'OidcVerifierConfiguration',
    'OidcVerifierConfigurationInput',
    'ProviderSignIn',
    'ProviderSignInEndpoints',
    'SIGN_IN_REFUSAL_REASONS',
    'SUPPORTED_ALGORITHMS',
    'SessionTerminationFailed',
    'SessionTerminator',
    'SessionsEnded',
    'SignInRefusalReason',
    'SignInRefused',
    'SigningAlgorithm',
    'TERMINATION_FAILURE_REASONS',
    'TOKEN_ADMITTED_AGAIN_SECONDS_MAX',
    'TOKEN_REJECTION_REASONS',
    'TerminationFailureReason',
    'TokenRejected',
    'TokenRejectionReason',
    'TokenVerifier',
    'USER_STATE_FAILURE_REASONS',
    'UserState',
    'UserStateFailureReason',
    'UserStateReader',
    'UserStateUnavailable',
    'VerifiedSubject',
    'createProviderSignIn',
    'createSessionTerminator',
    'createTokenVerifier',
    'createUserStateReader',
    'defineOidcVerifierConfiguration',
    'defineProviderSignInEndpoints',
    'oidcVerifierConfigurationFromEnvironment',
];

/** Every file in the package, read off the filesystem so nothing is exempt by accident. */
function packageFiles(): string[] {
    const out: string[] = [];
    const walk = (dir: string): void => {
        for (const name of readdirSync(dir).sort()) {
            if (name === 'node_modules') continue;
            const abs = join(dir, name);
            if (statSync(abs).isDirectory()) walk(abs);
            else out.push(relative(PACKAGE_ROOT, abs).split(sep).join('/'));
        }
    };
    walk(PACKAGE_ROOT);
    return out;
}

const project = new Project({
    skipAddingFilesFromTsConfig: true,
    skipFileDependencyResolution: false,
    compilerOptions: { allowImportingTsExtensions: true, noEmit: true, noLib: true },
});
project.addSourceFilesAtPaths(`${SOURCE_ROOT}/**/*.ts`);

/**
 * The same files with the standard library loaded, so the type checker can answer what a
 * published type ADMITS rather than how it is spelled. See the index-signature test.
 */
const typedProject = new Project({
    skipAddingFilesFromTsConfig: true,
    compilerOptions: { allowImportingTsExtensions: true, noEmit: true, strict: true },
});
typedProject.addSourceFilesAtPaths(`${SOURCE_ROOT}/**/*.ts`);

function packageSources(): Array<{ rel: string; file: ReturnType<typeof project.getSourceFiles>[number] }> {
    return project.getSourceFiles().map((file) => ({
        rel: relative(PACKAGE_ROOT, file.getFilePath()).split(sep).join('/'),
        file,
    }));
}

const isTest = (rel: string): boolean => rel.endsWith('.test.ts') || rel.includes('/testing/');

// ---------------------------------------------------------------------------
// No product name, anywhere.
// ---------------------------------------------------------------------------

test('no identity-provider product is named anywhere in this package', () => {
    const findings: string[] = [];
    for (const rel of packageFiles()) {
        if (rel === THIS_FILE) continue;
        const text = readFileSync(join(PACKAGE_ROOT, rel), 'utf8');
        text.split('\n').forEach((line, i) => {
            for (const product of PRODUCT_NAMES) {
                if (new RegExp(`\\b${product}\\b`, 'i').test(line)) {
                    findings.push(`${rel}:${i + 1}: names "${product}"`);
                }
            }
        });
    }
    assert.deepEqual(findings, [], findings.join('\n'));
});

test('the product-name scan can see a product name', () => {
    // A scan nobody has watched find something is a scan that may match nothing. The
    // same reason .dependency-cruiser.cjs carries a test for its own patterns.
    for (const product of PRODUCT_NAMES) {
        assert.match(`const issuer = new ${product}Client();`, new RegExp(`\\b${product}`, 'i'));
    }
    // Negative controls, and only over names that are on the list: a control over a name the list lacks proves a regex nobody uses.
    // `ory` and `entra` are the two short enough to collide with ordinary English, which is why the scan anchors on word boundaries.
    for (const innocent of [
        'const theory = buildDirectory();',
        'a mapping of entrant ids',
        'the history of this memory category',
        'entrance, entrant, orymandias',
    ]) {
        for (const product of PRODUCT_NAMES) {
            assert.doesNotMatch(innocent, new RegExp(`\\b${product}\\b`, 'i'),
                `${product} must not match: ${innocent}`);
        }
    }
});

// ---------------------------------------------------------------------------
// No authorization claim read by the shipped code.
// ---------------------------------------------------------------------------

test('no shipped module names an authorization claim in code', () => {
    const findings: string[] = [];
    for (const { rel, file } of packageSources()) {
        if (isTest(rel)) continue;
        for (const node of file.getDescendants()) {
            const kind = node.getKind();
            let token: string | null = null;
            if (kind === SyntaxKind.StringLiteral || kind === SyntaxKind.NoSubstitutionTemplateLiteral) {
                token = node.getText().slice(1, -1);
            } else if (kind === SyntaxKind.Identifier) {
                token = node.getText();
            }
            if (token === null) continue;
            if (AUTHORIZATION_CLAIMS.includes(token)) {
                findings.push(`${rel}:${node.getStartLineNumber()}: names the claim "${token}"`);
            }
        }
    }
    assert.deepEqual(findings, [], findings.join('\n'));
});

test('an authorization claim does not survive verification', async () => {
    // The structural check above says the code does not NAME one. This one says a token
    // stuffed with them produces a subject that carries none, which is the property the
    // application actually depends on.
    const claims = {
        iss: 'https://identity.example/oidc',
        aud: 'genesysbrain-core',
        sub: 'subject-one',
        iat: 1_760_000_000,
        exp: 1_760_000_000 + 300,
        email: 'person@example.com',
        email_verified: true,
        roles: ['platform-admin', 'billing'],
        groups: ['engineering'],
        permissions: ['memories:read'],
        scope: 'openid profile memories.write',
        entitlements: ['enterprise'],
        realm_access: { roles: ['admin'] },
        resource_access: { core: { roles: ['owner'] } },
        'urn:zitadel:iam:org:project:roles': { admin: {} },
        'https://identity.example/claims/groups': ['secret-group'],
    };
    {
        const key = await generateSigningKey('RS256', 'key-one');
        const endpoint = scriptedKeySetEndpoint(keySetDocument(key));
        const clock = movableClock(1_760_000_000_000);
        const verifier = createOidcTokenVerifier({
            ...PROVIDER_FIELDS,
            issuer: 'https://identity.example/oidc',
            audience: 'genesysbrain-core',
            jwksUri: 'https://identity.example/oidc/keys',
            algorithms: ['RS256'],
        }, { transport: endpoint.transport, now: clock.now });

        const subject = await verifier.verify(await mintToken(key, claims));
        assert.deepEqual(subject, {
            subject: 'subject-one',
            email: 'person@example.com',
            emailVerified: true,
        });
        const serialised = JSON.stringify(subject);
        for (const leaked of ['platform-admin', 'billing', 'engineering', 'memories:read',
            'openid', 'enterprise', 'admin', 'owner', 'secret-group', 'zitadel']) {
            assert.equal(serialised.includes(leaked), false, `the subject carried ${leaked}`);
        }
    }
});

test('the claims the code reads are exactly four: sub, email, email_verified and nonce', () => {
    // @lesson — the claims are read off the syntax tree, not off a list kept beside the
    // code, which nothing would hold to it: every property read off a `claims` value in the
    // shipped code, plus every string literal used to index one. A fifth claim read
    // anywhere in the package turns this red.
    const read = new Set<string>();
    for (const { rel, file } of packageSources()) {
        if (isTest(rel)) continue;
        for (const access of file.getDescendantsOfKind(SyntaxKind.PropertyAccessExpression)) {
            if (access.getExpression().getText() === 'claims') read.add(access.getName());
        }
        for (const element of file.getDescendantsOfKind(SyntaxKind.ElementAccessExpression)) {
            if (element.getExpression().getText() !== 'claims') continue;
            const argument = element.getArgumentExpression();
            // A computed index on the claims is how a bag comes back: the name is not in
            // the source, so no scan can bound what is read.
            assert.ok(
                argument !== undefined && argument.getKind() === SyntaxKind.StringLiteral,
                `${rel}: the claims are indexed by a computed value, so what it reads cannot be checked`,
            );
            read.add(argument.getText().slice(1, -1));
        }
    }
    assert.deepEqual([...read].sort(), ['email', 'email_verified', 'nonce', 'sub']);
});

test('every refusal this package declares is exercised by a suite', () => {
    // A reason in the closed set that no test produces is a reason nobody has seen, and a
    // fifteenth one could be added with no test at all. The scan reads the suites as text
    // because what it is looking for IS the literal in the assertion.
    const suites = packageFiles().filter((f) => f.endsWith('.test.ts'))
        .map((f) => readFileSync(join(PACKAGE_ROOT, f), 'utf8')).join('\n');
    const declared = [...TOKEN_REJECTION_REASONS, ...ADMISSION_REFUSAL_REASONS, ...TERMINATION_FAILURE_REASONS, ...SIGN_IN_REFUSAL_REASONS, ...USER_STATE_FAILURE_REASONS];
    const unexercised = declared.filter((reason) => !suites.includes(`'${reason}'`));
    assert.deepEqual(unexercised, [], `no suite asserts: ${unexercised.join(', ')}`);
    assert.equal(TOKEN_REJECTION_REASONS.length, 15);
    assert.equal(ADMISSION_REFUSAL_REASONS.length, 2);
    assert.equal(TERMINATION_FAILURE_REASONS.length, 2);
    assert.equal(SIGN_IN_REFUSAL_REASONS.length, 5);
    assert.equal(USER_STATE_FAILURE_REASONS.length, 2);
});

// ---------------------------------------------------------------------------
// The published surface.
// ---------------------------------------------------------------------------

test('index.ts publishes exactly the names the port is made of', () => {
    const index = project.getSourceFileOrThrow(join(SOURCE_ROOT, 'index.ts'));
    assert.deepEqual([...index.getExportedDeclarations().keys()].sort(), PUBLISHED_NAMES);
});

test('no published type carries a property the port did not declare', () => {
    // This is what stops `{ subject, claims }`. With a claims bag reachable from the
    // application, `claims.roles` is one property access away and authorization has moved
    // back into the provider's tokens without a single import crossing the boundary.
    const index = project.getSourceFileOrThrow(join(SOURCE_ROOT, 'index.ts'));
    const findings: string[] = [];
    for (const [name, declarations] of index.getExportedDeclarations()) {
        for (const declaration of declarations) {
            for (const property of declaration.getDescendantsOfKind(SyntaxKind.PropertySignature)) {
                const propertyName = property.getName();
                if (!PUBLISHED_PROPERTY_NAMES.includes(propertyName)) {
                    findings.push(`${name}.${propertyName}`);
                }
            }
            for (const property of declaration.getDescendantsOfKind(SyntaxKind.PropertyDeclaration)) {
                const propertyName = property.getName();
                if (!PUBLISHED_PROPERTY_NAMES.includes(propertyName)) {
                    findings.push(`${name}.${propertyName}`);
                }
            }
        }
    }
    assert.deepEqual(findings, [], findings.join(', '));
});

test('no published type can carry a claim the port did not declare', () => {
    // @lesson — red with a published type that admits any property, however it is spelled: `Record<string, unknown> & { ... }`, a type
    // reference, or `{ [K in string]?: unknown } & { ... }`, a mapped type, is the claims bag the package exists to prevent, type-checks,
    // and holds no index-signature node a scan of the SYNTAX would find. So the question is the TYPE CHECKER's, what the type admits, on
    // typedProject, which loads the standard library `Record` comes from; the syntax-level project above does without.
    const index = typedProject.getSourceFileOrThrow(join(SOURCE_ROOT, 'index.ts'));
    const findings: string[] = [];
    for (const [name, declarations] of index.getExportedDeclarations()) {
        for (const declaration of declarations) {
            if (!Node.isTypeAliasDeclaration(declaration) && !Node.isInterfaceDeclaration(declaration)) {
                continue;
            }
            const type = declaration.getType();
            // Only object-ish types: a union of string literals (TokenRejectionReason,
            // SigningAlgorithm) reports a NUMBER index, because that is how a string is
            // indexed. Checking those would be checking the platform.
            if (!type.isObject() && !type.isIntersection()) continue;
            if (type.getStringIndexType() !== undefined) findings.push(`${name}: string index`);
            if (type.getNumberIndexType() !== undefined) findings.push(`${name}: number index`);
            for (const property of type.getProperties()) {
                if (!PUBLISHED_PROPERTY_NAMES.includes(property.getName())) {
                    findings.push(`${name}.${property.getName()}`);
                }
            }
        }
    }
    assert.deepEqual(findings, [], findings.join(', '));
});

test('the verified subject is exactly four fields', () => {
    const file = project.getSourceFileOrThrow(join(SOURCE_ROOT, 'verifiedSubject.ts'));
    const subject = file.getTypeAliasOrThrow('VerifiedSubject');
    const properties = subject.getDescendantsOfKind(SyntaxKind.PropertySignature).map((p) => p.getName());
    assert.deepEqual(properties.sort(), ['email', 'emailVerified', 'nonce', 'subject']);
});

// ---------------------------------------------------------------------------
// What the package depends on.
// ---------------------------------------------------------------------------

/** The two files .dependency-cruiser.cjs exempts from `oidc-only-behind-the-server-barrier`. */
const BARRIER_FILES = ['src/jwks.ts', 'src/oidcVerifier.ts'];

test('the identity library is imported by the two barrier files and nothing else', () => {
    // The lint forbids the import from outside the barrier. This asserts the other half:
    // that the exemption has live importers, so the rule is not a sentence about a file
    // nobody wrote. Removing the library means dealing with this test AND the rule.
    const importers: string[] = [];
    for (const { rel, file } of packageSources()) {
        for (const declaration of file.getImportDeclarations()) {
            if (declaration.getModuleSpecifierValue() === 'jose') importers.push(rel);
        }
    }
    assert.deepEqual([...new Set(importers)].sort(), BARRIER_FILES);
});

test('no suite in this package imports the identity library', () => {
    // The forgeries are minted with the platform's own primitives. If the hostile tokens
    // and the verification shared an implementation, a bug in that implementation would
    // cancel itself out and every suite would still be green. The boundary rule already
    // forbids it; this says why, where a reader is looking.
    for (const { rel, file } of packageSources()) {
        if (!isTest(rel)) continue;
        for (const declaration of file.getImportDeclarations()) {
            assert.notEqual(declaration.getModuleSpecifierValue(), 'jose', `${rel} imports jose`);
        }
    }
});

test('a shipped module depends on the platform, this package, and nothing else', () => {
    // Stated as a check because the alternative is a sentence: today the only third-party
    // code in this package is the identity library, in two files. A second dependency is
    // a decision, and this is where it gets made deliberately.
    const allowed = new Map<string, readonly string[]>([
        ['src/jwks.ts', ['jose']],
        ['src/oidcVerifier.ts', ['jose']],
    ]);
    const findings: string[] = [];
    for (const { rel, file } of packageSources()) {
        const extra = isTest(rel) ? ['ts-morph'] : [];
        for (const declaration of file.getImportDeclarations()) {
            const specifier = declaration.getModuleSpecifierValue();
            if (specifier.startsWith('node:')) continue;
            if (specifier.startsWith('.')) {
                if (!specifier.endsWith('.ts')) findings.push(`${rel}: ${specifier} has no .ts extension`);
                continue;
            }
            if ([...(allowed.get(rel) ?? []), ...extra].includes(specifier)) continue;
            findings.push(`${rel}: imports ${specifier}`);
        }
    }
    assert.deepEqual(findings, [], findings.join('\n'));
});
