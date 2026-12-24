// Who reads what in the installation in memory, and what of it in clear: the documents a caller reads, its own and those its readers
// share; the families its credential lets out; how a reply is presented; and the audit line a reading in clear leaves, one a reading.

import type { Json } from '../contracts.ts';
import type { Asked, Caller } from './core.ts';
import { at, mintedUuid, type Document, type Key, type Project, type Row, type Writer } from './state.ts';

export const FAMILIES = ['PERSON', 'ORGANIZATION', 'LOCATION', 'EMAIL', 'PHONE', 'IDENTIFIER', 'DOMAIN', 'AMOUNT', 'ADDRESS', 'DOB', 'CARD'];

/** What each family's value may do in a reply a credential asks in clear, and who forbids it: the project, the key, its app, or its host. */
export function familiesOf(project: Project, key: Key | null, host: string | null): Record<string, Row> {
    const app = project.apps.find((a) => a.appId === key?.appId || (host !== null && a.mcpClientId === host));
    const always = [...(key?.clear === 'forbidden' ? ['key'] : []), ...(app?.clear === 'forbidden' ? ['app'] : []), ...(host !== null && app?.approval !== 'approved' ? ['host'] : [])];
    return Object.fromEntries(FAMILIES.map((family) => {
        const by = [...(project.policy.families[family] === 'forbidden' ? ['project'] : []), ...always];
        return [family, by.length === 0 ? { exit: 'on_request' } : { exit: 'forbidden', by }];
    }));
}

/** Whether `caller` wrote it: its app, in a Space its key writes; or herself, whatever she wrote through. */
export const isOwn = ({ key, subject }: Caller, writer: Writer, spaceId: string): boolean => (key === null ? writer.app === null && writer.subject === subject : writer.app === key.appId && key.spaces.includes(spaceId));

/** Whether `caller` may read a document, or the line that says it deleted: its own, and one published in a Space it reads; one that is not published is its writer's alone. */
export const mayRead = (caller: Caller, { writer, spaceId, published }: Document): boolean => isOwn(caller, writer, spaceId) || (published && (caller.key === null || caller.key.readSpaces.includes(spaceId)));

/** The documents `caller` reads in `spaces`, those that stand at a first stage. */
export const documentsRead = (project: Project, caller: Caller, spaces: readonly unknown[]): readonly Document[] => project.documents.filter((d) => d.change !== 'deleted' && d.stage > 0 && spaces.includes(d.spaceId) && mayRead(caller, d));

/** Whether `caller` may hold what it reads of a writer's in clear: its own, and another's where its key's read clear is let out. */
export const isHeld = (caller: Caller, writer: Writer, spaceId: string): boolean => isOwn(caller, writer, spaceId) || caller.key === null || caller.key.readClear === 'on_request';

/** What a row says of its writing: the instant to its own writer alone, the day to anyone else. */
export function writingOf(project: Project, caller: Caller, { writer, written, documentId, version }: Pick<Document, 'writer' | 'written' | 'documentId' | 'version'>): Row {
    const mine = isOwn(caller, writer, project.documents.find((d) => d.documentId === documentId)?.spaceId ?? '');
    const day = written.slice(0, 10);
    return {
        written_at: mine ? written : day, order: project.documents.filter((d) => mayRead(caller, d) && d.written.slice(0, 10) === day && d.written <= written).length, source: writer.source, speaker: writer.speaker, mine, app: writer.app,
        host: writer.host, version,
    };
}

/** How a reply is presented, and the families it lets out, null where it lets out none: masked unless the clear is asked, and where it may not leave, masked with why. */
export function presentedTo({ project, caller, input }: Asked, rendered = true): { readonly presentation: Row; readonly families: Readonly<Record<string, Row>> | null } {
    if ((input.consent as Row | undefined)?.mode !== 'clear') return { presentation: { requested: 'masked', effective: 'masked' }, families: null };
    const requested = caller.plane === 'core' ? 'app_encrypted.v1' : 'tls_clear';
    const families = familiesOf(project, caller.key, caller.host);
    const forbidden = Object.values(families).every((f) => f.exit === 'forbidden');
    const why = !forbidden ? (rendered ? null : 'MODE_UNSUPPORTED') : (families.PERSON?.by as readonly string[]).includes('host') ? 'HOST_UNVERIFIED' : 'POLICY_REQUIRES_MASKED';
    return why === null ? { presentation: { requested, effective: requested, families }, families } : { presentation: { requested, effective: 'masked', degradedReason: why, families }, families: null };
}

/** A tool's reply that renders no value: what it read, masked whatever was asked, and how it is presented; `renders` where the tool renders others, as one that refused. */
export const replied = (asked: Asked, data: Json, renders = false): Json => ({ data, presentation: presentedTo(asked, renders).presentation });

/** The line a reading in clear leaves in the audits: whose, of what, and how many rows, writes and results it gave. */
export function served({ state, project, caller }: Asked, collection: string, want: string, rows: number, writings: number, results = 0): Row {
    const { key, plane, subject } = caller;
    const path = key !== null ? `key:${key.keyId}` : plane === 'core' ? `session:${state.sessions[caller.bearer]?.id}` : plane;
    const line = {
        table: 'audit_logs', id: mintedUuid(state), project_id: project.projectId, actor_kind: key === null ? 'subject' : 'api_key', actor_id: key?.lineageId ?? subject, action: 'served_in_clear',
        target_collection: collection, target_doc_path: `${path}:${want}`, before_state: null, after_state: `rows ${rows} writings ${writings} results ${results}`, occurred_at: at(state), expires_at: at(state, 365 * 86_400_000),
    };
    project.audits.push(line);
    return line;
}

/** The line a release leaves: the tags of the names a model was shown, and where. */
export function releasedTo(asked: Asked, line: Row, tags: readonly string[]): void {
    const { state, project } = asked;
    project.audits.push({
        table: 'release_audits', id: mintedUuid(state), project_ref: project.projectId, actor_kind: line.actor_kind, actor_id: line.actor_id, released_to: line.target_doc_path, tags: [...tags], destination: 'eu-model',
        occurred_at: at(state), expires_at: at(state, 365 * 86_400_000),
    });
}
