// The chain a caller's request goes along, each link checked from outside on what a client gets: the core reachable and the surface it
// serves, the masker's certificates verified by the caller's anchor, the credential with the rights it was given and no other, the project
// with the caller's role, its masking profile and its Spaces, and the surface the server serves against the one the client was emitted
// from, document for document. What the caller expects is given, so that a right missing, one too many, or an answer that says nothing is a
// link that fails. A module of its own, on any client that calls an operation by its name, so that an agent's diagnostics may start from
// it; the rehearsal runs it on a person's session, before and after she has a project, and on a key.

import { check, sameJson, sameSet, servedOperations, type Check } from './checks.ts';
import { asJson, listOf, texts, type Json } from './contracts.ts';

type Answered = { readonly value: unknown; readonly refused: Json | null };

/** A caller of the core's operations, by their names: a refusal comes back as its problem, never thrown. */
export type ChainCaller = {
    call(operation: string, input: Json): Promise<Answered>;
    /** The masker's certificates as the client's anchor verified them, or the refusal of the verification. */
    certificates(): Promise<Answered>;
};

/** What a credential may do, whole. */
export type Rights =
    | { readonly kind: 'session'; readonly subject: string; readonly sessionUse: 'data' | 'admin' }
    | {
        readonly kind: 'api_key'; readonly keyId: string; readonly appId: string; readonly projectId: string; readonly spaces: readonly string[]; readonly readSpaces: readonly string[];
        readonly operations: readonly string[]; readonly clear: string; readonly readClear: string;
        /** What its project's policy lets out on it: each family's exit, and each name's to the release. */
        readonly families: Json; readonly release: Json;
    };

/** What the caller is checked against: its rights, the served document its client was emitted from, and its project, with the Spaces it reads and no other. */
export type ChainScope = {
    readonly rights: Rights;
    readonly surface: unknown;
    readonly project?: { readonly projectId: string; readonly spaceIds: readonly string[]; readonly role: string; readonly masking: { readonly version: number; readonly off: readonly string[] } };
};

/** What a link's call gave, for its check to say: `value`, or its refusal's code and next step. */
const told = ({ refused }: { readonly refused: Json | null }, value: unknown): unknown => (refused === null ? value : `${String(refused.code)}: ${String(refused.nextStep)}`);

/** The rights `credential` says it has, each held to the one given. */
function rightsHold(credential: Json, rights: Rights): Readonly<Record<string, boolean>> {
    const common = { 'its kind': credential.kind === rights.kind, 'bound to its client key': credential.bound === true };
    if (rights.kind === 'session') return { ...common, 'its subject': credential.subject === rights.subject, 'its use': credential.sessionUse === rights.sessionUse };
    return {
        ...common, 'its key': credential.keyId === rights.keyId, 'its app': credential.appId === rights.appId, 'its project': credential.projectId === rights.projectId,
        'the Spaces it writes, no other': sameSet(texts(credential.spaces), rights.spaces), 'the Spaces it reads, no other': sameSet(texts(credential.readSpaces), rights.readSpaces),
        'its operations, no other': sameSet(texts(credential.operations), rights.operations), 'its clear': credential.clear === rights.clear, 'the clear of what it reads': credential.readClear === rights.readClear,
        "each family's exit, its project's": sameJson(credential.families, rights.families), "each name's release, its project's": sameJson(credential.release, rights.release),
    };
}

/** Each link of the chain, in its order; a link that fails says why and its next step, and the links after it still run. */
export async function chain(caller: ChainCaller, scope: ChainScope): Promise<readonly Check[]> {
    const { rights, project } = scope;
    const surface = await caller.call('getSurface', {});
    const served = asJson(surface.value);
    const version = asJson(served.info).version;
    const certificates = await caller.certificates();
    const current = await caller.call('getCurrentCredential', {});
    const checks = [
        check('the core answers and serves its surface', {
            answered: surface.refused === null, 'a version named': typeof version === 'string' && version !== '', 'operations for callers': servedOperations([served]).length > 0,
        }, told(surface, `version ${String(version)}`)),
        check("the masker's certificates verified by the caller's anchor", {
            verified: certificates.refused === null, 'a certificate there': texts(asJson(certificates.value).certificates).length > 0,
        }, told(certificates, '')),
        check('the credential is live, with the rights it was given and no other', rightsHold(asJson(current.value), rights), told(current, current.value)),
    ];
    if (project !== undefined) {
        const spaces = await caller.call('listSpaces', { projectId: project.projectId });
        const read = listOf(asJson(spaces.value).data).map((s) => s.spaceId);
        checks.push(check("the project's Spaces, those it may read and no other", { answered: spaces.refused === null, 'each of them, no other': sameSet(read, project.spaceIds) }, told(spaces, read)));
        // No operation shows a key its project's role or masking profile: those links are a session's alone.
        if (rights.kind === 'session') {
            const projects = await caller.call('listProjects', {});
            const listed = asJson(listOf(asJson(projects.value).data).find((p) => p.projectId === project.projectId));
            const { role, masking } = listed;
            checks.push(check("the project is the caller's, with her role, its masking profile as it was left", {
                listed: listed.projectId === project.projectId, 'her role': role === project.role,
                'its masking profile': asJson(masking).version === project.masking.version && sameSet(texts(asJson(masking).off), project.masking.off),
            }, told(projects, { role, masking })));
        }
    }
    const emitted = asJson(scope.surface);
    // Where an installation has an account service its document says the address, the one member no client was emitted with.
    const document = Object.fromEntries(Object.entries(served).filter(([name]) => name !== 'x-gb-accounts'));
    checks.push(check('the server serves the surface the client was emitted from, document for document', {
        'the same document': servedOperations([emitted]).length > 0 && sameJson(document, emitted),
    }, `client's ${String(asJson(emitted.info).version)}, server's ${String(version)}`));
    return checks;
}
