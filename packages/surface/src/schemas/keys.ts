// The keys, the apps, their closing grants and the project's policy of the clear: the administration of a project, which an administrator
// writes with the administrator's session and a key never does. The gate holds their contract: a secret shown once, the adoption a new key
// and the old one revoked, the rotation a key that names the one it replaces, the policy's switches a family's exit each and a name's
// release. A key's two cones: the Spaces it writes in and reads its own rows in, and those where it also reads what is published, by
// people, by other agents and by its own app, with that reading's own level of the clear. A closing grant: writers of the project, apps
// or keys, whose proofs close each other's statements, of one type or in one Space, which its owner or an administrator gives.

import { EXIT_FAMILIES, HOST_APPROVALS, RELEASE_FAMILIES, WRITERS_MOST, type ExitFamily, type ReleaseFamily } from '../../../masker-wire/src/index.ts';
import { MINTED_PROJECT_ID, MINTED_SPACE_ID } from '../../../seal/src/formats.ts';
import { z, annotate, annotatedRef, component } from '../zod.ts';
import { APP_ID, CLOSING_GRANT_ID, KEY_ID, Operation, PublicJwk, TYPE_ID } from './common.ts';

const CLEAR = z.enum(['on_request', 'forbidden']);
const instant = () => z.iso.datetime();

/** An instant a caller gives, to the second or to the minute, 2026-12-22T09:00Z, which zod's own reading of an instant refuses. */
const TO_THE_SECOND = z.regexes.datetime({});
const TO_THE_MINUTE = z.regexes.datetime({ precision: -1 });
const givenInstant = () => z.stringFormat('datetime', (text) => TO_THE_SECOND.test(text) || TO_THE_MINUTE.test(text));

export const ApiKey = component('ApiKey', annotate(z.looseObject({
    keyId: z.string(),
    appId: z.string(),
    name: z.string().max(100).optional(),
    spaces: annotate(z.array(z.string()).min(1).max(50), { description: 'The write cone: the Spaces it writes in and reads its own rows in.' }),
    readSpaces: annotate(z.array(z.string()).max(50), {
        description: 'The read cone: the Spaces where it also reads what is published, by people, by other agents and by its own app, masked unless readClear lets it out; its own rows it reads as its own in spaces alone; a Space gone reads as none.',
    }),
    operations: z.array(Operation).min(1),
    clear: CLEAR,
    readClear: annotate(CLEAR.clone(), { description: "The read cone's own level of the clear, which only narrows clear: forbidden, what it reads of others stays masked." }),
    clientKeyThumbprint: annotate(z.string(), { description: "The RFC 7638 thumbprint of the client's key the key is bound to, 43 base64url characters." }),
    createdAt: instant(),
    expiresAt: instant().nullable().optional(),
    revokedAt: instant().nullable().optional(),
    replaces: z.string().nullable().optional(),
    lineageId: annotate(z.string(), { description: 'The lineage: the first key of the chain of rotations and adoptions; the actor of its operations and jobs.' }).optional(),
    heldBy: annotate(z.string(), { description: 'Who holds it, who issued it: a key never changes hands, an adoption issues a new one. A key not revoked and not ended holds while they own the project, or administer it by a grant given no later than the key was made.' }).optional(),
    replaceKind: annotate(z.enum(['rotation', 'adoption']).nullable(), { description: 'What made it out of the key it replaces.' }).optional(),
}), { description: "An API key's metadata; never its secret." }));

