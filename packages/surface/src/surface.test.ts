// The surface's package on its own: the declaration described and emitted the same, byte for byte, every time; the
// document the core serves projected on the units built, its exchange's body today's schema, and the projection's
// refusals; the problem table's codes, the boundary's among them, each with the table's members, and the codes that left
// the wire none of them; a JSON Pointer as RFC 6901 writes it; a reply's presentation by its case. What the gate holds of the
// declaration and its emissions is tools/surface/'s.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { z as z3 } from 'zod/v3';
import { MAX_PAYLOAD_BYTES, SIGNATURE_BYTES, encodeBase64url, nesting } from '../../anchor/src/index.ts';
import { ANSWER_MOST_DEPTH } from '../../seal/src/formats.ts';
import { certify, mintTestAnchor, signRevocation } from '../../anchor/src/testing/testAnchor.ts';
import { EXIT_FAMILIES, SEALED_CLEAR, TLS_CLEAR, exitsOf, familyExits, JOB_FIELDS_MAX_CHARACTERS, nameRelease, type ExitFamily } from '../../masker-wire/src/index.ts';
import { OPENED_TOOL_NAMES, toolOperationId } from '../../masker-wire/src/tools.ts';
import { ACTIONS, FamilyExit, Presentation } from './schemas/common.ts';
import { isObject, resolverOf, validate, type Resolver } from './jsonSchema.ts';
import { annotate, annotatedRef, component, exclusive, z } from './zod.ts';
import {
    BOUNDARY_CODES, NOT_ON_THE_WIRE, PARAMETERS, PROBLEMS, SessionExchangeBound, SURFACE, canonical, describe, emit, EMISSIONS, jsonPointer, problemOf, projectDocument,
    schemaIssueList, type DeclarationDocument, type Json,
} from './index.ts';
import { Job, JobAccepted } from './schemas/jobs.ts';
import { ApiKeyCreate } from './schemas/keys.ts';
import { ProjectCreate, ProjectUpdate, ReadableSpace } from './schemas/projects.ts';
import { SearchRow, TurnMemory } from './schemas/content.ts';
import { Certificates, GBKEY_COMPACT } from './schemas/oauth.ts';
import { DeclarationRefused } from './describe.ts';
import { ProjectionRefused } from './served.ts';
import { before4bis1 } from '../../../tools/surface/variants/helpers.ts';

type JsonObject = Record<string, unknown>;

/**
 * The operations the declaration's projection serves, by operationId: the 94 of its three planes -- 79 on the core's public listener and
 * 8 on its internal one (services/core/src/http/listeners.test.ts), and the edge's 7 in the masker (services/masker/src/edge/server.ts).
 */
const SERVED_OPERATIONS = [
    'addAdministrator', 'addMember', 'adoptKey', 'askErasure', 'askVeto', 'closePersonRequest', 'closeType', 'confirmErasure', 'createApp', 'createClosingGrant', 'createConversation', 'createEdgeToken', 'createEndUser', 'createKey', 'createProject', 'createSession', 'createSpace', 'deleteApp',
    'declareType', 'deleteClosingGrant', 'deleteConversation', 'deleteCurrentSession', 'deleteDocument', 'deleteEndUser', 'deleteMessage', 'deleteProject', 'deleteSpace', 'forgetFacts', 'edgeGetJob', 'edgeIngestMemory', 'edgeListIdentities', 'edgeListSpaces', 'edgeSearch', 'getApp', 'getAuthorizationServerMetadata',
    'getCurrentCredential', 'getEdgeSurface', 'getErasure', 'getErasureRecipients', 'getJob', 'getKey', 'getPersonRequest', 'listPersonRequests', 'getMaskerCertificates', 'getPolicy', 'getProtectedResourceMetadata', 'getSurface', 'ingestMemory', 'internalEdgeAdmit', 'internalEdgeAdmitSearch',
    'internalEdgeCredential', 'internalEdgeGetJob', 'internalEdgeListIdentities', 'internalEdgeListSpaces', 'internalEdgeSearch', 'internalIngestMasked', 'linkIdentities', 'listAdministrators', 'listApps',
    'listClosingGrants', 'listErasures', 'listIdentities', 'listKeys', 'listMembers', 'listProjects', 'listSpaces', 'listTypes', 'oauthAuthorize', 'oauthCallback', 'oauthConsent', 'oauthToken', 'proposeErasure', 'putPolicy', 'readChanges', 'readHistory',
    'readMaskedHistory', 'removeAdministrator', 'removeMember', 'removeUnmerge', 'revokeKey', 'revokeKeysHeldBy', 'rotateClientKey', 'search', 'sendMessage', 'unmergeIdentities', 'updateApp', 'updateProject',
    'vetoIdentities',
    ...OPENED_TOOL_NAMES.map(toolOperationId),
].sort();

/**
 * The declaration with the unit of the session's use not built, others with it, and what that unit adds named in x-gb-since
 * (tools/surface/variants/helpers.ts, before4bis1).
 */
function before4bis1Declaration(): DeclarationDocument {
    const declaration = structuredClone(describe(SURFACE));
    before4bis1(declaration);
    return declaration;
}

test('the declaration is described and emitted the same, byte for byte, every time', () => {
    const first = describe(SURFACE);
    const second = describe(SURFACE);
    assert.equal(canonical(first), canonical(second));
    const a = emit(first);
    const b = emit(second);
    for (const name of EMISSIONS) assert.equal(canonical(a[name]), canonical(b[name]), name);
});

test('canonical JSON writes every object\'s keys by their code points, as the model\'s sort_keys: a key that looks like an integer among the others, a key beyond the BMP after one below it', () => {
    const FULLWIDTH_TILDE = String.fromCodePoint(0xff5e);
    const GRINNING_FACE = String.fromCodePoint(0x1f600);
    const value: Json = { '400': 1, '2XX': 2, '200': 3, '10': 4, '9': 5, [FULLWIDTH_TILDE]: 6, [GRINNING_FACE]: 7, b: [{ '10': 'x', '9': 'y' }, [], {}], a: { k: null, j: true } };
    // What python3 writes of the same value: json.dumps(value, ensure_ascii=False, sort_keys=True, indent=1) and a newline.
    const python = ['{', ' "10": 4,', ' "200": 3,', ' "2XX": 2,', ' "400": 1,', ' "9": 5,', ' "a": {', '  "j": true,', '  "k": null', ' },', ' "b": [', '  {',
        '   "10": "x",', '   "9": "y"', '  },', '  [],', '  {}', ' ],', ` "${FULLWIDTH_TILDE}": 6,`, ` "${GRINNING_FACE}": 7`, '}', ''].join('\n');
    assert.equal(canonical(value), python);
});

