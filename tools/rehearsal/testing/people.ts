// Who may do what in the installation in memory: the sessions and the keys, the projects, their Spaces, members, administrators, apps
// and policy, and the credentials of the edge, each answered as the product answers it.

import { ENVELOPE_SKEW_SECONDS } from '../../../packages/seal/src/index.ts';
import { nonceCommitment, type Credential } from '../../../packages/sdk/src/index.ts';
import { SERVED_CORE } from '../coverage.ts';
import type { Json } from '../contracts.ts';
import { FAMILIES, familiesOf } from './clear.ts';
import { Refused, paged, roleOf, spaceOf, texts, type Answers, type Asked, type Caller } from './core.ts';
import { standardTypes } from './records.ts';
import { at, minted, mintedSecret, mintedUuid, type Key, type Project, type State } from './state.ts';

const NAMES = FAMILIES.slice(0, 3);
/** The categories a masking profile may switch off, in the order the product answers them in. */
const CATEGORIES = ['person', 'username', 'organization', 'country', 'region', 'city', 'site', 'street', 'postcode', 'email', 'phone', 'domain', 'ip_address', 'dob', 'personal_date', 'age', 'amount', 'case_number',
    'invoice_number', 'customer_number', 'cheque_number', 'other_reference'];

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const levels = (names: readonly string[], level: string): Record<string, string> => Object.fromEntries(names.map((name) => [name, level]));

/** An ID token of the issuer's for a person, its nonce the one her browser asked it with. */
export const idTokenOf = (subject: string, nonce: string): string => `idt.${Buffer.from(JSON.stringify({ subject, nonce })).toString('base64url')}`;

/** A session opened for `subject`, bound to a client key. */
function opened(state: State, subject: string, use: 'data' | 'admin', thumbprint: string): Json {
    const bearer = mintedSecret(state, 'gbs_');
    state.sessions[bearer] = { id: mintedUuid(state), subject, use, thumbprint, expiresAt: at(state, use === 'admin' ? 15 * MINUTE : 60 * MINUTE), ended: false };
    return { bearer, expiresAt: state.sessions[bearer].expiresAt, use };
}

/** Every session of a person's and every grant she gave a host, ended. */
function closed(state: State, subject: string): void {
    for (const held of [...Object.values(state.sessions), ...Object.values(state.tokens), ...Object.values(state.refreshes)]) if (held.subject === subject) held.ended = true;
}

/** What a credential says of itself. */
function credential({ state, caller }: Asked): Json {
    const { key } = caller;
    if (key === null) return { kind: 'session', subject: caller.subject, bound: true, expiresAt: state.sessions[caller.bearer]?.expiresAt, sessionUse: caller.use };
    const project = state.projects.find((p) => p.keys.includes(key)) as Project;
    return {
        kind: 'api_key', bound: true, keyId: key.keyId, appId: key.appId, projectId: project.projectId, spaces: key.spaces, readSpaces: key.readSpaces, operations: key.operations, clear: key.clear,
        readClear: key.readClear, families: familiesOf(project, key, null), release: project.policy.release, expiresAt: key.expiresAt, lineageId: key.lineageId, sessionUse: null,
    };
}

/** A project as a person reads it. */
const projectRow = (project: Project, subject: string): Json => ({
    projectId: project.projectId, name: project.name, role: roleOf(project, subject), status: 'active', ownerId: project.ownerId,
    administrators: [project.ownerId, ...project.administrators.map((a) => a.subject)], recordExtraction: true, masking: project.masking, createdAt: project.createdAt,
});

/** A key issued to `caller`, its row and its secret, which is said this once. */
function issued({ state, caller, project, input }: Asked, of: Pick<Key, 'appId' | 'spaces' | 'readSpaces' | 'operations' | 'clear' | 'readClear'> & { readonly name?: string }, replaced: Key | null): Json {
    const keyId = minted(state, 'key_', 24);
    const key: Key = {
        keyId, ...of, clientKeyThumbprint: (input.clientKey as Credential['clientKey']).thumbprint, createdAt: at(state), expiresAt: replaced?.expiresAt ?? at(state, 90 * DAY), revokedAt: null,
        replaces: replaced?.keyId ?? null, lineageId: replaced?.lineageId ?? keyId, heldBy: caller.subject, replaceKind: replaced === null ? null : 'adoption',
    };
    const apiKey = mintedSecret(state, 'gbk_');
    project.keys.push(key);
    state.bearers[apiKey] = keyId;
    return { ...key, apiKey, secretShown: true };
}

const keyOf = (project: Project, keyId: unknown): Key => {
    const key = project.keys.find((k) => k.keyId === keyId);
    if (key === undefined) throw new Refused('key_not_found');
    return key;
};

const appOf = (project: Project, appId: unknown): Record<string, unknown> => {
    const app = project.apps.find((a) => a.appId === appId);
    if (app === undefined) throw new Refused('app_not_found');
    return app;
};

