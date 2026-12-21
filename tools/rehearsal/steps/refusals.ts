// The journey's eleventh step: a refusal of each kind the steps before it did not meet, brought about by what a caller does wrong, and its
// next step done as it says. What follows a refusal is held to the thing refused, read again: the same request answered, the same write
// taken, the Space it asked for. And what lies outside the rights of each credential the run holds, asked whole: what a key was not given,
// what a member's role and a session's plane do not reach, what is another's alone, and a name the project keeps from every model.

import { randomUUID } from 'node:crypto';
import { envelopeProof, generateClientKey, generateReplyKey, newMemoryId, sealEnvelope, type IngressKey } from '../../../packages/client/src/index.ts';
import { PAGE_MOST } from '../../../packages/masker-wire/src/index.ts';
import { KEY_OVERLAP_SECONDS } from '../../../packages/seal/src/index.ts';
import type { Credential } from '../../../packages/sdk/src/index.ts';
import { check, holdsWriting, refusalHolds, sameJson, sameSet, says, type Check } from '../checks.ts';
import { asJson, listOf, type Json } from '../contracts.ts';
import { credentialOf, credentialsFile } from '../doors.ts';
import { ENGLISH, ERASED, GERMAN, NOTES } from '../material.ts';
import type { Rehearsal, Step } from '../rehearsal.ts';
import { sdkSession } from '../signIns.ts';
import { DELIVERY } from './agents.ts';
import { edgeAuthorization, edgeIdentities, edgeSpaces, edgeToken } from './identities.ts';
import { KEYS, SPACES, spacesDue, spacesSaid } from './project.ts';
import { dataOf, feedRead, jobHolds, leaves, openedFor, ownersSession, pageRead, readerKey, readsNone, recordsOf, tool, unitsOf } from './readings.ts';
import { RIGHTS, administrationCalls, keptOut, memoryCalls, type Outside } from './rights.ts';

/** The whole of a minute, and a second for the clocks between: the wait a rate of one request a minute asks, which a CLI's answer leaves out. */
const A_MINUTE_MS = 61_000;

export const REFUSALS: Step = {
    name: 'a refusal of each kind, its next step followed',
    async run(r, checks) {
        const limited = () => r.cli.gb(['--no-retry', 'spaces', 'list', '--project', r.project], { credentials: r.keyFile('limited') });
        const first = await limited();
        const second = await limited();
        checks.push(check('an app held to one request a minute: its first is answered', { 'its Space, alone': sameSet(spacesSaid(first.json), spacesDue(r, ['alpha'])) }, first.json));
        await r.installed.clock.sleep(A_MINUTE_MS);
        const third = await limited();
        r.followed(checks, 'its second, past its rate', asJson(second.json), 'rate_limited', 'asked again after the wait, it is answered', { 'the same answer as the first': sameSet(spacesSaid(third.json), spacesDue(r, ['alpha'])) }, third.json);

        const key = randomUUID();
        const made = async (name: string, more: readonly string[]) => r.admin(r.owner, ['spaces', 'create', name, ...more]);
        r.made.ids.delta = String(r.ok(await made('delta', ['--idempotency-key', key]), 'a Space under a key').spaceId);
        const reused = await made('epsilon', ['--idempotency-key', key]);
        const spaces = async () => r.ok(await r.as(r.owner, ['spaces', 'list']), 'the Spaces');
        const before = spacesSaid(await spaces());
        r.made.ids.epsilon = String(r.ok(await made('epsilon', []), 'the Space under a new key').spaceId);
        const after = spacesSaid(await spaces());
        r.followed(checks, 'another Space under the key of the first', asJson(reused.json), 'idempotency_key_reused', 'a new key: the Space is made', {
            'the refused one made nothing': sameSet(before, spacesDue(r, [...SPACES, 'delta'])), 'the Space there, beside the others': sameSet(after, spacesDue(r, [...SPACES, 'delta', 'epsilon'])),
        }, after);
        await ofCredentials(r, checks, after);
        await ofASession(r, checks, after);
        await ofAnOpenVersion(r, checks);
        await ofAnEnvelope(r, checks);
        await ofNames(r, checks);
        await ofItsSpace(r, checks);
        await ofRights(r, checks);
        await ofAnothers(r, checks);
        await ofAMark(r, checks);
    },
};