test('the emissions hold no number but a safe integer, which canonical() writes as the model\'s Python does: a number is written as JavaScript writes it, and a fraction past its fixed range, 1e-7, Python writes 1e-07', () => {
    const numbers: number[] = [];
    const walk = (value: unknown): void => {
        if (typeof value === 'number') numbers.push(value);
        else if (Array.isArray(value)) value.forEach(walk);
        else if (value !== null && typeof value === 'object') Object.values(value).forEach(walk);
    };
    const documents = emit(describe(SURFACE));
    for (const name of EMISSIONS) walk(documents[name]);
    assert.ok(numbers.length > 0, 'the emissions hold numbers');
    assert.deepEqual(numbers.filter((n) => !Number.isSafeInteger(n)), []);
});

test('every operation of the declaration names the unit that builds it, and no document the emitter writes does', () => {
    const declaration = describe(SURFACE);
    assert.ok((declaration.operations as JsonObject[]).every((o) => typeof o['x-gb-unit'] === 'string'));
    const documents = emit(declaration);
    assert.deepEqual(EMISSIONS.filter((name) => canonical(documents[name]).includes('x-gb-unit')), []);
});

// The projection's consumption of x-gb-since on before4bis1's declaration, whose exchange names the session's use, in its body
// and in its answer, as what a unit not built adds.
test('the served document\'s exchange body is the schema built, its closure among it and the 4-bis/1\'s use out, and so is its answer', () => {
    const declaration = before4bis1Declaration();
    const served = emit(declaration)['openapi-served.json'] as { components: { schemas: Record<string, JsonObject> } };
    const exchange = served.components.schemas.SessionExchange;
    const built = z.toJSONSchema(SessionExchangeBound, { unrepresentable: 'any' }) as JsonObject;
    assert.deepEqual(Object.keys(exchange.properties as object).sort(), Object.keys(built.properties as object).sort());
    assert.deepEqual([exchange.required, exchange.additionalProperties], [built.required, built.additionalProperties]);
    assert.deepEqual(Object.keys(exchange.properties as object).sort(), ['clientKey', 'closeCompromise', 'nonceSalt', 'proof', 'providerToken']);
    assert.deepEqual(exchange.required, ['providerToken', 'clientKey', 'nonceSalt', 'proof']);
    assert.deepEqual(Object.keys(served.components.schemas.SessionCreated.properties as object).sort(), ['bearer', 'closure', 'expiresAt']);
    // The control: the declaration holds what the served document keeps out.
    const declared = declaration.components as { schemas: Record<string, JsonObject> };
    assert.ok('use' in (declared.schemas.SessionExchange.properties as object));
    assert.ok('use' in (declared.schemas.SessionCreated.properties as object));
});

test('the projection serves the operations built alone, consumes x-gb-since, and refuses a unit it names that is built', () => {
    const served = (declaration: DeclarationDocument, built?: readonly string[]): JsonObject[] => projectDocument(declaration, built).operations as JsonObject[];
    assert.deepEqual(served(describe(SURFACE)).map((o) => o.operationId).sort(), SERVED_OPERATIONS);
    // What a later unit adds, in before4bis1's declaration, which names it in x-gb-since: the operations served there, none
    // with it, and the unit refused once it is said to be built.
    const declaration = before4bis1Declaration();
    assert.ok((declaration.operations as JsonObject[]).some((o) => 'x-gb-since' in o), 'the world before the 4-bis/1 names what that unit adds');
    const projected = served(declaration);
    assert.deepEqual(projected.map((o) => o.operationId).sort(), ['createSession', 'deleteCurrentSession', 'getCurrentCredential', 'getJob', 'getSurface', 'internalIngestMasked', 'rotateClientKey']);
    assert.ok(projected.every((o) => !('x-gb-since' in o)));
    assert.throws(() => served(declaration, [...(declaration.built as string[]), '4-bis/1']), (error: unknown) => error instanceof ProjectionRefused
        && /createSession names 4-bis\/1 in x-gb-since, a unit built: fold it into the operation/.test((error as Error).message));
});

// @lesson -- the codes the boundary answers on any operation are one common response, its codes the problem table's list, at the default
// of every operation of the core's planes, so that each operation's description names them; the projection keeps it on each it serves.
test('the boundary\'s common response holds the problem table\'s BOUNDARY_CODES, every operation of the core\'s planes answers it at its default, and the projection keeps it on each operation served', () => {
    const declared = SURFACE.components.responses.BoundaryProblem;
    assert.ok(declared !== undefined && 'x-gb-errors' in declared);
    assert.deepEqual(declared['x-gb-errors'], [...BOUNDARY_CODES]);
    const boundary = { $ref: '#/components/responses/BoundaryProblem' };
    const document = describe(SURFACE);
    for (const o of document.operations as JsonObject[]) {
        const answered = (o.responses as JsonObject).default;
        if (o['x-gb-plane'] === 'edge') assert.deepEqual(answered, { $ref: '#/components/responses/EdgeProblem' }, String(o.operationId));
        else assert.deepEqual(answered, boundary, String(o.operationId));
    }
    const served = projectDocument(document).operations as JsonObject[];
    assert.deepEqual(served.map((o) => o.operationId).sort(), SERVED_OPERATIONS);
    for (const o of served) {
        assert.deepEqual((o.responses as JsonObject).default, o['x-gb-plane'] === 'edge' ? { $ref: '#/components/responses/EdgeProblem' } : boundary, String(o.operationId));
    }
});

// @lesson -- red with a projection that follows a parameter's $ref one hop: a parameter a later unit brings, reached through two, stays in
// the served document.
test('the projection follows a parameter\'s $ref whole: one a later unit brings is taken out through any number of hops, and a chain that comes back to itself names none', () => {
    const declaration = structuredClone(describe(SURFACE)) as JsonObject & { operations: JsonObject[]; components: JsonObject };
    const parameters = declaration.components.parameters as Record<string, unknown>;
    const getJob = declaration.operations.find((o) => o.operationId === 'getJob') as JsonObject;
    const refsOf = (o: JsonObject | undefined) => ((o?.parameters ?? []) as JsonObject[]).map((p) => p.$ref);
    const served = () => (projectDocument(declaration as unknown as DeclarationDocument).operations as JsonObject[]).find((o) => o.operationId === 'getJob');
    // A unit not built, here said to bring a parameter the job's state holds, the request proof, for the walk: the walk is the
    // projection's whatever unit brings the parameter, so it runs on SURFACE's declaration, whose job's state names no later unit
    // of its own, rather than on before4bis1's.
    getJob['x-gb-since'] = { '4-bis/3': { parameters: ['GB-Request-Proof'] } };
    // the control: one hop from its component, taken out
    assert.deepEqual(refsOf(served()), ['#/components/parameters/ProjectId', '#/components/parameters/JobId', '#/components/parameters/Fields']);
    // the same parameter reached through three hops, each a component of its own
    parameters.RequestProofAlias = { $ref: '#/components/parameters/RequestProof' };
    parameters.RequestProofAliasOfAlias = { $ref: '#/components/parameters/RequestProofAlias' };
    (getJob.parameters as JsonObject[])[2] = { $ref: '#/components/parameters/RequestProofAliasOfAlias' };
    assert.deepEqual(refsOf(served()), ['#/components/parameters/ProjectId', '#/components/parameters/JobId', '#/components/parameters/Fields'], 'taken out through three hops');
    // a chain that comes back to itself names no parameter: kept, and the gate says what it is (tools/surface/rules.ts, walkRefs)
    parameters.Loop = { $ref: '#/components/parameters/LoopBack' };
    parameters.LoopBack = { $ref: '#/components/parameters/Loop' };
    (getJob.parameters as JsonObject[]).push({ $ref: '#/components/parameters/Loop' });
    assert.deepEqual(refsOf(served()).at(-1), '#/components/parameters/Loop');
});