export const ApiKeyCreate = component('ApiKeyCreate', annotate(z.strictObject({
    appId: z.string().regex(APP_ID),
    name: z.string().min(1).max(100).optional(),
    spaces: annotate(z.array(z.string().regex(MINTED_SPACE_ID)).min(1).max(50), {
        uniqueItems: true, description: 'The write cone: the Spaces it writes in and reads its own rows in, each a live Space of the project by the id the server '
            + 'minted; one that is not, 404 space_not_found, its place in spacePositions -- listSpaces names the live ones.',
    }),
    readSpaces: annotate(z.array(z.string().regex(MINTED_SPACE_ID)).max(50), {
        uniqueItems: true, default: [],
        description: "The read cone: the Spaces where it also reads what is published, by people, by other agents and by its own app, each live, one that is not "
            + '404 space_not_found, its place in readSpacePositions; a Space may be in spaces too, both lists 50 distinct Spaces at most. It writes in one only '
            + 'where it is in spaces too: an ingest to a Space of this list alone is refused not_a_member, its detail the next step. Its own app\'s rows it reads '
            + 'as its own in spaces alone. Inherited by a rotation and an adoption, which drop a Space gone since, the reply naming its place.',
    }).optional(),
    operations: annotate(z.array(Operation).min(1), { uniqueItems: true }),
    clear: annotate(CLEAR.clone(), { description: "The issuer's level of the policy: it only narrows.", default: 'on_request' }).optional(),
    readClear: annotate(CLEAR.clone(), {
        description: "The read cone's level of the clear: forbidden, the default, what it reads of others stays masked, not_held; on_request lets it out as clear does. It only narrows.",
        default: 'forbidden',
    }).optional(),
    clientKey: PublicJwk,
    clientKeyProof: annotate(z.string(), { description: "The bound client key's ES256 JWS over the request's { htm, htu, iat, ath }." }),
    expiresAt: givenInstant().optional(),
    replaces: annotate(z.string().regex(KEY_ID), {
        description: 'A live key of the same project and app, which only its holder rotates, once; the rotation inherits both its cones, its operations '
            + 'and both levels, and names them unchanged: another scope is 400 scope_changed, its message the next step.',
    }).optional(),
    overlapSeconds: annotate(z.number().int().min(0).max(86400), {
        description: "How long the key replaced still holds, its queued jobs writing until the end; 0 ends it at once, and so does an end before the key was made (createdAt, which its holder's grant may put ahead).",
    }).optional(),
}), { description: 'A key to issue, or a rotation (replaces).' }));

/** The places, in the read cone of the key an heir replaced, of the Spaces gone since that the heir's does not hold. */
const READ_SPACES_DROPPED = () => annotate(z.array(z.number().int().min(0).max(49)).max(50), {
    description: "A rotation's or an adoption's: the places, from 0, in the replaced key's readSpaces of the Spaces gone since, which the heir's read cone drops.",
});

export const ApiKeyCreated = component('ApiKeyCreated', annotate(ApiKey.extend({
    apiKey: annotate(z.string().nullable(), { description: 'gbk_...: the first time only; null when the operation is asked again.', 'x-gb-secret': true }),
    secretShown: z.boolean(),
    readSpacesDropped: READ_SPACES_DROPPED().optional(),
}), { description: 'A key issued, its secret shown once.' }));

export const ApiKeyPage = component('ApiKeyPage', z.looseObject({
    data: z.array(ApiKey),
    nextCursor: z.string().nullable(),
}));

export const AdoptionRequest = component('AdoptionRequest', annotate(z.strictObject({
    clientKey: annotatedRef(PublicJwk, { description: "The agent's new client key, under the adopter's custody." }),
    clientKeyProof: annotate(z.string(), { description: "The new key's ES256 JWS over the request's { htm, htu, iat, ath }." }),
}), { description: "An adoption: the new key's client key, and the proof that its holder holds it." }));

export const KeyAdopted = component('KeyAdopted', annotate(ApiKey.extend({
    apiKey: annotate(z.string().nullable(), { description: "The new key's gbk_..., the first time only; null when the operation is asked again.", 'x-gb-secret': true }),
    secretShown: z.boolean(),
    replaced: annotate(z.strictObject({
        keyId: z.string().regex(KEY_ID),
        revokedAt: instant(),
    }), { description: 'The old key, revoked in the same statement: its id and the instant.' }),
    readSpacesDropped: READ_SPACES_DROPPED().optional(),
}), { description: 'The new key with its metadata and its secret, and the old one revoked at once: no overlap.' }));

export const KeyRevocation = component('KeyRevocation', z.strictObject({
    heldBy: annotate(z.string().max(2048), { description: 'The subject whose keys of this project are all revoked.' }),
}));

export const KeyRevocationResult = component('KeyRevocationResult', z.looseObject({
    revoked: z.number().int().min(0),
}));

/** An app's name: a label of 1 to 100 characters (core.apps, apps_name_chk). */
const APP_NAME = () => z.string().min(1).max(100);

/** An MCP client's id: the https URL of its Client ID Metadata Document, printable ASCII, 2,048 characters at most (core.apps, apps_mcp_client_id_chk). */
const MCP_CLIENT_ID = () => z.string().max(2048).regex(/^https:\/\/[!-~]+$/);