/** A credential sent the wrong way, or to the wrong door: signed, at the edge, sealed at the core. */
async function ofCredentials(r: Rehearsal, checks: Check[], spaces: readonly string[]): Promise<void> {
    const { core, edge } = r.settings;
    const session = String(credentialsFile(r.sessionFile(r.owner)).GB_SESSION);
    const unsigned = await r.rest.ask("a session's request with no proof", `${core}/v1/projects`, null, { headers: { authorization: `Bearer ${session}` } });
    const signed = await r.listed(r.owner, ['projects', 'list'], 'the same request, signed');
    r.followed(checks, "a person's session with no request proof", unsigned.refused, 'client_proof_missing', 'signed as the clients sign, the same request is answered', { 'her projects': sameSet(signed.map((p) => p.projectId), [r.project, r.need('control')]) }, signed.map((p) => p.name));
    const onCore = await r.rest.ask('an edge token at the core', `${core}/v1/projects/${r.project}/spaces`, null, { headers: { authorization: edgeAuthorization(r) } });
    const atEdge = await edgeSpaces(r, edgeAuthorization(r));
    r.followed(checks, 'an edge token at the core', onCore.refused, 'unbound_credential_edge_only', 'at the edge, the same request is answered', { 'the Spaces she reads': sameSet(spacesSaid(atEdge.value), spaces) }, spacesSaid(atEdge.value));
    const sealless = await r.rest.ask("a session's request at the edge", `${edge}/v1/projects/${r.project}/identity-lists`, null, { method: 'POST', headers: { authorization: `Bearer ${session}`, 'content-type': 'application/json' }, body: '{}' });
    const sealed = await r.owned('listIdentities', { limit: PAGE_MOST });
    r.followed(checks, "a person's session at the edge", sealless.refused, 'bound_credential_requires_request_proof', 'at the core with its proof, the same list is answered', { 'the identities, one of a person of the run\'s among them': listOf(sealed.data).some((row) => row.tag === r.tagOf(GERMAN.answer)) }, listOf(sealed.data).length);
}

/** A sign-in committed to another key, and a session used for the other plane's operations. */
async function ofASession(r: Rehearsal, checks: Check[], spaces: readonly string[]): Promise<void> {
    const unbound = await sdkSession(r.installed, r.sdk, r.owner, 'data', await generateClientKey());
    const again = await sdkSession(r.installed, r.sdk, r.owner, 'data');
    if (again.credential === null) throw new Error(`signing in again: ${String(again.refused?.code)}`);
    const current = await r.sdk.call(again.credential, 'getCurrentCredential', {});
    r.followed(checks, 'a sign-in whose token commits to another key', unbound.refused, 'exchange_key_unbound', 'signed in again with a token of its own key: a session, hers', { 'a session of hers': says(current.value, ownersSession(r)) }, current);
    const admin = await sdkSession(r.installed, r.sdk, r.owner, 'admin');
    if (admin.credential === null) throw new Error(`the administrator's session: ${String(admin.refused?.code)}`);
    const list = (credential: Credential) => r.sdk.call(credential, 'listSpaces', { projectId: r.project });
    const bySdk = await list(admin.credential);
    checks.push(refusalHolds("a data operation on the administrator's session, refused by the SDK before it sends: use the data session", bySdk.refused, 'data_session_required', false));
    const { use: _use, ...bare } = admin.credential;
    const onAdmin = await list(bare);
    const onData = await list(again.credential);
    r.followed(checks, "a data operation on the administrator's session, by a program that names no use", onAdmin.refused, 'data_session_required', 'on the data session, the same request is answered', { 'the Spaces she reads': sameSet(spacesSaid(onData.value), spaces) }, spacesSaid(onData.value));
}