test('a projection that would change a component another operation holds too is refused, rather than projected for both', () => {
    const declaration = structuredClone(describe(SURFACE)) as JsonObject & { operations: JsonObject[] };
    const createSession = declaration.operations.find((o) => o.operationId === 'createSession') as JsonObject;
    // A later unit that takes a member out of the exchange's answer: a unit not built, here said to add its `use`. The refusal is
    // the projection's whatever unit changes the component, so it runs on SURFACE's declaration, whose exchange names no later
    // unit of its own, rather than on before4bis1's.
    createSession['x-gb-since'] = { '4-bis/3': { responses: { '201': ['use'] } } };
    // the control: the answer the exchange alone holds, projected without that member
    const alone = projectDocument(declaration as unknown as DeclarationDocument).components as { schemas: Record<string, JsonObject> };
    assert.deepEqual(Object.keys(alone.schemas.SessionCreated.properties as object).sort(), ['bearer', 'closure', 'expiresAt']);
    // The logout made to answer the exchange's own answer: the `use` would be taken out of it for both.
    const logout = declaration.operations.find((o) => o.operationId === 'deleteCurrentSession') as JsonObject;
    (logout.responses as JsonObject)['200'] = structuredClone((createSession.responses as JsonObject)['201']);
    assert.throws(() => projectDocument(declaration as unknown as DeclarationDocument), (error: unknown) => error instanceof ProjectionRefused
        && /the component SessionCreated is held by the operation deleteCurrentSession as well/.test((error as Error).message));
});

test('every code of the problem table answers the table\'s members, its action one of the problem\'s; the boundary\'s are of the table, the retired ones not', () => {
    for (const [code, spec] of Object.entries(PROBLEMS)) {
        assert.ok((ACTIONS as readonly string[]).includes(spec.action), code);
        assert.deepEqual(problemOf(code as keyof typeof PROBLEMS), {
            type: `/v1/problems/${code}`, title: spec.title, status: spec.status, code, action: spec.action, retryable: spec.retryable, nextStep: spec.nextStep,
        });
        assert.match(code, /^[a-z][a-z0-9_]*$/);
    }
    for (const code of BOUNDARY_CODES) assert.ok(code in PROBLEMS, code);
    for (const code of Object.keys(NOT_ON_THE_WIRE)) assert.ok(!(code in PROBLEMS), `${code} left the wire`);
    for (const renamed of ['cluster_not_found', 'cluster_rekeying', 'invalid_body']) assert.ok(renamed in NOT_ON_THE_WIRE, renamed);
});

// @lesson -- red with a 202 that declares no `status`: open, it takes `status: { unexpected: 42 }` as well as 'Accepted'. Each of its forms
// declares it, the constant.
test('the ingest\'s 202 declares its status, the constant Accepted: another value, or none, is refused', () => {
    const accepted = { status: 'Accepted', jobId: `job_${'a'.repeat(32)}`, state: 'queued', repeated: false };
    assert.equal(JobAccepted.safeParse(accepted).success, true);
    for (const status of [{ unexpected: 42 }, 'accepted', 'Queued', null]) {
        assert.equal(JobAccepted.safeParse({ ...accepted, status }).success, false, JSON.stringify(status));
    }
    const { status: _status, ...without } = accepted;
    assert.equal(JobAccepted.safeParse(without).success, false, 'a 202 without its status');
    const declared = describe(SURFACE).components as { schemas: Record<string, JsonObject> };
    for (const form of declared.schemas.JobAccepted.oneOf as JsonObject[]) {
        assert.deepEqual((form.properties as Record<string, JsonObject>).status.const, 'Accepted');
        assert.ok((form.required as string[]).includes('status'));
    }
});

// @lesson -- red with the 202's document and version two members of their own: its parser takes half a receipt, the version or the
// document alone, which a client reads as none.
test('@lesson the ingest\'s 202 names the document and the version received both or neither, its parser and its JSON form alike, and a job\'s read selects each alone', () => {
    const accepted = { status: 'Accepted', jobId: `job_${'a'.repeat(32)}`, state: 'queued', repeated: false };
    const documentId = `doc_${'b'.repeat(32)}`;
    const forms: ReadonlyArray<readonly [string, JsonObject, boolean]> = [
        ['both', { ...accepted, documentId, version: 1 }, true], ['both, the version 0 of a page overtaken', { ...accepted, documentId, version: 0 }, true],
        ['neither', accepted, true], ['the document alone', { ...accepted, documentId }, false], ['the version alone', { ...accepted, version: 1 }, false],
        ['the version 0 alone', { ...accepted, version: 0 }, false],
    ];
    const declared = describe(SURFACE).components as { schemas: Record<string, JsonObject> };
    const resolve = resolverOf({ components: declared } as unknown as Json);
    for (const [what, body, holds] of forms) {
        assert.equal(JobAccepted.safeParse(body).success, holds, `the parser, ${what}`);
        assert.equal(validate(body as Json, declared.schemas.JobAccepted as Json, resolve).length === 0, holds, `the JSON form, ${what}`);
    }
    for (const fields of [{ documentId }, { version: 1 }]) assert.equal(Job.safeParse({ jobId: accepted.jobId, state: 'queued', ...fields }).success, true, JSON.stringify(fields));
});

test('a JSON Pointer as RFC 6901 writes it: each segment escaped, the empty pointer for the document itself', () => {
    assert.equal(jsonPointer([]), '');
    assert.equal(jsonPointer(['source', 'entityAnchors', 1]), '/source/entityAnchors/1');
    assert.equal(jsonPointer(['a/b', 'c~d', '']), '/a~1b/c~0d/');
});

test('a schema is noted once, and a component where it is defined: noting one where it is embedded is refused', () => {
    const noted = annotate(z.string(), { description: 'once' });
    assert.throws(() => annotate(noted, { description: 'twice' }), /a schema noted twice/);
    const defined = component('SurfaceTestComponent', z.strictObject({ a: z.string() }));
    assert.throws(() => annotate(defined, { description: 'embedded' }), /a component noted where it is embedded: SurfaceTestComponent/);
    assert.throws(() => component('SurfaceTestComponent', defined), /a schema registered twice as a component/);
});