/** What an app's rate is, as its administrator and its clients read it. */
const APP_RATE = "The app's limit of requests a minute over every request of its keys, held by the process of the core its project's requests are each sent to, one for them all however many serve, but the current credential's, which names no project, held by the process its key's are sent to; a poll of the feed answered before its pause takes none of it.";

/** An app's limits as an administrator writes them: each member it gives set, `{}` taking the limit away. */
const APP_LIMITS = () => z.strictObject({
    requestsPerMinute: annotate(z.number().int().min(1).max(1_000_000), { description: APP_RATE }).optional(),
});

export const App = component('App', z.looseObject({
    appId: z.string(),
    name: z.string().max(100),
    kind: z.enum(['agent', 'mcp_client']),
    mcpClientId: annotate(z.string().nullable(), { description: "For an mcp_client: the URL of the host's Client ID Metadata Document.", format: 'uri' }).optional(),
    clear: CLEAR,
    approval: annotate(z.enum(HOST_APPROVALS).nullable(), {
        description: "For an mcp_client: whether an administrator approved its host for the clear -- unverified, from its registration, and the hosted MCP "
            + 'masks every family of a reply asked in clear, HOST_UNVERIFIED --; null for an agent.',
    }).optional(),
    limits: z.looseObject({
        requestsPerMinute: annotate(z.number().int().min(1), { description: APP_RATE }).optional(),
    }).optional(),
    revision: z.number().int(),
    createdAt: instant(),
}));

export const AppCreate = component('AppCreate', z.strictObject({
    name: APP_NAME(),
    kind: z.enum(['agent', 'mcp_client']),
    mcpClientId: annotate(MCP_CLIENT_ID(), { format: 'uri', description: 'Exactly for an mcp_client: the https URL of its Client ID Metadata Document.' }).optional(),
    clear: annotate(CLEAR.clone(), { default: 'on_request' }).optional(),
    limits: APP_LIMITS().optional(),
}));

export const AppPage = component('AppPage', z.looseObject({
    data: z.array(App),
    nextCursor: z.string().nullable(),
}));

export const AppUpdate = component('AppUpdate', z.strictObject({
    name: APP_NAME().optional(),
    clear: CLEAR.optional(),
    limits: annotate(APP_LIMITS(), { description: 'The limits as a whole: a member left out is taken away.' }).optional(),
    approval: annotate(z.enum(HOST_APPROVALS), {
        description: "For an mcp_client alone: its host approved for the clear, or not, each change with its line of the audit log; an agent's app, 400 invalid_request.",
    }).optional(),
}));

/** A family's exit, in a policy and in its change. */
const FAMILY_EXIT = (family: string) => annotate(CLEAR.clone(), { description: `The exit of the values tagged ${family} in a reply asked in clear.` });

/** A name's release, in a policy and in its change. */
const NAME_RELEASE = (family: string) => annotate(CLEAR.clone(), { description: `Whether a model may be shown the names tagged ${family} that a search marks.` });

export const Policy = component('Policy', annotate(z.looseObject({
    projectId: annotate(z.string().regex(MINTED_PROJECT_ID), { description: "The project's id." }),
    families: annotate(z.strictObject(Object.fromEntries(EXIT_FAMILIES.map((family) => [family, FAMILY_EXIT(family)])) as Record<ExitFamily, z.ZodEnum<{ on_request: 'on_request'; forbidden: 'forbidden' }>>), {
        description: "Each family's exit switch: on_request, the default, its values are let out of a reply that asks for them in clear, as the "
            + "credential's levels allow, rendered at the edge in the masker's TLS and on the sealed path sealed for the reader's reply key; forbidden, they stay masked whatever the request, "
            + 'its key or its app say.',
    }),
    release: annotate(z.strictObject(Object.fromEntries(RELEASE_FAMILIES.map((family) => [family, NAME_RELEASE(family)])) as Record<ReleaseFamily, z.ZodEnum<{ on_request: 'on_request'; forbidden: 'forbidden' }>>), {
        description: "Each name's release switch: forbidden, the default, no model is shown the names of its family; on_request, a model may "
            + 'be shown those a search marks of it, where the request asks it.',
    }),
}), { description: "A project's policy of the clear: its switches, a family of tags' exit each and a name's release." }));