/** A document's whole version of two pages, its second sent alone while the version is open: sent as the version's, it closes it, and both pages read. */
async function ofAnOpenVersion(r: Rehearsal, checks: Check[]): Promise<void> {
    const writer = await r.keyCredential('writer');
    const [sourceDoc, version] = [`pdf_${randomUUID().replaceAll('-', '').slice(0, 16)}`, randomUUID().replaceAll('-', '')];
    const page = (n: number, extra: Json) => r.sdk.call(writer, 'ingestMemory', { projectId: r.project, spaceId: r.need('beta'), content: NOTES.pages[n - 1], publishToSpace: true, provenance: { sourceDoc, pageNumber: String(n), docType: 'pdf', ...extra } });
    const written = (accepted: Json) => r.wrote('beta', accepted, { app: 'writer' }, NOTES.pages.join('\n'));
    const opened = written(r.value(await page(1, { pages: '1-2', version }), 'the first page of a version of two'));
    const alone = await page(2, {});
    const closing = written(r.value(await page(2, { pages: '1-2', version }), 'its second page, of that version'));
    for (const [which, write] of [['first', opened], ['second', closing]] as const) {
        const job = r.ok(await r.key('writer', ['jobs', 'get', write.jobId, '--wait']), `the job of its ${which} page`);
        checks.push(check(`the ${which} page of a whole version has a job of its own`, jobHolds(job, write), job));
    }
    const read = [];
    for (const n of [1, 2]) read.push(await pageRead(r, opened.documentId, `its page ${n}`, n, NOTES.pages[n - 1]));
    r.followed(checks, 'a page sent alone while a whole version of its document is open', alone.refused, 'version_open', 'sent as a page of that version, it closes it: the document reads whole', {
        'one document, of one version': closing.documentId === opened.documentId && closing.version === opened.version,
        'each a page of it, of two': read.every(({ data }, i) => says(data, { document: opened.documentId, version: opened.version, page: i + 1, last_page: 2 })), 'each page as it was written': read.every(({ behind }) => behind !== null),
    }, read.map(({ text }) => text));
}

/** A Space and a project there are none of: one the installation lists, in its place, is read. */
async function ofNames(r: Rehearsal, checks: Check[]): Promise<void> {
    const noSpace = await r.as(r.owner, ['changes', '--spaces', `space_${'0'.repeat(24)}`]);
    const listed = listOf(r.ok(await r.as(r.owner, ['spaces', 'list']), 'the Spaces').data).find((s) => s.name === 'beta');
    const hers = r.ok(await r.as(r.owner, ['changes', '--spaces', String(listed?.spaceId)]), 'the feed of a Space listed');
    r.followed(checks, 'a Space the project has not', asJson(noSpace.json), 'space_not_found', 'a Space the list gives, its feed read', { 'what beta holds': sameSet(listOf(hers.items).map((i) => i.documentId), r.writtenIn('beta')) }, listOf(hers.items).map((i) => i.documentId));
    const noProject = await r.cli.gb(['spaces', 'list', '--project', `prj_${'0'.repeat(24)}`], { credentials: r.sessionFile(r.owner) });
    const project = (await r.listed(r.owner, ['projects', 'list'], 'the projects')).find((p) => p.projectId === r.need('control'));
    const its = r.ok(await r.cli.gb(['spaces', 'list', '--project', String(project?.projectId)], { credentials: r.sessionFile(r.owner) }), 'the Spaces of a project listed');
    r.followed(checks, 'a project there is none of', asJson(noProject.json), 'project_not_found', 'a project the list gives, its Spaces read', { 'its Space': sameSet(spacesSaid(its), spacesDue(r, ['kept'], 'forbidden')) }, spacesSaid(its));
}