// @lesson -- red with an issue of a member its object does not declare naming it, or naming none of them (packages/surface/src/problems.ts,
// schemaIssueList): zod writes the name into its message, and a refusal that names no place leaves a client nothing to mend by.
test('@lesson a schema\'s issues send back nothing the request wrote: each member its object does not declare an issue of its own, by its place among the object\'s members from 0, in four scripts and in both of zod\'s APIs, integer-like names first as JSON.parse lists them; an enum\'s value received by the schema\'s words; a schema\'s own message stays', () => {
    const issue = (path: string, position: number) => ({ path, code: 'unrecognized_keys', message: `the member at place ${position}, from 0, is none the object declares`, position });
    for (const name of ['velmorande', 'тевашорн', '泽瓦洛岚', 'زيفالورن']) {
        const body = { a: 'x', [name]: `${name}-value`, b: { q: 1, [name]: 1 }, 7: 0 };
        const v4 = z.strictObject({ a: z.string(), b: z.strictObject({ q: z.number() }) }).safeParse(body);
        const v3 = z3.object({ a: z3.string(), b: z3.object({ q: z3.number() }).strict() }).strict().safeParse(body);
        assert.ok(!v4.success && !v3.success);
        for (const issues of [v4.error.issues, v3.error.issues]) {
            assert.ok(issues.every((zodIssue) => zodIssue.message.includes(name)), 'zod wrote the name into its messages');
            const named = schemaIssueList(issues, body);
            // JSON.parse and Object.keys list the integer-like name first: the body's members are 7, a, the name, b.
            assert.deepEqual(named, [issue('/b', 1), issue('', 0), issue('', 2)], name);
            assert.ok(!JSON.stringify(named).includes(name), `${name}: ${JSON.stringify(named)}`);
        }
    }
    const canary = 'CANARYq7Zx';
    const enum3 = z3.enum(['red', 'blue']).safeParse(canary);
    const own3 = z3.enum(['red', 'blue'], { message: 'a colour is red or blue' }).safeParse(canary);
    const enum4 = z.enum(['red', 'blue']).safeParse(canary);
    assert.ok(!enum3.success && !own3.success && !enum4.success);
    assert.ok(enum3.error.issues[0]!.message.includes(canary), 'zod v3 wrote the value it received into its message');
    for (const issues of [enum3.error.issues, enum4.error.issues]) assert.ok(!JSON.stringify(schemaIssueList(issues, canary)).includes(canary));
    assert.deepEqual(schemaIssueList(enum3.error.issues, canary), [{ path: '', code: 'invalid_enum_value', message: "Invalid enum value. Expected 'red' | 'blue'" }]);
    assert.deepEqual(schemaIssueList(own3.error.issues, canary).map((i) => i.message), ['a colour is red or blue'], "a schema's own message stays");
});