export const PolicyUpdate = component('PolicyUpdate', annotate(z.strictObject({
    families: annotate(z.strictObject(Object.fromEntries(EXIT_FAMILIES.map((family) => [family, FAMILY_EXIT(family).optional()])) as Record<ExitFamily, z.ZodOptional<z.ZodEnum<{ on_request: 'on_request'; forbidden: 'forbidden' }>>>), {
        description: 'The switches to set, a family each; a family left out keeps its own, and none given every family keeps its own: a release changes alone.',
    }).optional(),
    release: annotate(z.strictObject(Object.fromEntries(RELEASE_FAMILIES.map((family) => [family, NAME_RELEASE(family).optional()])) as Record<ReleaseFamily, z.ZodOptional<z.ZodEnum<{ on_request: 'on_request'; forbidden: 'forbidden' }>>>), {
        description: "The release switches to set, a name's family each; a family left out keeps its own, and no other family has one.",
    }).optional(),
}), {
    description: "A change of a project's switches: each family named set to its exit, each name named set to its release, the others kept; a change "
        + 'naming neither, {}, writes nothing and answers the policy as it stands.',
}));

/** A writer a closing grant names: an app by its id, or a key by its lineage, the first key of its rotations and adoptions. */
const CLOSING_WRITER = /^(app|key)_[a-f0-9]{24}$/;

/** What a closing grant's writers are, in its creation and in its answer. */
const CLOSING_WRITERS = `Writers of the project, 2 to ${WRITERS_MOST}, each once, whose proofs close each other's statements of its scope: an app by its id, `
    + 'app_ and 24 lowercase hex; or a key by its lineage, key_ and 24 lowercase hex, the first key of its rotations and adoptions (lineageId), '
    + 'which each of them keeps.';

export const ClosingGrant = component('ClosingGrant', annotate(z.looseObject({
    grantId: annotate(z.string().regex(CLOSING_GRANT_ID), { description: 'Its id, grt_ and 24 lowercase hex, minted by its creation: what its deletion names.' }),
    writers: annotate(z.array(z.string()).min(2).max(WRITERS_MOST), { description: CLOSING_WRITERS }),
    typeId: annotate(z.string().nullable(), { description: "Its scope, a type of the project's catalog by its id; null for a grant of a Space." }),
    spaceId: annotate(z.string().nullable(), { description: 'Its scope, a Space of the project; null for a grant of a type.' }),
    grantedBy: annotate(z.string(), { description: "Who gave it, the project's owner or an administrator, by their subject." }),
    grantedAt: annotate(instant(), { description: 'When it was given.' }),
}), { description: "A closing grant: writers of the project whose proofs close each other's statements, of one type or in one Space, and who gave it, its owner or an administrator." }));

export const ClosingGrantCreate = component('ClosingGrantCreate', annotate(z.strictObject({
    writers: annotate(z.array(z.string().regex(CLOSING_WRITER)).min(2).max(WRITERS_MOST), {
        uniqueItems: true,
        description: `${CLOSING_WRITERS} An app that is no app of the project, or one removed, 404 app_not_found, and a key that is the lineage of no `
            + 'key of the project, 404 key_not_found, each with its places in writerPositions; nothing written.',
    }),
    typeId: annotate(z.string().regex(TYPE_ID), {
        description: "Its scope by type: a type of the project's catalog by its id, typ_ and 24 lowercase hex, which every version and every rename of "
            + 'the type keeps; one the catalog does not hold, 404 type_not_found. A typeId or a spaceId, never both.',
    }).optional(),
    spaceId: annotate(z.string().regex(MINTED_SPACE_ID), {
        description: 'Its scope by Space: a live Space of the project, by the id the server minted; one that is not, 404 space_not_found -- listSpaces '
            + 'names the live ones. A spaceId or a typeId, never both.',
    }).optional(),
}), { description: "A closing grant the project's owner or an administrator gives: its writers, whose proofs close each other's statements, and its scope, a type or a Space." }));

export const ClosingGrantPage = component('ClosingGrantPage', annotate(z.looseObject({
    data: z.array(ClosingGrant),
    nextCursor: z.string().nullable(),
}), { description: "A page of the project's closing grants, by their ids." }));