/** A note a program seals by itself: to a key the masker's certificates do not name, then sealed long before it is sent, each refused and nothing written; sealed now to the key they name, the same write is taken. */
async function ofAnEnvelope(r: Rehearsal, checks: Check[]): Promise<void> {
    const { clientKey } = await r.keyCredential('writer');
    const token = String(credentialsFile(r.keyFile('writer')).GB_API_KEY);
    const target = `/v1/projects/${r.project}/spaces/${r.need('beta')}/memories`;
    const [idempotencyKey, payload] = [randomUUID(), JSON.stringify({ memoryId: newMemoryId(), content: NOTES.sealed, publishToSpace: true })];
    const now = () => Math.floor(r.installed.clock.now() / 1000);
    const sent = async (what: string, ingressKey: IngressKey, iat: number) => {
        const envelope = await sealEnvelope({ ingressKey, workspace: r.project, spaces: [r.need('beta')], bearer: token, operation: 'ingest', consent: { mode: 'masked' }, idempotencyKey, iat, payload });
        return r.rest.ask(what, `${r.settings.core}${target}`, null, {
            method: 'POST', body: envelope,
            headers: { authorization: `Bearer ${token}`, 'content-type': 'application/jose', 'idempotency-key': idempotencyKey, 'gb-envelope-proof': await envelopeProof(clientKey, envelope, { origin: r.settings.core, target }) },
        });
    };
    const stranger = await generateReplyKey();
    const unknownKey = await sent('a note sealed to a key of no certificate', { kid: stranger.thumbprint, jwk: stranger.publicJwk }, now());
    const current = await r.sdk.ingressKey(await r.keyCredential('writer'));
    // Twice the longest an envelope is taken for, its clocks' tolerance with it: late for a masker whose clock is a minute behind this one's too.
    const late = await sent('a note sealed long before it is sent', current, now() - 2 * KEY_OVERLAP_SECONDS);
    const taken = await sent('the note sealed now', current, now());
    const accepted = r.value(taken, 'the note sealed now to the current key');
    const written = r.wrote('beta', accepted, { app: 'writer' }, NOTES.sealed);
    const job = r.ok(await r.key('writer', ['jobs', 'get', written.jobId, '--wait']), "the sealed note's job");
    const holds = {
        'the same write, its first time': says(accepted, { status: 'Accepted', repeated: false, version: 1 }), ...jobHolds(job, written),
        'read back as it was sealed': (await pageRead(r, written.documentId, 'the sealed note')).behind !== null,
    };
    r.followed(checks, 'an envelope sealed to a key the masker does not hold', unknownKey.refused, 'ingress_key_rotated', "the certificates read again, sealed to their key: the write is taken", holds, accepted);
    r.followed(checks, 'an envelope sealed long before it is sent', late.refused, 'envelope_expired', 'sealed again now: the write is taken', holds, accepted);
}

/**
 * What alpha holds, asked in beta alone by a key that reads both: none of it, a page or a type's units; a record of it is one no call of beta alone
 * may name, and named as beta's it is none the core finds there.
 */
async function ofItsSpace(r: Rehearsal, checks: Check[]): Promise<void> {
    const deliveries = (space: string) => unitsOf(r, space, DELIVERY.name, null, `the deliveries of ${space}`);
    const [its, elsewhere] = [await deliveries('alpha'), await deliveries('beta')];
    const [record] = its.rows.flatMap(recordsOf);
    const page = dataOf(await tool(r, 'writer', 'read', { doc: r.document('en').documentId, page: 1 }, ['beta'], 'a page of alpha asked in beta alone'));
    const named = await r.key('writer', ['tools', 'unit-history', '--file', r.json('call-unit-history', { record: record ?? [] }), '--spaces', r.need('beta')]);
    const asBetas = record === undefined ? {} : dataOf(await tool(r, 'writer', 'unit-history', { record: [r.need('beta'), record[1]] }, ['beta'], "a record of alpha's, named as beta's"));
    checks.push(check('what alpha holds, asked in beta alone, is none of it', {
        'no page of its document': readsNone(page), 'no delivery, of those alpha gives': record !== undefined && elsewhere.whole && elsewhere.rows.length === 0,
        "no history of alpha's record, named as beta's": sameJson(Object.keys(asBetas), ['error']) && String(asBetas.error).startsWith('"record" names no record'),
    }, { page: page.error, deliveries: [its.rows.length, elsewhere.rows.length], asBetas }));
    checks.push(refusalHolds("a record of alpha's, named by a call of beta alone", asJson(named.json), 'envelope_invalid'));
}

