// What a request in clear reads for its rendering, inside the statement that reads its rows, follows its model or reads a plan's writes, no
// statement more: the writings its rows name, each once, by its namespace; the wraps, in service or retired, of their Spaces; the levels of
// the clear read again once, in one row the statement hands back whatever it finds -- the project's switches, an MCP host's apps', a key's
// own and its app's, and whether the credential that asked still holds and its subject still reads the request's Spaces --, which only
// narrow what the first statement let out; the type the registry holds a name of its texts under, where its tag may write another; and the
// audit line, naming who it is released to, its counts known before a value opens. The core opens none of it: the masker renders.
// tools/edge/edgeRender.test.ts, tools/sealed/sealedRender.test.ts.

import { and, eq, isNull, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import type { ClearLevel, ClearWriting, EdgeWrap, ExitFamily, ExitPolicy, HeldName, HostApproval, RenderedToolName } from '../../../../packages/masker-wire/src/index.ts';
import { blobEpochOf } from '../ingest/contract.ts';
import { NAME_TYPES } from '../schema/columns.ts';
import { clusterMembers } from '../schema/index.ts';
import { administersLiveProject, heldKeyLevels } from './apiKeys.ts';
import { edgeCredentialHolds } from './edgeCredential.ts';
import { hostAppsIn, hostAppsOf } from './edgeAdmission.ts';
import { exitSwitchesColumn, exitSwitchesOf } from './exitSwitches.ts';
import { releaseAudited } from './releaseAudits.ts';
import { sessionLiveById } from './sessionPredicate.ts';

/**
 * Who a request in clear is released to: at the edge its credential -- an unbound session's id -- its audience and an MCP host's client, whose
 * apps' levels are read again, none at the REST edge; on the sealed path the session that asked, or the key, whose own levels are read again.
 */
export type ClearRecipient =
    | { readonly kind: 'edge'; readonly credential: string; readonly audience: 'edge-rest' | 'edge-mcp'; readonly hostClient: string | null }
    | { readonly kind: 'session'; readonly session: string }
    | { readonly kind: 'key'; readonly key: string };

/**
 * Who a request in clear is served to and what its audit line names: the subject -- a key's lineage --, the recipient, what it wants: a
 * plan's handles `private`, a rendered tool's reply its name, an administrator's list of identities `identities`, a conversation's page `history`.
 */
export type ClearRead = {
    readonly subject: string;
    readonly recipient: ClearRecipient;
    readonly want: 'rows' | 'answer' | 'reason' | 'private' | RenderedToolName | 'identities' | 'history';
    /** The families the first statement's levels let out, which the levels read again may only narrow. */
    readonly clear: readonly ExitFamily[];
    /** The instant the levels are read again, in epoch milliseconds: the credential holds at it, or nothing is let out. */
    readonly at: number;
    /** Where its answer's model is to be shown the request's marked names: their tags, the destination and its days, the project's incarnation. */
    readonly release?: { readonly tags: readonly string[]; readonly destination: string; readonly retentionDays: number; readonly incarnation: string };
};

/** Why nothing of a request in clear is let out where the levels are read again: its key, its session or edge credential, or a Space it read. */
export type Withdrawal = 'no_live_key' | 'no_live_session' | 'not_a_member';

/**
 * A request in clear whose credential was withdrawn while it ran -- a key revoked, ended, its holder's grant or its app gone; a session or an
 * edge credential ended; its subject taken out of a Space it reads --, read where the levels are read again: nothing handed on, no audit line.
 */
export class CredentialWithdrawn extends Error {
    readonly reason: Withdrawal;
    constructor(reason: Withdrawal) {
        super(reason);
        this.name = 'CredentialWithdrawn';
        this.reason = reason;
    }
}

/** The MCP host's client of a recipient, whose apps' levels are read again: none but at the hosted MCP. */
const hostClientOf = (recipient: ClearRecipient): string | null => (recipient.kind === 'edge' ? recipient.hostClient : null);

/**
 * The action of a request's audit line released to be rendered in clear (services/core/src/schema/identity-access.ts, CLEAR_AUDIT_ACTIONS):
 * written before a value is opened, so that a rendering or a delivery that fails after it leaves it, the masker's log naming its id.
 */
export const SERVED_IN_CLEAR = 'served_in_clear';

/** The collection an audit line in clear names, by what was served: a search's rows and answers, a plan's and a rendered tool's calls, a list's identities, a history's page. */
const SERVED_TARGET: Readonly<Record<ClearRead['want'], string>> = {
    rows: 'search', answer: 'search', reason: 'search', private: 'tools', records: 'tools', unit_history: 'tools', read: 'tools', identities: 'identities', history: 'history',
};

/** The counts an audit line in clear keeps, in its after_state: the rows, the writings read, the results an answer hands on. */
export const servedCounts = (rows: SQL, writings: SQL, results: SQL): SQL => sql`'rows ' || ${rows} || ' writings ' || ${writings} || ' results ' || ${results}`;

/** The rows of `writings`: a writing's namespace, family and Space, its pieces in order as hex, of the namespaces `named` holds in the read's Spaces. */
export const writingsRead = (projectId: string, spaces: readonly string[], named: SQL): SQL => sql`SELECT d.ns, d.memory_id, d.cluster_id,
        pg_catalog.array_agg(pg_catalog.encode(d.ciphertext, 'hex') ORDER BY d.piece) AS pieces
    FROM core.family_tier3_dictionaries d
    WHERE d.project_id = ${projectId} AND d.ns IN (${named}) AND d.cluster_id = ANY(${sql.param([...spaces])}::pg_catalog.text[])
    GROUP BY d.ns, d.memory_id, d.cluster_id`;

/** An identity's id off a tag of its column's grammar, `[TYPE_<16 hex>]`: its 16 characters before the bracket that closes it. */
export const tagEntity = (tag: SQLWrapper): SQL => sql`pg_catalog.substr(${tag}, pg_catalog.length(${tag}) - 16, 16)`;

/**
 * Whether `subject` still reads every Space of `spaces` in the project: its owner, or an administrator of a live grant
 * (administersLiveProject), or a member of each Space by its live row -- the gate's rule (services/core/src/http/readGate.ts).
 */
function readsSpaces(db: Executor, projectId: string, subject: string, spaces: readonly string[]): SQL {
    const member = db.select({ one: sql`1` }).from(clusterMembers).where(and(eq(clusterMembers.projectId, projectId), eq(clusterMembers.clusterId, sql`s.id`),
        eq(clusterMembers.subject, subject), isNull(clusterMembers.deletedAt)));
    return sql`(EXISTS (${administersLiveProject(db, sql`${projectId}`, sql`${subject}`)})
        OR NOT EXISTS (SELECT 1 FROM pg_catalog.unnest(${sql.param([...spaces])}::pg_catalog.text[]) AS s (id) WHERE NOT EXISTS (${member})))`;
}

/**
 * The levels of the clear read again, the one row of the statement's `levels`: the project's switches; an MCP host's apps' levels; a key's
 * own and its app's where the key still holds at the read's instant, none where it does not; whether a session or an edge credential holds
 * then, and its subject still reads every Space of `spaces`. Read once, by the admission's indexes, for all to take.
 */
export const levelsRead = (db: Executor, projectId: string, read: ClearRead, spaces: readonly string[]): SQL => {
    const { recipient } = read;
    const host = hostClientOf(recipient);
    const key = recipient.kind === 'key' ? sql`(${heldKeyLevels(db, projectId, recipient.key, read.at)})` : sql`NULL::pg_catalog.jsonb`;
    const live = recipient.kind === 'key' ? sql`true` : recipient.kind === 'session' ? sessionLiveById(db, recipient.session, read.at)
        : edgeCredentialHolds(db, { sessionId: recipient.credential, audience: recipient.audience }, read.at);
    const reads = recipient.kind === 'key' ? sql`true` : readsSpaces(db, projectId, read.subject, spaces);
    return sql`SELECT ${exitSwitchesColumn(sql`${projectId}`)} AS switches,
        ${host === null ? sql`NULL::pg_catalog.jsonb` : hostAppsIn(sql`${projectId}`, sql`${host}`)} AS host, ${key} AS key, ${live} AS live, ${reads} AS reads`;
};

/**
 * Whether the levels read again leave out a family the first statement let out, the credential that asked holding and its subject reading
 * the Spaces: one no switch of the project forbids; for an MCP host, its apps all approving it and none forbidding; for a key, neither its
 * level nor its app's forbidding, an mcp_client's host approved -- the narrowing the rendering takes. Read off the levels' row, `l`.
 */
function stillOut(read: ClearRead): SQL {
    const family = sql`l.live AND l.reads AND EXISTS (SELECT 1 FROM pg_catalog.unnest(${sql.param([...read.clear])}::pg_catalog.text[]) AS f (family)
        WHERE NOT coalesce((l.switches -> 'forbidden') OPERATOR(pg_catalog.@>) pg_catalog.to_jsonb(f.family), false))`;
    if (read.recipient.kind === 'key') return sql`${family} AND (l.key ->> 0) = 'on_request' AND (l.key ->> 1) = 'on_request' AND coalesce(l.key ->> 2, 'approved') = 'approved'`;
    return hostClientOf(read.recipient) === null ? family : sql`${family} AND (l.host ->> 1) = 'false' AND (l.host ->> 2) = 'true'`;
}

/** What an audit line names of its recipient: its actor's kind -- a key's, or a subject's --, and the place the clear went, by credential. */
function recipientOf(read: ClearRead): { readonly actorKind: 'subject' | 'api_key'; readonly path: string } {
    const { recipient, want } = read;
    if (recipient.kind === 'edge') return { actorKind: 'subject', path: `${recipient.audience}:${want}` };
    return recipient.kind === 'session' ? { actorKind: 'subject', path: `session:${recipient.session}:${want}` } : { actorKind: 'api_key', path: `key:${recipient.key}:${want}` };
}

/**
 * The tags of a release the levels read again still let out, in the order its admission named them: each of a family the first statement
 * let out that no switch of the project forbids and that its switches release to a model; a name's, the family its project holds it under
 * too, each of a name's three where no context typed it yet, for its tag may write another. Read off the levels' row, `l`.
 */
export function releasedTags(projectId: string, read: ClearRead & { readonly release: NonNullable<ClearRead['release']> }): SQL<string[]> {
    const families = sql`SELECT pg_catalog.split_part(pg_catalog.substr(t.tag, 2), '_', 1) AS family UNION ALL SELECT n.type FROM core.entity_identity e
            CROSS JOIN LATERAL pg_catalog.unnest(CASE WHEN e.parts_only THEN ${sql.param([...NAME_TYPES])}::pg_catalog.text[] ELSE ARRAY[e.entity_type] END) AS n (type)
            WHERE e.project_id = ${projectId} AND e.entity_id = ${tagEntity(sql`t.tag`)}`;
    return sql<string[]>`(SELECT coalesce(pg_catalog.array_agg(t.tag ORDER BY t.n), '{}') FROM pg_catalog.unnest(${sql.param([...read.release.tags])}::pg_catalog.text[])
        WITH ORDINALITY AS t (tag, n) WHERE NOT EXISTS (SELECT 1 FROM (${families}) AS f WHERE NOT (f.family = ANY(${sql.param([...read.clear])}::pg_catalog.text[])
        AND NOT coalesce((l.switches -> 'forbidden') OPERATOR(pg_catalog.@>) pg_catalog.to_jsonb(f.family), false)
        AND coalesce((l.switches -> 'released') OPERATOR(pg_catalog.@>) pg_catalog.to_jsonb(f.family), false))))`;
}

/**
 * The audit line of a request released to be rendered in clear, a writing expression of the statement that reads its rows or follows its
 * model: written where its project is, the levels' row `levels` leaves a family out and `also` holds (a release's, beside its line alone),
 * naming its recipient (recipientOf) and its counts, a year's life by default; its id handed back, which names it where the rendering fails.
 */
export function servedInClear(projectId: string, read: ClearRead, levels: SQLWrapper, counts: SQL, also: SQL = sql`true`): SQL {
    const { actorKind, path } = recipientOf(read);
    return sql`INSERT INTO core.audit_logs (project_id, actor_kind, actor_id, action, target_collection, target_doc_path, after_state)
        SELECT p.project_id, ${actorKind}, ${read.subject}, ${SERVED_IN_CLEAR}, ${SERVED_TARGET[read.want]}, ${path}, ${counts}
        FROM core.projects p CROSS JOIN ${levels} l WHERE p.project_id = ${projectId} AND ${stillOut(read)} AND ${also}
        RETURNING id`;
}

/**
 * The line of a release (releaseAudits.ts), a writing expression of the statement that precedes it: its tags those the levels' row `levels`
 * still lets out (releasedTags), written where one is and the credential holds, for the project's incarnation the release names.
 */
export function releaseLineOf(projectId: string, read: ClearRead & { readonly release: NonNullable<ClearRead['release']> }, levels: SQLWrapper): SQL {
    const { actorKind, path } = recipientOf(read);
    const tags = releasedTags(projectId, read);
    return releaseAudited({
        project: { id: projectId, incarnation: read.release.incarnation }, actor: { kind: actorKind, id: read.subject }, releasedTo: path, tags,
        destination: read.release.destination, retentionDays: read.release.retentionDays,
    }, { levels, where: sql`${stillOut(read)} AND pg_catalog.cardinality(${tags}) > 0` });
}

/**
 * Of the identities `written` yields, the names whose tag may write another type than the one the registry holds them under, each its id
 * beside that type, none where no context typed it yet (HeldName): each by a probe of the registry's key, for a join would read the project's.
 */
const heldNames = (projectId: string, written: SQL): SQL => sql`(SELECT coalesce(pg_catalog.jsonb_agg(n.held ORDER BY n.id), '[]'::pg_catalog.jsonb) FROM (
            SELECT i.id, (SELECT pg_catalog.jsonb_build_array(e.entity_id, CASE WHEN NOT e.parts_only THEN e.entity_type END) FROM core.entity_identity e
                WHERE e.project_id = ${projectId} AND e.entity_id = i.id AND (e.parts_only OR e.type_version > 1)) AS held
            FROM (${written}) AS i (id) GROUP BY i.id) AS n WHERE n.held IS NOT NULL)`;

/**
 * The rendering's column, one jsonb: the writings the statement read, the wraps of their Spaces and of the Spaces `also` names, the names of
 * its texts whose tags do not say their type (heldNames), the levels' row `l` as read, and the audit line's id where the statement wrote one.
 * `writings` and `audit` name the statement's expressions; `written` yields the id of every identity whose tag its texts write.
 */
export function renderingColumn(projectId: string, writings: SQL, audit: SQL, written: SQL, also: readonly string[] = []): SQL {
    return sql`pg_catalog.jsonb_build_object(
        'writings', coalesce((SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(w.ns, w.memory_id, w.cluster_id, w.pieces) ORDER BY w.ns) FROM ${writings} w), '[]'::pg_catalog.jsonb),
        'wraps', coalesce((SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(e.purpose, e.cluster_id, e.counter, e.key_id, pg_catalog.encode(e.ciphertext, 'hex'))
                ORDER BY e.scope, e.counter, e.key_id) FROM core.enclave_wraps e
            WHERE e.project_id = ${projectId} AND e.purpose IN (2, 4) AND e.scope IN (SELECT w.cluster_id FROM ${writings} w
                UNION SELECT pg_catalog.unnest(${sql.param([...also])}::pg_catalog.text[]))), '[]'::pg_catalog.jsonb),
        'names', ${heldNames(projectId, written)},
        'switches', l.switches,
        'host', l.host,
        'key', l.key,
        'live', l.live,
        'reads', l.reads,
        'released', (SELECT a.id FROM ${audit} a))`;
}

/** The rendering's column as the statement wrote it. */
type RenderingColumn = {
    readonly writings: ReadonlyArray<readonly [string, string, string, readonly string[]]>;
    readonly wraps: ReadonlyArray<readonly [number, string, number, string, string]>;
    readonly names: readonly HeldName[];
    readonly switches: Parameters<typeof exitSwitchesOf>[0];
    readonly host: Parameters<typeof hostAppsOf>[0];
    readonly key: readonly [string, string, string | null] | null;
    readonly live: boolean;
    readonly reads: boolean;
    readonly released: string | null;
};

/**
 * What the rendering's column held, read: the levels read again, the writings with their pieces in base64url, every wrap of their Spaces,
 * the names whose tags do not say their type, and the id of the audit line the statement wrote, none where the levels left no family out.
 */
export type ClearMaterial = {
    readonly policy: ExitPolicy;
    readonly writings: readonly ClearWriting[];
    readonly wraps: ReadonlyArray<EdgeWrap & { readonly space: string }>;
    readonly names: readonly HeldName[];
    readonly released: string | null;
};

const base64url = (hex: string): string => Buffer.from(hex, 'hex').toString('base64url');

/** A level of the clear as the levels' row holds it: forbidden where none was read, which only narrows. */
const levelOf = (level: string | undefined): ClearLevel => (level === 'on_request' ? 'on_request' : 'forbidden');

/** An mcp_client app's host approval as the levels' row holds it, none for an agent's: unverified where it is not approved, which only narrows. */
const approvalOf = (approval: string | null | undefined): HostApproval | null => (approval === null || approval === undefined ? null : approval === 'approved' ? 'approved' : 'unverified');

/** A release's column, one jsonb, for a statement whose rendering reads nothing of it: the levels' row `l` as read and the audit line's id. */
export const releaseColumn = (audit: SQL): SQL => sql`pg_catalog.jsonb_build_object('switches', l.switches, 'host', l.host, 'key', l.key,
    'live', l.live, 'reads', l.reads, 'released', (SELECT a.id FROM ${audit} a))`;

/** What a request in clear was released under: the levels read again, as a policy, and the audit line's id, none where they left no family out. */
export type ClearRelease = { readonly policy: ExitPolicy; readonly released: string | null };

/**
 * A release's column read, or a rendering's: the host's levels for an MCP host alone, a key's and its app's for a key alone; a credential
 * that no longer holds, or a Space its subject no longer reads, CredentialWithdrawn, the statement having written no audit line, a marked
 * names' release's neither, which it writes only where the levels still let the request out (releaseLineOf).
 */
export function releaseOf(column: unknown, read: ClearRead): ClearRelease {
    const c = column as Pick<RenderingColumn, 'switches' | 'host' | 'key' | 'live' | 'reads' | 'released'>;
    const { recipient } = read;
    if (recipient.kind === 'key' ? c.key === null : c.live !== true) throw new CredentialWithdrawn(recipient.kind === 'key' ? 'no_live_key' : 'no_live_session');
    if (c.reads !== true) throw new CredentialWithdrawn('not_a_member');
    const host = hostClientOf(recipient) === null ? null : hostAppsOf(c.host).clear;
    // A key's app an mcp_client, its host's approval.
    const key = recipient.kind === 'key' ? { key: levelOf(c.key?.[0]), app: levelOf(c.key?.[1]), host: approvalOf(c.key?.[2]) } : null;
    return { policy: { ...exitSwitchesOf(c.switches), key: key?.key ?? null, app: host?.app ?? key?.app ?? null, host: host?.host ?? key?.host ?? null }, released: c.released };
}

/** The rendering's column read (releaseOf). */
export function clearMaterialOf(column: unknown, read: ClearRead): ClearMaterial {
    const c = column as RenderingColumn;
    return {
        ...releaseOf(c, read),
        writings: c.writings.map(([namespace, family, space, pieces]) => ({ namespace, family, space, pieces: pieces.map(base64url) })),
        wraps: c.wraps.map(([purpose, space, counter, kid, blob]) => ({ purpose, space, counter, kid, blob: base64url(blob) })),
        names: c.names,
    };
}

/**
 * The part of the material a reply's rendering opens: the writings of `namespaces`, and the wraps of the epochs their pieces are under,
 * each once -- nothing a row the reply does not serve names --, beside the names whose tags do not say their type, all.
 */
export function materialFor(material: ClearMaterial, namespaces: ReadonlySet<string>): Pick<ClearMaterial, 'writings' | 'wraps' | 'names'> {
    const writings = material.writings.filter((w) => namespaces.has(w.namespace));
    const epochs = new Set(writings.flatMap((w) => w.pieces.map((piece) => `${w.space} ${blobEpochOf(Buffer.from(piece, 'base64url'))}`)));
    return { writings, wraps: material.wraps.filter((w) => epochs.has(`${w.space} ${w.counter}`)), names: material.names };
}