/** The Spaces a caller reads: an app's own; those a person is a member of, or all of them where she administers the project. */
function readable(project: Project, caller: Caller): readonly Project['spaces'][number][] {
    if (caller.key !== null) return project.spaces.filter((s) => caller.key?.spaces.includes(s.spaceId) || caller.key?.readSpaces.includes(s.spaceId));
    const role = roleOf(project, caller.subject);
    return role === 'owner' || role === 'admin' ? project.spaces : project.spaces.filter((s) => s.members.some((m) => m.subject === caller.subject));
}

const administrator = (project: Project, subject: string): Json => (subject === project.ownerId ? { subject, role: 'owner', grantedBy: null, grantedAt: null } : project.administrators.find((a) => a.subject === subject) as Json);

export const PEOPLE: Answers = {
    getSurface: () => SERVED_CORE,
    getMaskerCertificates: () => ({ certificates: ['ingress', 'reply'].map((use) => `${Buffer.from(`the masker's ${use} key`).toString('base64url')}.${'A'.repeat(86)}`) }),
    getCurrentCredential: credential,

    async createSession({ state, input }) {
        const key = input.clientKey as Credential['clientKey'];
        const { subject, nonce } = JSON.parse(Buffer.from(String(input.providerToken).slice(4), 'base64url').toString()) as { readonly subject: string; readonly nonce: string };
        if (!Object.values(state.people).includes(subject)) throw new Refused('unauthorized');
        if (nonce !== await nonceCommitment(key.thumbprint, String(input.nonceSalt))) throw new Refused('exchange_key_unbound');
        if (input.closeCompromise === true) closed(state, subject);
        return { ...opened(state, subject, (input.use ?? 'data') as 'data' | 'admin', key.thumbprint), ...(input.closeCompromise === true ? { closure: 'complete' } : {}) };
    },
    deleteCurrentSession({ state, caller }) {
        for (const held of [state.sessions[caller.bearer], ...Object.values(state.tokens).filter((t) => t.session === caller.bearer)]) if (held !== undefined) held.ended = true;
        return null;
    },
    rotateClientKey({ state, caller, input }) {
        const session = state.sessions[caller.bearer];
        // The caller's clock may be behind the installation's by the whole tolerance: what it seals that long past the rotation is taken still.
        const until = state.now + 2 * ENVELOPE_SKEW_SECONDS * 1000;
        if (session !== undefined) Object.assign(session, { before: { thumbprint: session.thumbprint, until }, thumbprint: (input.newClientKey as Credential['clientKey']).thumbprint });
        return null;
    },
    createEdgeToken({ state, caller }) {
        const token = mintedSecret(state, 'gbe_');
        state.tokens[token] = { audience: 'edge-rest', subject: caller.subject, session: caller.bearer, client: null, expiresAt: at(state, 15 * MINUTE), ended: false };
        return { token, expiresAt: state.tokens[token].expiresAt, audience: 'edge-rest' };
    },

    createProject({ state, caller, input }) {
        const project: Project = {
            projectId: minted(state, 'prj_', 24), name: String(input.name), ownerId: caller.subject, createdAt: at(state), administrators: [], masking: { version: 0, off: [] },
            policy: { families: levels(FAMILIES, 'on_request'), release: levels(NAMES, 'forbidden') }, spaces: [], apps: [], keys: [], values: {},
            documents: [], jobs: {}, types: standardTypes(), grants: [], conversations: [], audits: [], identities: {}, links: [], vetoes: [], generation: 0, endUsers: [], requests: [], erasures: [], tickets: 0, waits: {},
        };
        state.projects.push(project);
        return projectRow(project, caller.subject);
    },
    listProjects: ({ state, caller, input }) => paged(state.projects.filter((p) => roleOf(p, caller.subject) !== null).map((p) => projectRow(p, caller.subject)), 'projectId', input),
    updateProject({ project, input }) {
        const { off } = (input.masking ?? project.masking) as { readonly off: readonly string[] };
        if (off.some((category) => !CATEGORIES.includes(category))) throw new Refused('invalid_request', { issues: [{ path: '/masking/off/0', code: 'enum' }] });
        const ordered = CATEGORIES.filter((category) => off.includes(category));
        if (ordered.join() !== project.masking.off.join()) project.masking = { version: project.masking.version + 1, off: ordered };
        return { projectId: project.projectId, recordExtraction: true, masking: project.masking, withheld: 0 };
    },
    /** A project deleted, by its owner alone: every key of it and all it holds with it. */
    deleteProject({ state, caller, project }) {
        if (roleOf(project, caller.subject) !== 'owner') throw new Refused('operation_not_permitted');
        state.projects = state.projects.filter((p) => p !== project);
        return null;
    },
    getPolicy: ({ project }) => ({ projectId: project.projectId, ...project.policy }),
    putPolicy({ project, input }) {
        Object.assign(project.policy.families, input.families);
        Object.assign(project.policy.release, input.release);
        return { projectId: project.projectId, ...project.policy };
    },

    createSpace({ state, project, input }) {
        const space = { spaceId: minted(state, 'space_', 24), name: String(input.name), members: [] };
        project.spaces.push(space);
        return { spaceId: space.spaceId, projectId: project.projectId, name: space.name, description: null, createdAt: at(state) };
    },
    listSpaces: ({ project, caller }) => ({ data: readable(project, caller).map(({ spaceId, name }) => ({ spaceId, name, release: project.policy.release })) }),
    /** A Space deleted, with what it holds and every key that writes in it, whatever else that writes in. */
    deleteSpace({ state, project, input }) {
        project.spaces.splice(project.spaces.indexOf(spaceOf(project, input.spaceId)), 1);
        for (const key of project.keys) if (key.spaces.includes(String(input.spaceId))) key.revokedAt ??= at(state);
        return null;
    },
    addMember({ state, caller, project, input }) {
        const space = spaceOf(project, input.spaceId);
        const member = space.members.find((m) => m.subject === input.subject) ?? { subject: input.subject, addedBy: caller.subject, addedAt: at(state) };
        if (!space.members.includes(member)) space.members.push(member);
        return member;
    },
    listMembers: ({ project, input }) => paged(spaceOf(project, input.spaceId).members, 'subject', input),
    removeMember({ project, input }) {
        const { members } = spaceOf(project, input.spaceId);
        const found = members.findIndex((m) => m.subject === input.subject);
        return { removed: found >= 0 && members.splice(found, 1).length === 1 };
    },
    addAdministrator({ state, caller, project, input }) {
        if (roleOf(project, String(input.subject)) !== 'owner' && !project.administrators.some((a) => a.subject === input.subject)) {
            project.administrators.push({ subject: input.subject, role: 'admin', grantedBy: caller.subject, grantedAt: at(state) });
        }
        return administrator(project, String(input.subject));
    },
    listAdministrators: ({ project, input }) => paged([administrator(project, project.ownerId), ...project.administrators], 'subject', input),
    removeAdministrator({ project, input }) {
        const found = project.administrators.findIndex((a) => a.subject === input.subject);
        return { removed: found >= 0 && project.administrators.splice(found, 1).length === 1 };
    },

    createApp({ state, project, input }) {
        const app = {
            appId: minted(state, 'app_', 24), name: input.name, kind: input.kind, mcpClientId: input.mcpClientId ?? null, clear: input.clear ?? 'on_request',
            approval: input.kind === 'mcp_client' ? 'unverified' : null, limits: input.limits ?? {}, revision: 1, createdAt: at(state),
        };
        project.apps.push(app);
        return app;
    },
    getApp: ({ project, input }) => appOf(project, input.appId),
    listApps: ({ project, input }) => paged(project.apps, 'appId', input),
    updateApp({ project, input }) {
        const app = appOf(project, input.appId);
        if (input.ifMatch === undefined) throw new Refused('if_match_required');
        if (String(input.ifMatch) !== String(app.revision)) throw new Refused('revision_mismatch');
        for (const member of ['approval', 'clear', 'limits', 'name']) if (input[member] !== undefined) app[member] = input[member];
        app.revision = Number(app.revision) + 1;
        return app;
    },
    deleteApp({ state, project, input }) {
        project.apps.splice(project.apps.indexOf(appOf(project, input.appId)), 1);
        for (const key of project.keys) if (key.appId === input.appId) key.revokedAt ??= at(state);
        return null;
    },

    createKey(asked) {
        const { project, input } = asked;
        const { appId } = appOf(project, input.appId);
        return issued(asked, {
            appId: String(appId), ...(input.name === undefined ? {} : { name: String(input.name) }), spaces: texts(input.spaces), readSpaces: texts(input.readSpaces), operations: texts(input.operations),
            clear: String(input.clear ?? 'on_request'), readClear: String(input.readClear ?? 'forbidden'),
        }, null);
    },
    adoptKey(asked) {
        const old = keyOf(asked.project, asked.input.keyId);
        if (old.revokedAt !== null) throw new Refused('key_already_replaced');
        const { appId, spaces, readSpaces, operations, clear, readClear } = old;
        const heir = issued(asked, { appId, spaces, readSpaces, operations, clear, readClear }, old);
        old.revokedAt = at(asked.state);
        return { ...heir, readSpacesDropped: [], replaced: { keyId: old.keyId, revokedAt: old.revokedAt } };
    },
    getKey: ({ project, input }) => keyOf(project, input.keyId),
    listKeys: ({ project, input }) => paged(project.keys, 'keyId', input),
    revokeKey({ state, project, input }) {
        const { lineageId } = keyOf(project, input.keyId);
        for (const key of project.keys) if (key.lineageId === lineageId) key.revokedAt ??= at(state);
        return null;
    },
    revokeKeysHeldBy({ state, project, input }) {
        const held = project.keys.filter((key) => key.heldBy === input.heldBy && key.revokedAt === null);
        for (const key of held) key.revokedAt = at(state);
        return { revoked: held.length };
    },
};