/** The keys the run holds, each with what it was given, the heir with what the key it took the place of was: but the limited, whom its rate leaves one request a minute. */
const HELD = Object.entries({ writer: KEYS.writer, reader: KEYS.reader, closer: KEYS.closer, heir: KEYS.outsider1 }) as ReadonlyArray<readonly [string, (typeof KEYS)[string]]>;

/** What each credential was not given, every operation of it asked: a key's; a member's, by her role; the owner's, by the plane of her session; and a key's bearer without the client key it is bound to. */
async function ofRights(r: Rehearsal, checks: Check[]): Promise<void> {
    const outside: Outside[] = [];
    for (const [name, { spaces, readSpaces, operations }] of HELD) {
        const key = await credentialOf(r.keyFile(name));
        const kept = [...SPACES, 'delta'].filter((space) => !spaces.includes(space) && !readSpaces.includes(space));
        outside.push(
            [`the ${name}, an operation it was not given`, key, memoryCalls(r, 'alpha', RIGHTS.filter((right) => !operations.includes(right))), 'operation_not_permitted'],
            [`the ${name}, a Space it was not given`, key, kept.flatMap((space) => memoryCalls(r, space, operations)), 'not_a_member'],
            [`the ${name}, a write where it only reads`, key, readSpaces.filter((space) => !spaces.includes(space)).flatMap((space) => memoryCalls(r, space, ['ingest'])), 'not_a_member'],
            [`the ${name}, another project`, key, memoryCalls(r, 'kept', operations), 'not_a_member'],
        );
    }
    const writer = await r.keyCredential('writer');
    // Sent as a session's, for the SDK refuses a key before it sends where a session alone is taken.
    outside.push(['the writer, the administration', { ...writer, kind: 'session' }, administrationCalls(r, 'all'), 'unauthorized']);
    await keptOut(r, checks, 'a key is refused what it was not given', outside.filter(([, , calls]) => calls.length > 0));
    const [member, { credential: admin }] = [await credentialOf(r.sessionFile(r.member)), await sdkSession(r.installed, r.sdk, r.owner, 'admin')];
    if (admin === null) throw new Error("the owner's administrator's session");
    await keptOut(r, checks, 'a person is refused what neither her role nor the plane of her session gives her', [
        ['the member, a Space she is not of', member, ['beta', 'gamma'].flatMap((space) => memoryCalls(r, space)), 'not_a_member'],
        ['the member, the administration', member, administrationCalls(r, 'all'), 'operation_not_permitted'],
        ["the owner on her data session, what the administration writes", r.credential('owner'), administrationCalls(r, 'writes'), 'admin_session_required'],
        ["the owner on her administrator's session, the memory", admin, memoryCalls(r), 'data_session_required'],
    ]);
    const bare = await r.rest.ask("a key's request with no proof", `${r.settings.core}/v1/projects/${r.project}/spaces`, null, { headers: { authorization: `Bearer ${String(credentialsFile(r.keyFile('writer')).GB_API_KEY)}` } });
    checks.push(refusalHolds("a key's bearer with no request proof", bare.refused, 'client_proof_missing'));
    await keptOut(r, checks, "a key's bearer answers no other client key", [['every operation of the memory', { ...writer, clientKey: await generateClientKey() }, memoryCalls(r), 'unauthorized']]);
}