test('@lesson the masker\'s certificates are declared as gbkey/1 texts, which they are, never as JSON objects, which every true certificate fails: a certificate and a revocation signed by a test anchor are taken, an object refused', () => {
    const anchor = mintTestAnchor();
    const { publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const certificate = certify(anchor.principal, publicKey, { env: 'dev', use: 'ingress-p256', ver: 1, nbf: 1_700_000_000, exp: 1_800_000_000 });
    const revocation = signRevocation(anchor.recovery, anchor.principal.kid);
    assert.ok(Certificates.safeParse({ certificates: [certificate] }).success);
    assert.ok(Certificates.safeParse({ certificates: [certificate, certificate], rootRevocations: [revocation] }).success);
    // A certificate as an object, which no certificate is; and a text that is not two base64url segments.
    for (const odd of [{ certificates: [{ typ: 'gbkey/1' }] }, { certificates: [certificate.replace('.', '')] }, { certificates: [`${certificate}.x`] },
        { certificates: [certificate], rootRevocations: [{}] }, { certificates: [`${certificate}=`] }]) {
        assert.ok(!Certificates.safeParse(odd).success, JSON.stringify(odd).slice(0, 80));
    }
    // The grammar's bounds are the format's (packages/anchor, MAX_PAYLOAD_BYTES and SIGNATURE_BYTES): a payload at its most, and one byte past.
    const signature = encodeBase64url(new Uint8Array(SIGNATURE_BYTES));
    assert.match(`${encodeBase64url(new Uint8Array(MAX_PAYLOAD_BYTES))}.${signature}`, GBKEY_COMPACT);
    assert.doesNotMatch(`${encodeBase64url(new Uint8Array(MAX_PAYLOAD_BYTES + 1))}.${signature}`, GBKEY_COMPACT);
    assert.doesNotMatch(`${encodeBase64url(new Uint8Array(8))}.${encodeBase64url(new Uint8Array(SIGNATURE_BYTES - 1))}`, GBKEY_COMPACT);
});

test('@lesson every operation that takes GB-End-User declares end_user_not_found, the refusal of an id no row of the key\'s app holds, a planned one too', () => {
    const operations = SURFACE.operations as unknown as JsonObject[];
    const named = operations.filter((o) => ((o.parameters ?? []) as JsonObject[]).some((p) => p.$ref === '#/components/parameters/EndUser'));
    assert.ok(named.length >= 10, `${named.length} operations take GB-End-User`);
    for (const operation of named) assert.ok((operation['x-gb-errors'] as string[]).includes('end_user_not_found'), operation.operationId as string);
});

// @lesson -- red with a filter's value said to be masked as a question is (operations/tools.ts, schemas/tools.ts): the masker asks it as the
// rows that hold it write it, where they write it one way.
test('@lesson how a tool\'s clear words are masked is said of its operation and of its payload alike: as a question\'s, and a filter\'s value as its rows write it of the tool that takes filters, and of no other', () => {
    const { schemas } = describe(SURFACE).components as unknown as { readonly schemas: Readonly<Record<string, { readonly description?: string }>> };
    const said = OPENED_TOOL_NAMES.map((name) => {
        const operation = SURFACE.operations.find((o) => o.operationId === toolOperationId(name))!;
        const words = [operation.description ?? '', schemas[operation['x-gb-sealed-payload']!.split('/').at(-1)!]?.description ?? ''];
        return [name, words.every((text) => text.includes('a question')), words.filter((text) => text.includes("a filter's value, of a field or of a column, as its rows write it")).length] as const;
    });
    assert.deepEqual(said, OPENED_TOOL_NAMES.map((name) => [name, true, name === 'records' ? 2 : 0]));
});

// @lesson -- red with the job's fields bound below a list a read declares (packages/masker-wire/src/edge.ts, JOB_FIELDS_MAX_CHARACTERS): a
// client's own fields, each once, refused for their length.
test('@lesson the bound on `?fields=` holds every list a read that takes it declares, each field once and comma separated, and no more: the longest such list', () => {
    for (const name of ['openapi-core.json', 'openapi-edge.json']) {
        const document = JSON.parse(readFileSync(new URL(`../emitted/${name}`, import.meta.url), 'utf8')) as { paths: Record<string, Record<string, { parameters?: Array<{ $ref?: string }>; 'x-gb-fields'?: string[] }>> };
        const lists = Object.values(document.paths).flatMap((path) => Object.values(path))
            .filter((operation) => (operation.parameters ?? []).some((parameter) => parameter.$ref === '#/components/parameters/Fields'))
            .map((operation) => (operation['x-gb-fields'] ?? []).join(','));
        assert.ok(lists.length >= 1, `${name}: a read takes its fields`);
        assert.equal(Math.max(...lists.map((list) => list.length)), JOB_FIELDS_MAX_CHARACTERS, name);
    }
    assert.equal(PARAMETERS.Fields.schema.maxLength, JOB_FIELDS_MAX_CHARACTERS, 'the parameter its declaration');
});

// @lesson -- red with the presentation's public schema one object of members each optional (schemas/common.ts, Presentation, FamilyExit):
// a reply asked in clear with no family's exit took it, and so did a family on request naming a level and one forbidden naming none.
test('@lesson a reply\'s presentation as the public contract reads it, by its case: asked in clear, every family\'s exit; a family forbidden, the levels that forbid it; one on request, none; the masker\'s answers taken as they are, by the declaration and its emission alike', () => {
    const resolve = resolverOf(JSON.parse(readFileSync(new URL('../emitted/openapi-core.json', import.meta.url), 'utf8')) as Json);
    const takes = (name: 'Presentation' | 'FamilyExit', value: unknown): boolean => {
        const declared = (name === 'Presentation' ? Presentation : FamilyExit).safeParse(value).success;
        const emitted = validate(value as Json, { $ref: `#/components/schemas/${name}` }, resolve).length === 0;
        assert.equal(emitted, declared, `${name}, the emission as the declaration: ${JSON.stringify(value).slice(0, 100)}`);
        return declared;
    };
    const families = familyExits({ forbidden: ['PERSON', 'CARD'], key: null, app: null, host: null });
    const clear = { requested: 'app_encrypted.v1', effective: 'masked', degradedReason: 'MODE_UNSUPPORTED', families };
    for (const [name, value] of [
        ['Presentation', clear],
        ['Presentation', { requested: 'app_encrypted.v1', effective: 'masked', degradedReason: 'HOST_UNVERIFIED', families: familyExits({ forbidden: [], key: 'forbidden', app: null, host: 'unverified' }) }],
        ['Presentation', { requested: 'masked', effective: 'masked' }],
        ['FamilyExit', families.PERSON], ['FamilyExit', { exit: 'forbidden', by: ['project', 'key', 'app', 'host'] }], ['FamilyExit', families.EMAIL],
    ] as const) assert.equal(takes(name, value), true, `taken: ${JSON.stringify(value).slice(0, 100)}`);
    const { EMAIL: _email, ...missing } = families;
    for (const [name, value] of [
        ['Presentation', { requested: 'app_encrypted.v1', effective: 'masked', degradedReason: 'MODE_UNSUPPORTED' }],
        ['FamilyExit', { exit: 'on_request', by: ['project'] }],
        ['FamilyExit', { exit: 'forbidden' }],
        ['FamilyExit', { exit: 'forbidden', by: [] }],
        ['Presentation', { ...clear, families: missing }],
        ['Presentation', { ...clear, families: { ...families, PERSON: { exit: 'forbidden' } } }],
    ] as const) assert.equal(takes(name, value), false, `refused: ${JSON.stringify(value).slice(0, 100)}`);
});

/** The values each member of `names` may hold under a schema, its `$ref`s followed, through each of its unions: its const or its enum. */
function memberValues(schema: Json | undefined, resolve: Resolver, names: readonly string[], seen = new Set<unknown>()): Map<string, Set<Json>> {
    const out = new Map(names.map((name) => [name, new Set<Json>()]));
    const walk = (node: Json | undefined): void => {
        if (!isObject(node) || seen.has(node)) return;
        seen.add(node);
        if (typeof node.$ref === 'string') walk(resolve(node.$ref));
        for (const key of ['oneOf', 'anyOf', 'allOf'] as const) if (Array.isArray(node[key])) for (const branch of node[key] as Json[]) walk(branch);
        const properties = isObject(node.properties) ? node.properties : {};
        for (const name of names) {
            const member = properties[name];
            const read = isObject(member) && typeof member.$ref === 'string' ? resolve(member.$ref) : member;
            if (isObject(read) && 'const' in read) out.get(name)!.add(read.const);
            if (isObject(read) && Array.isArray(read.enum)) for (const value of read.enum) out.get(name)!.add(value);
        }
    };
    walk(schema);
    return out;
}

// @lesson -- red with the presentation's public contract wider than what the channel writes: a reason no path has (a negotiation of the
// encryption) and a mode no path has (a private link) among its enums, and shapes it never writes taken: a reply asked masked with a reason
// or another mode, one asked in clear with a mode other than its own, or masked with no reason.
test('@lesson every presentation the channel writes is taken by the declaration and its emission alike, a shape it never writes refused; the reasons and the modes the contract names are exactly the ones it writes', () => {
    const resolve = resolverOf(JSON.parse(readFileSync(new URL('../emitted/openapi-core.json', import.meta.url), 'utf8')) as Json);
    const takes = (value: unknown): boolean => {
        const declared = Presentation.safeParse(value).success;
        assert.equal(validate(value as Json, { $ref: '#/components/schemas/Presentation' }, resolve).length === 0, declared, `the emission as the declaration: ${JSON.stringify(value).slice(0, 100)}`);
        return declared;
    };
    // Every policy a call can carry, as the masker's suite walks them (services/masker/src/calls/exit.test.ts), on both paths, rendered or not.
    const forbidden: ReadonlyArray<readonly ExitFamily[]> = [[], ['PERSON'], EXIT_FAMILIES];
    const policies = forbidden.flatMap((families) => ([null, 'on_request', 'forbidden'] as const).flatMap((key) => ([null, 'approved', 'unverified'] as const)
        .map((host) => ({ forbidden: families, key, app: null, host }))));
    const written = (['masked', 'clear'] as const).flatMap((consent) => policies.flatMap((policy) => ([TLS_CLEAR, SEALED_CLEAR] as const).flatMap((mode) => [true, false]
        .map((renders) => exitsOf(consent, policy, mode, renders).presentation))));
    for (const presentation of written) assert.equal(takes(presentation), true, `taken: ${JSON.stringify(presentation).slice(0, 100)}`);
    const named = memberValues({ $ref: '#/components/schemas/Presentation' }, resolve, ['requested', 'effective', 'degradedReason']);
    const reasons = new Set(written.flatMap((p) => ('degradedReason' in p ? [p.degradedReason] : [])));
    assert.deepEqual([...named.get('degradedReason')!].sort(), [...reasons].sort(), 'the reasons, the channel\'s');
    assert.deepEqual([...new Set([...named.get('requested')!, ...named.get('effective')!])].sort(), [...new Set(written.flatMap((p) => [p.requested, p.effective]))].sort(),
        'the modes, the channel\'s');
    const families = familyExits({ forbidden: [], key: null, app: null, host: null });
    for (const value of [
        { requested: 'masked', effective: 'tls_clear' }, { requested: 'masked', effective: 'masked', degradedReason: 'MODE_UNSUPPORTED' },
        { requested: TLS_CLEAR, effective: SEALED_CLEAR, families }, { requested: SEALED_CLEAR, effective: TLS_CLEAR, families },
        { requested: TLS_CLEAR, effective: 'masked', families }, { requested: SEALED_CLEAR, effective: 'masked', degradedReason: 'ENCRYPTION_NEGOTIATION_FAILED', families },
        { requested: 'private_link', effective: 'private_link' }, { requested: 'masked', effective: 'private_link' },
    ]) assert.equal(takes(value), false, `refused: ${JSON.stringify(value).slice(0, 100)}`);
});

// @lesson -- red with the values beside a row's statement left out of the row's public contract (schemas/content.ts, SearchRow's besideValues):
// a client reading a row by its schema refuses the row the masker rendered in clear.
test('@lesson a search\'s row rendered in clear as the public contract reads it: beside the values that stand beside its statement, their values, each a TagValue, by the declaration and its emission alike; a value of another shape refused', () => {
    const resolve = resolverOf(JSON.parse(readFileSync(new URL('../emitted/openapi-core.json', import.meta.url), 'utf8')) as Json);
    const fee = '[AMOUNT_0123456789abcdef_1]';
    const row = { writtenAt: '2026-03-05', order: 1, source: 'said', speaker: 'person', mine: false, app: null, host: null, version: 1, day: '2026-03-05', dayIs: 'stated',
        displaced: null, alsoSaid: [], text: 'TEST the fee of berth one.',
        not_compared: [{ field: 'fee', value: fee, by: `doc_${'0'.repeat(32)}`, day: '2026-03-02', writer: 'person' }] };
    const takes = (value: unknown): boolean => {
        const declared = SearchRow.safeParse(value).success;
        assert.equal(validate(value as Json, { $ref: '#/components/schemas/SearchRow' }, resolve).length === 0, declared, `the emission as the declaration: ${JSON.stringify(value).slice(0, 100)}`);
        return declared;
    };
    assert.deepEqual([takes(row), takes({ ...row, besideValues: [{ tag: fee, value: 'USD 120.00' }] }), takes({ ...row, besideValues: [{ tag: fee, reason: 'not_held' }] })],
        [true, true, true], 'masked; its values beside it in clear, a value or why it stays a tag');
    assert.deepEqual([takes({ ...row, besideValues: [{ tag: fee }] }), takes({ ...row, besideValues: fee })], [false, false], 'a value of another shape');
});

// @lesson -- red with a listed Space's release left out of the contract, or optional there (schemas/projects.ts, ReadableSpace): a client
// reading the list by its schema takes a Space that says no release, and an MCP host learns it only after it asks.
test('@lesson a Space of the list as the public contract reads it: its release beside it, a name\'s family each, on_request or forbidden, as the key\'s view says it; a Space without it, a family left out, a level no switch has refused, by the declaration and its emission alike', () => {
    const document = JSON.parse(readFileSync(new URL('../emitted/openapi-core.json', import.meta.url), 'utf8')) as { components: { schemas: Record<string, { properties: Record<string, unknown> }> } };
    const resolve = resolverOf(document as unknown as Json);
    const takes = (space: unknown): boolean => {
        const declared = ReadableSpace.safeParse(space).success;
        const emitted = validate(space as Json, { $ref: '#/components/schemas/ReadableSpace' }, resolve).length === 0;
        assert.equal(emitted, declared, `the emission as the declaration: ${JSON.stringify(space)}`);
        return declared;
    };
    const spaceId = `space_${'0'.repeat(24)}`;
    const release = nameRelease(['ORGANIZATION']);
    assert.deepEqual([takes({ spaceId, name: 'A Space', release }), takes({ spaceId, name: 'A Space', release: nameRelease([]) })], [true, true]);
    const { ORGANIZATION: _organization, ...missing } = release;
    assert.deepEqual([takes({ spaceId, name: 'A Space' }), takes({ spaceId, name: 'A Space', release: missing }), takes({ spaceId, name: 'A Space', release: { ...release, PERSON: 'allowed' } })],
        [false, false, false], 'no release, a family left out, a level no switch has');
    const { schemas } = document.components;
    assert.deepEqual([schemas.ReadableSpace!.properties.release, schemas.Credential!.properties.release], [{ $ref: '#/components/schemas/NameRelease' }, { $ref: '#/components/schemas/NameRelease' }],
        'the key\'s view\'s release, one component');
});

// @lesson -- red with the memory a fact replaces held to a document's id alone in the public contract (schemas/content.ts, TurnMemory): a client
// reading a turn's reply by its schema refuses the correction of a fact its thread listed, which names that fact by its id.
test('@lesson a turn\'s memory names what a fact and a gesture\'s copy replace by the id the turn showed it by, a row\'s document or a fact\'s of the reserved form; a client\'s memory id, a source\'s id or a version refused, by the declaration and its emission alike', () => {
    const resolve = resolverOf(JSON.parse(readFileSync(new URL('../emitted/openapi-core.json', import.meta.url), 'utf8')) as Json);
    const fact = `8${'a'.repeat(31)}`;
    const takes = (replaces: unknown): boolean => {
        const memory = {
            offered: true, remembered: [{ memoryId: `9${'b'.repeat(31)}`, text: 'The key hangs in the shed.', published: false, readers: 'you', replaces, replacement: 'bound' }],
            publication: { memoryId: `a${'c'.repeat(31)}`, from: `9${'b'.repeat(31)}`, text: 'The key hangs in the shed.', readers: 'members', replaces, replacement: 'bound' },
        };
        const declared = TurnMemory.safeParse(memory).success;
        const emitted = validate(memory as Json, { $ref: '#/components/schemas/TurnMemory' }, resolve).length === 0;
        assert.equal(emitted, declared, `the emission as the declaration: ${JSON.stringify(replaces)}`);
        return declared;
    };
    assert.deepEqual([{ document: `doc_${'d'.repeat(32)}`, because: 'changed' }, { document: fact, because: 'wrong' }].map(takes), [true, true], 'a row\'s document, a fact\'s id');
    assert.deepEqual([{ document: `0${'a'.repeat(31)}`, because: 'wrong' }, { document: `mem_${fact}`, because: 'wrong' }, { document: fact, because: 'wrong', version: 1 },
        { document: fact.toUpperCase(), because: 'wrong' }].map(takes), [false, false, false, false], 'a client\'s id, a source\'s, a version, capitals');
});

// @lesson -- the deepest answer a client reads of the core's is the description it serves: held here to half the depth a client reads,
// so that a declaration growing toward ANSWER_MOST_DEPTH goes red where it is written, never at a client that refuses it.
test('every document the core serves, and the MCP view, nests at most half of ANSWER_MOST_DEPTH lists and objects', () => {
    for (const name of ['openapi-served.json', 'openapi-edge-served.json', 'mcp.json']) {
        const document: unknown = JSON.parse(readFileSync(new URL(`../emitted/${name}`, import.meta.url), 'utf8'));
        assert.ok(nesting(document, ANSWER_MOST_DEPTH) <= ANSWER_MOST_DEPTH / 2, name);
    }
});

// @lesson -- red with the chat's turn or its history a tool of the MCP view (operations/content.ts, x-gb-mcp): a tool the product does
// not have, listed to every host that reads the view.
test('@lesson the chat\'s turn and its history are no MCP tool: sendMessage, readMaskedHistory and readHistory declare none, and the MCP view holds no tool of theirs', () => {
    const ids = new Set(['sendMessage', 'readMaskedHistory', 'readHistory']);
    const declared = SURFACE.operations.filter((o) => ids.has(o.operationId));
    assert.equal(declared.length, ids.size, 'the control: each is declared');
    assert.deepEqual(declared.filter((o) => o['x-gb-mcp'] !== false).map((o) => o.operationId), []);
    const view = emit(describe(SURFACE))['mcp.json'] as unknown as { readonly tools: ReadonlyArray<{ readonly name: string; readonly operations: ReadonlyArray<{ readonly operationId: string }> }> };
    assert.ok(view.tools.length > 0, 'the control: the view holds tools');
    assert.deepEqual(view.tools.filter((tool) => tool.operations.some((o) => ids.has(o.operationId))).map((tool) => tool.name), []);
});

// @lesson -- red with a tuple written as zod writes it (describe.ts, normalise), `items: false` beside the maxItems that says it; with its
// length left out, so that a record of one place or of three passes the public schema; or with a tuple written whose length, there or as its
// parse reads it, is not its places: of a rest, of an optional place or one with a default, or with a bound of its own. Red with the `items`
// of a list taken away where its note names places.
test('@lesson a tuple is written as its places, minItems and maxItems their count: its places taken, a list one short or one past them refused; a tuple of a rest or of an optional place refused', () => {
    const declared = (schema: z.ZodType) => describe({ ...SURFACE, components: { ...SURFACE.components, schemas: { ...SURFACE.components.schemas, TestPair: schema } } });
    const written = (schema: z.ZodType) => (declared(schema).components as { schemas: Record<string, Json> }).schemas.TestPair!;
    const pair = written(z.tuple([z.string(), z.number()]));
    assert.deepEqual(pair, { type: 'array', prefixItems: [{ type: 'string' }, { type: 'number' }], minItems: 2, maxItems: 2 });
    const places = { prefixItems: [{ type: 'string' }] };
    assert.deepEqual(written(annotate(z.array(z.string()), places)), { type: 'array', items: { type: 'string' }, ...places });
    const resolve = resolverOf({});
    assert.deepEqual([['one', 2], ['one'], ['one', 2, 3], [2, 'one']].map((list) => validate(list, pair, resolve).length === 0), [true, false, false, false]);
    for (const [what, schema] of [
        ['a rest', z.tuple([z.string()], z.number())], ['an optional place', z.tuple([z.string(), z.number().optional()])],
        ['a default', z.tuple([z.string(), z.number().default(1)])], ['a default read as it is given', z.tuple([z.string(), z.number().prefault(1).nullable()])],
        ['a place read as an optional one', z.tuple([z.string(), z.unknown().pipe(z.number().optional())])], ['a bound of its own', z.tuple([z.string(), z.string()]).check(z.maxLength(5))],
        ['a rest its note hides', annotate(z.tuple([z.string()], z.number()), { maxItems: 1 })],
    ] as const) {
        assert.throws(() => declared(schema), (error: unknown) => error instanceof DeclarationRefused && error.message.startsWith('a tuple with a rest or an optional place'), what);
    }
});

// @lesson -- red with the emitter's normalisations made as zod calls its `override`, on a component embedded with a note before its parts, so
// that a part is read in zod's own form (describe.ts, normalise); and with an exclusive union not said so by its definition (zod.ts,
// exclusive). Red with a bound the place gives taken away beside the `$ref`: no document would hold it, and gate 16 would not refuse it.
test('@lesson a component embedded with a note is its $ref and the note, itself written as anywhere; a bound its place gives it stays beside the $ref', () => {
    const part = component('TestPart', z.strictObject({ name: z.literal('a') }));
    const forms: ReadonlyArray<readonly [z.ZodType, Json]> = [
        [z.number().int().min(0), { type: 'integer', minimum: 0 }], [z.number().int().nullable(), { type: ['integer', 'null'] }], [z.iso.datetime(), { type: 'string', format: 'date-time' }],
        [z.string().nullable(), { type: ['string', 'null'] }], [z.tuple([z.number().int()]).nullable(), { type: ['array', 'null'], prefixItems: [{ type: 'integer' }], minItems: 1, maxItems: 1 }],
        [z.tuple([z.string()]), { type: 'array', prefixItems: [{ type: 'string' }], minItems: 1, maxItems: 1 }],
        [annotate(z.string().nullable(), { enum: ['a'] }), { type: ['string', 'null'], enum: ['a', null] }],
        [z.record(z.iso.datetime(), z.number().int()), { type: 'object', propertyNames: { type: 'string', format: 'date-time' }, additionalProperties: { type: 'integer' } }],
        [z.array(z.intersection(z.number(), z.number().int())), { type: 'array', items: { allOf: [{ type: 'number' }, { type: 'integer' }] } }],
        [annotatedRef(part, { description: 'There.' }).nullable(), { anyOf: [{ $ref: '#/components/schemas/TestPart', description: 'There.' }, { type: 'null' }] }],
        [z.strictObject({ none: z.never().optional() }), { type: 'object', properties: { none: false }, additionalProperties: false }],
        [exclusive([part, z.string()]), { oneOf: [{ $ref: '#/components/schemas/TestPart' }, { type: 'string' }] }],
    ];
    const written = (id: string, form: z.ZodType, place: z.ZodType) => {
        const schemas = { ...SURFACE.components.schemas, TestPart: part, [id]: form, TestHolder: z.strictObject({ place }) };
        const document = describe({ ...SURFACE, components: { ...SURFACE.components, schemas } }).components as { schemas: Record<string, { properties: { place: { [word: string]: Json } } }> };
        return [document.schemas[id], document.schemas.TestHolder!.properties.place] as const;
    };
    for (const [i, [form, json]] of forms.entries()) {
        const id = `TestNoted${i}`;
        component(id, form);
        assert.deepEqual(written(id, form, annotatedRef(form, { description: 'Here.' })), [json, { $ref: `#/components/schemas/${id}`, description: 'Here.' }], JSON.stringify(json));
    }
    const name = component('TestName', z.string().max(9));
    assert.deepEqual(written('TestName', name, name.max(2)), [{ type: 'string', maxLength: 9 }, { $ref: '#/components/schemas/TestName', maxLength: 2 }]);
});

/** Every schema `value` holds, itself, its parts and theirs, one it gives when it is asked (`z.lazy`) too, each once. */
function schemasIn(value: unknown, seen: Set<unknown> = new Set()): z.ZodType[] {
    if (value === null || typeof value !== 'object' || seen.has(value)) return [];
    seen.add(value);
    const held = value instanceof z.ZodLazy ? [value.unwrap()] : Object.values(value instanceof z.ZodType ? value._zod.def : value);
    const parts = held.flatMap((part) => schemasIn(part, seen));
    return value instanceof z.ZodType ? [value, ...parts] : parts;
}

// @lesson -- red with a text's bound counted as zod's v4 form counts it, in code points (units.ts): a project's name of two emoji, four units
// where three are the least, refused, and one of 199 letters and an emoji, a unit past the most, taken. Red with an issue of another form than
// zod's own for the same length; with what is checked after it left unread, or read where the bound aborts; with what is no text not left to
// zod, which counts a list's entries; and with a length bounded on what is neither a text nor a list, as a nullable, where no document writes
// the bound.
test('@lesson every bound of a length in the surface counts a text\'s UTF-16 units: of the declaration and of each schema its modules export, a text of emoji as long as the bound taken by it, one unit past it refused by it, given in a list\'s place too', async () => {
    const folder = new URL('./schemas/', import.meta.url);
    const modules = await Promise.all(readdirSync(folder).filter((file) => file.endsWith('.ts')).map((file) => import(new URL(file, folder).href) as Promise<object>));
    const units = (n: number) => '\u{1F600}'.repeat(n >> 1) + 'a'.repeat(n % 2);
    const bounds = { string: 0, array: 0 };
    for (const bounded of schemasIn([SURFACE, ...modules.map((module) => ({ ...module }))])) {
        const { type, checks } = bounded._zod.def as { readonly type: string; readonly checks?: ReadonlyArray<{ readonly _zod: { readonly def: { minimum?: number; maximum?: number; length?: number } } }> };
        for (const { _zod: { def: { minimum, maximum, length } } } of checks ?? []) {
            if (minimum === undefined && maximum === undefined && length === undefined) continue;
            assert.ok(type === 'string' || type === 'array', `a length bounded on a schema of the kind ${type}`);
            const told = (n: number) => (bounded.safeParse(units(n)).error?.issues ?? []).filter((issue) => (issue.code === 'too_small' && issue.minimum === (minimum ?? length))
                || (issue.code === 'too_big' && issue.maximum === (maximum ?? length))).map((issue) => issue.code);
            const least = minimum ?? length;
            const most = maximum ?? length;
            if (least !== undefined) assert.deepEqual([told(least), least > 0 ? told(least - 1) : ['too_small']], [[], ['too_small']], `at least ${least}`);
            if (most !== undefined) assert.deepEqual([told(most), told(most + 1)], [[], ['too_big']], `at most ${most}`);
            bounds[type] += (least === undefined ? 0 : 1) + (most === undefined ? 0 : 1);
        }
    }
    assert.ok(bounds.string > 50 && bounds.array > 50, `the control: the bounds are found, ${JSON.stringify(bounds)}`);
    const given = z.string();
    assert.ok(schemasIn(z.lazy(() => given)).includes(given), 'the control: a schema given by z.lazy is found');
    const issues = (text: () => z.ZodString, value: unknown) => [text().min(3), text().max(3), text().length(3), text().max(0), text().max(3).regex(/b/), text().max(3, { abort: true }).refine(() => false)]
        .map((bounded) => bounded.safeParse(value).error?.issues);
    for (const value of ['aa', 'aaaa', ['a', 'a'], ['a', 'a', 'a', 'a']]) assert.deepEqual(issues(() => z.string(), value), issues(() => z.z.string(), value), `zod's own issues of ${JSON.stringify(value)}`);
    const named = (name: string) => ProjectCreate.safeParse({ name }).success;
    assert.deepEqual([units(4), 'a'.repeat(199) + units(2), 'a'.repeat(198) + units(2), units(2)].map(named), [true, false, true, false], 'a project\'s name');
});

// @lesson -- red with a key's end read as zod reads an instant (schemas/keys.ts, givenInstant), its seconds asked: an end a caller gave to the
// minute refused.
test('@lesson a key\'s end is an instant in UTC to the second or to the minute, written as a date-time; any other is refused with one issue', () => {
    const { expiresAt } = ApiKeyCreate.shape;
    const told = (end: unknown) => schemaIssueList(expiresAt.safeParse(end).error?.issues ?? [], end);
    for (const end of ['2026-12-22T09:00Z', '2026-12-22T09:00:00Z', '2026-12-22T09:00:00.123Z', '2028-02-29T23:59Z']) assert.deepEqual([told(end), expiresAt.parse(end)], [[], end]);
    for (const end of ['2026-12-22T09:00', '2026-12-22T09:00+01:00', '2026-12-22T09:00:00+01:00', '2026-12-22 09:00Z', '2026-12-22T09Z', '2026-12-22T24:00Z', '2027-02-29T09:00Z', '2026-12-22', ''])
        assert.deepEqual(told(end), [{ path: '', code: 'invalid_format', message: 'Invalid ISO datetime' }], end);
    assert.deepEqual(told(1), [{ path: '', code: 'invalid_type', message: 'Invalid input: expected string, received number' }]);
    const { schemas } = describe(SURFACE).components as { schemas: Record<string, { properties: Record<string, Json> }> };
    assert.deepEqual(schemas.ApiKeyCreate!.properties.expiresAt, { type: 'string', format: 'date-time' });
});

test('a change of the masking profile that names a category twice is refused with one issue, at its place: the body names a setting, and none is asked for', () => {
    const told = (body: unknown) => schemaIssueList(ProjectUpdate.safeParse(body).error?.issues ?? [], body).map(({ path, message }) => [path, message]);
    assert.deepEqual(told({ masking: { off: ['person', 'person'] } }), [['/masking/off', 'Each category once']]);
    assert.deepEqual([told({ masking: { off: ['person', 'city'] } }), told({})], [[], [['', 'A setting to change: recordExtraction, masking, or both']]]);
});