/** What is another's alone: a conversation, its asker's; a writing not published, its writer's, at each door it could be read by; and the project, to a person of none of its roles, at the edge. */
async function ofAnothers(r: Rehearsal, checks: Check[]): Promise<void> {
    const alpha = r.need('alpha');
    const [reader, member] = [await credentialOf(r.keyFile('reader')), await credentialOf(r.sessionFile(r.member))];
    const hers = memoryCalls(r, 'alpha', ['chat', 'history']).filter(([operation]) => operation !== 'createConversation');
    await keptOut(r, checks, 'a conversation is none to anyone but its asker, who read its Space too', [["another app's key", reader, hers, 'conversation_not_found'], ['a member', member, hers, 'conversation_not_found']]);

    const [unpublished = ''] = r.writtenIn('alpha').filter((id) => r.made.own[id]?.words === NOTES.local);
    r.made.ids.unpublished = unpublished;
    const seen: Record<string, boolean> = {};
    for (const [who, credential] of [["another app's key", reader], ['the owner', r.credential('owner')]] as const) {
        const asked = async (operation: string, input: Json) => r.value(await r.sdk.call(credential, operation, { projectId: r.project, spaces: [alpha], ...input }), `${operation} for ${who}`);
        const { items } = await feedRead((cursor) => asked('readChanges', cursor === null ? {} : { cursor }));
        seen[`the feed, to ${who}`] = items.size > 0 && !items.has(unpublished);
        seen[`a read by its id, to ${who}`] = listOf(dataOf(await asked('toolRead', { doc: unpublished, page: 1 })).passages).length === 0;
    }
    const found = listOf(r.ok(await r.key('reader', ['search', '--file', '-', '--spaces', alpha], { stdin: NOTES.local }), 'a search for its words').data);
    seen["a search of its words, to another app's key"] = found.length > 0 && found.every((row) => row.documentId !== unpublished);
    checks.push(check('what its writer did not publish is given to no one else', seen, `${found.length} rows of others`));

    const authorization = await edgeToken(r, r.outsider);
    const [identities, spaces] = [await edgeIdentities(r, authorization), await edgeSpaces(r, authorization)];
    checks.push(refusalHolds("the project's identities at the edge, to a person who has no part in it", identities.refused, 'not_a_member'));
    checks.push(check("the project's Spaces at the edge, to a person who has no part in it", { none: spaces.refused === null && listOf(asJson(spaces.value).data).length === 0 }, spaces.refused ?? spacesSaid(spaces.value)));
}

/** A name marked while the project keeps every person's from the release: no model is shown it, and the mark is counted unused; the policy then put back. */
async function ofAMark(r: Rehearsal, checks: Check[]): Promise<void> {
    const policy = async () => r.ok(await r.as(r.owner, ['policy', 'get']), 'the policy');
    const releases = async (level: string) => r.ok(await r.admin(r.owner, ['policy', 'set', '--release', JSON.stringify({ PERSON: level })]), `a person's name ${level}`);
    const was = await policy();
    const kept = await releases('forbidden');
    const marked = r.ok(await r.key('writer', ['search', '--file', '-', '--spaces', r.need('alpha'), '--want', 'answer', '--consent', 'clear', '--clear', ERASED.name], { stdin: ENGLISH.question }), 'a search with her name marked');
    const { marksUnused, text } = asJson(marked.answer);
    checks.push(check("a name marked where the project lets no person's out is shown no model", {
        "the person's name alone kept": sameJson(kept, { ...was, release: { ...asJson(was.release), PERSON: 'forbidden' } }), 'its mark unused': marksUnused === 1, 'her name not in its words': !holdsWriting(String(text), ERASED.name),
    }, { marksUnused, text }));
    await leaves(r, checks, 'the search with a name marked that the project keeps', { reader: readerKey(r, 'writer'), collection: 'search', want: 'answer', rows: { atLeast: listOf(marked.data).length }, writings: openedFor(listOf(marked.data)), results: 0 });
    await releases('on_request');
    checks.push(check('the release of names is put back as it was', { 'as it was': sameJson(await policy(), was) }));
}
