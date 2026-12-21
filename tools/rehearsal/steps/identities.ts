// The journey's tenth step: the people the documents name as identities of the project. Each operation on their classes is read back in the
// list, class by class; what a person and an app's end user ask is read open and closed, by its id, and changes nothing itself; and the
// edge's REST plane lists what the core does.

import { readFileSync } from 'node:fs';
import { PAGE_MOST } from '../../../packages/masker-wire/src/index.ts';
import { knowSecret } from '../../../packages/sdk/src/index.ts';
import { check, clearHolds, sameSet, says, type Check, type Conditions } from '../checks.ts';
import { asJson, listOf, texts, type Json } from '../contracts.ts';
import { credentialOf, type Called } from '../doors.ts';
import { GERMAN, SPANISH } from '../material.ts';
import { STAGES_MS, type Rehearsal, type Step } from '../rehearsal.ts';
import { identityOf, leaves, openedFor, readerSession } from './readings.ts';
import { keptOut } from './rights.ts';

/** The project's identities as its owner lists them masked, its pages of one generation -- read again where the installation published one meanwhile --, and the rows of its longest page. */
export async function identitiesOf(r: Rehearsal, limit = PAGE_MOST): Promise<{ readonly generation: number; readonly rows: readonly Json[]; readonly most: number }> {
    return r.until('a list of the identities at one generation', async () => {
        const [generations, sizes] = [new Set<unknown>(), [] as number[]];
        const read = await r.pages(async (cursor) => {
            const page = r.ok(await r.as(r.owner, ['identities', 'list', '--limit', String(limit), ...(cursor === null ? [] : ['--cursor', cursor])]), 'the identities');
            generations.add(page.generation);
            sizes.push(listOf(page.data).length);
            return page;
        });
        if (!read.whole) throw new Error('the identities: their pages do not end');
        return generations.size === 1 ? { generation: Number([...generations][0]), rows: read.items, most: Math.max(...sizes) } : null;
    }, STAGES_MS);
}

/** The same list read by its owner in clear, in one page, which holds more than the run's documents name; held to the audit line it leaves. */
export async function identitiesInClear(r: Rehearsal, checks: Check[]): Promise<Json> {
    const read = r.ok(await r.as(r.owner, ['identities', 'list', '--consent', 'clear', '--limit', String(PAGE_MOST)]), 'the identities in clear');
    await leaves(r, checks, "the owner's list of the identities in clear", { reader: readerSession(r.owner.subject), collection: 'identities', want: 'identities', rows: listOf(read.data).length, writings: openedFor(listOf(read.data)), results: 0 });
    if (read.nextCursor !== null) throw new Error('the identities in clear: one page does not hold them');
    return read;
}

/** An operation that names the classes' current generation, which the installation's own step may move between the two: asked again where it did. */
async function atCurrent(r: Rehearsal, argv: readonly string[], what: string): Promise<Json> {
    return r.until(what, async () => {
        const run = await r.admin(r.owner, [...argv, '--generation', String((await identitiesOf(r)).generation)]);
        return asJson(run.json).code === 'generation_moved' ? null : r.ok(run, what);
    }, STAGES_MS);
}

/** Whether each of `groups` is one class, apart from every other group's and told by the smallest of its ids, as each member's own row says its class. */
const standApart = (rows: readonly Json[], groups: ReadonlyArray<readonly string[]>): boolean => groups.every((group) => group.every((id) => {
    const { root, members } = asJson(rows.find((row) => row.identity === id));
    const held = texts(members);
    return root === held.toSorted()[0] && group.every((x) => held.includes(x)) && groups.every((other) => other === group || !other.some((x) => held.includes(x)));
}));

/** What an operation answers of the classes it named: `groups` and no other, each of persons; a link it says refused is one that would have joined two. */
const answers = (reply: Json, groups: ReadonlyArray<readonly string[]>): Conditions => {
    const classes = listOf(reply.classes);
    const at = (id: unknown): number => classes.findIndex((held) => texts(held.members).includes(id));
    return {
        'as answered': standApart(classes.flatMap(({ root, members }) => texts(members).map((identity) => ({ identity, root, members }))), groups), 'those classes alone': classes.length === groups.length,
        'each of persons': classes.every((held) => held.type === 'PERSON'), 'a link refused between two of them alone': listOf(reply.refused).every(({ identity, other }) => at(identity) !== at(other)),
    };
};

/** An identity as both lists say it: its id, its type, its tag and its class. */
export const told = ({ identity, type, tag, root, members }: Json): string => JSON.stringify([identity, type, tag, root, members]);

/** An edge token minted anew by the CLI on a person's session, the owner's where no other is named; and the header a program of hers sends the edge, off the file it wrote. */
export async function edgeToken(r: Rehearsal, person = r.owner): Promise<string> {
    r.ok(await r.as(person, ['auth', 'edge-token', '--out', r.out(r.file(`${person.label}.header`))]), `the ${person.label}'s edge token`);
    return edgeAuthorization(r, person.label);
}
export function edgeAuthorization(r: Pick<Rehearsal, 'file'>, label = 'owner'): string {
    const header = readFileSync(r.file(`${label}.header`), 'utf8').trim().replace(/^Authorization: /, '');
    knowSecret(header.replace(/^Bearer /, ''));
    return header;
}

/** What the edge's REST plane answers on an edge token of the run's project: its Spaces; and its identities, masked, in one page. */
export const edgeSpaces = (r: Rehearsal, authorization: string): Promise<Called> =>
    r.rest.ask("the edge's Spaces", `${r.settings.edge}/v1/projects/${r.project}/spaces`, 'edgeListSpaces', { headers: { authorization } });
export const edgeIdentities = (r: Rehearsal, authorization: string): Promise<Called> =>
    r.rest.ask("the edge's identities", `${r.settings.edge}/v1/projects/${r.project}/identity-lists?limit=${PAGE_MOST}`, 'edgeListIdentities', { method: 'POST', headers: { authorization, 'content-type': 'application/json' }, body: '{}' });

export const IDENTITIES: Step = {
    name: "identities, a person's requests, and the edge's REST plane",
    async run(r, checks) {
        const people = [...GERMAN.people, ...SPANISH.people];
        const [m, w, f, a] = people.map((name) => identityOf(r.tagOf(name))) as [string, string, string, string];
        const { listed, paged } = await r.until("the documents' people among the identities, whole and in pages of five at one generation", async () => {
            const { rows, generation } = await identitiesOf(r);
            if (![m, w, f, a].every((id) => rows.some((row) => row.identity === id))) return null;
            const fives = await identitiesOf(r, 5);
            return fives.generation === generation ? { listed: rows, paged: fives } : null;
        }, STAGES_MS);
        const isNamed = (id: string): boolean => listed.some((row) => row.identity === id && [row.documents, row.passages, row.writings].every((count) => Number(count) >= 1));
        checks.push(check("the project's people are listed as persons, each once, in a class of her own with its members, the same in pages of five", {
            'each identity as its tag says it': listed.every((row) => row.tag === `[${String(row.type)}_${String(row.identity)}]`), 'each of them by her own': people.every((name) => listed.some((row) => row.tag === r.tagOf(name))),
            'each apart from the others': standApart(listed, [[m], [w], [f], [a]]), 'each in a document, a passage and a writing at the least': [m, w, f, a].every(isNamed),
            'the same in pages of five': sameSet(paged.rows.map((row) => row.identity), listed.map((row) => row.identity)), 'five a page at the most': paged.most <= 5,
        }, listed.map((row) => `${String(row.tag)} of ${texts(row.members).length}`)));
        const whole = await identitiesInClear(r, checks);
        checks.push(check('the owner reads them in clear, each name beside its own tag', clearHolds(whole, 'app_encrypted.v1', people.map((name) => r.tagOf(name)), r.known), `${listOf(whole.data).length} listed`));

        /** An operation's answer and then the list, each saying the named people stand in `groups`, `own` those the answer names. */
        const stand = async (what: string, reply: Json, own: ReadonlyArray<readonly string[]>, groups: ReadonlyArray<readonly string[]>) => {
            const { rows, generation } = await identitiesOf(r);
            checks.push(check(what, { ...answers(reply, own), 'as the list reads': standApart(rows, groups), 'at its generation or one after it': generation >= Number(reply.generation) }, rows.filter((row) => [m, w, f, a].includes(String(row.identity))).map(told)));
        };
        const admin = (argv: readonly string[]) => r.admin(r.owner, ['identities', ...argv]);
        await stand('two identities an administrator links are one class, the others apart', r.ok(await admin(['link', m, w]), 'two identities linked'), [[m, w]], [[m, w], [f], [a]]);
        const parted = await atCurrent(r, ['identities', 'unmerge', '--members', w], 'the class unmerged');
        await stand('the class unmerged, its members are apart again', parted, [[m], [w]], [[m], [w], [f], [a]]);
        await stand('the parted member linked to a third is of one class with it, the first apart', r.ok(await admin(['link', w, f]), 'the parted member linked to a third'), [[w, f]], [[m], [w, f], [a]]);
        const across = await admin(['link', m, f]);
        const removed = await atCurrent(r, ['identities', 'remove-unmerge', '--unmerge', String(parted.generation)], 'the unmerge removed');
        checks.push(check('the unmerge removed, the two it parted are told in the classes they stand in', answers(removed, [[m], [w, f]]), removed.classes));
        const joined = r.ok(await admin(['link', m, f]), 'the same link once the unmerge is removed');
        const after = await identitiesOf(r);
        r.followed(checks, 'a link that would join through a third the two an unmerge parted', asJson(across.json), 'link_across_veto', 'the unmerge removed: the same link stands, the three one class', {
            ...answers(joined, [[m, w, f]]), 'as the list reads': standApart(after.rows, [[m, w, f], [a]]),
        }, joined.classes);
        await stand('two identities an administrator vetoes stay apart', r.ok(await admin(['veto', w, a]), 'two identities vetoed'), [[m, w, f], [a]], [[m, w, f], [a]]);
        const crossing = await admin(['link', a, m]);
        checks.push(check('the veto holds: a link that would join the vetoed pair through their classes is refused, the classes as they were', {
            refused: asJson(crossing.json).code === 'link_across_veto', 'as they were': standApart((await identitiesOf(r)).rows, [[m, w, f], [a]]),
        }, asJson(crossing.json).code));
        await requests(r, checks, [m, w, f]);
        const now = await identitiesOf(r);
        checks.push(check('no request and no closure changed the identities: each listed, its class as the administrator left it', { 'as they were': standApart(now.rows, [[m, w, f], [a]]) }, now.rows.length));

        const authorization = await edgeToken(r);
        const [atEdge, first] = await r.until('the identities at the edge and at the core, at one generation', async () => {
            const edge = await edgeIdentities(r, authorization);
            const core = r.ok(await r.as(r.owner, ['identities', 'list', '--limit', String(PAGE_MOST)]), 'the identities');
            return edge.refused !== null || asJson(edge.value).generation === core.generation ? [edge, core] as const : null;
        }, STAGES_MS);
        const shown = listOf(asJson(atEdge.value).data).map(told);
        checks.push(check("the edge's REST plane, on the owner's edge token, lists the identities the core does, masked", {
            answered: atEdge.refused === null, 'the same, each with its class': sameSet(shown, listOf(first.data).map(told)),
        }, { refused: atEdge.refused, listed: shown.length }));
        await leaves(r, checks, 'what she read of them masked, at the core and at the edge,', null);
    },
};

/** An erasure an app's end user asks and a veto a member asks: both read open by the administrators, oldest first, each closed and read so by its asker alone. */
async function requests(r: Rehearsal, checks: Check[], [m, w, f]: readonly [string, string, string]): Promise<void> {
    const endUser = String(r.ok(await r.key('writer', ['end-users', 'create']), "an app's end user").endUserId);
    const hers = async (request: string) => r.key('writer', ['requests', 'get', request, '--end-user', endUser]);
    const asked = r.ok(await r.key('writer', ['requests', 'erasure', f, '--end-user', endUser]), 'an erasure asked by the end user');
    const vetoed = r.ok(await r.as(r.member, ['requests', 'veto', m, w]), 'a veto asked by the member');
    const [erasure, veto] = [String(asked.requestId), String(vetoed.requestId)];
    const [smaller, other] = [m, w].toSorted();
    const isErasure = (x: unknown, state: string) => says(x, { requestId: erasure, kind: 'erasure', identity: f, other: null, state });
    const isVeto = (x: unknown, state: string) => says(x, { requestId: veto, kind: 'veto', identity: smaller, other, state });
    const [another, member] = [await credentialOf(r.keyFile('reader')), await credentialOf(r.sessionFile(r.member))];
    const of = { projectId: r.project };
    await keptOut(r, checks, "an end user is her own app's alone, and a request is read by its asker alone", [
        ["another app's key, in her name", another, [['askErasure', { ...of, endUser, identity: f }], ['getPersonRequest', { ...of, endUser, requestId: erasure }]], 'end_user_not_found'],
        ['a member, of her request', member, [['getPersonRequest', { ...of, requestId: erasure }]], 'person_request_not_found'],
        ["she, of the member's", await r.keyCredential('writer'), [['getPersonRequest', { ...of, endUser, requestId: veto }]], 'person_request_not_found'],
    ]);
    const open = await r.listed(r.owner, ['requests', 'list'], 'the open requests');
    checks.push(check("an end user's erasure request and a member's veto request stand open, to each asker and to the administrators, the oldest first", {
        'the erasure, as answered': isErasure(asked, 'open'), 'the veto, as answered': isVeto(vetoed, 'open'), 'the erasure, as its asker reads it': isErasure(r.ok(await hers(erasure), 'her request, read'), 'open'),
        'the two listed, no other': open.length === 2, 'the oldest first': isErasure(open[0], 'open') && isVeto(open[1], 'open'), "the first the end user's": says(open[0]?.askedBy, { kind: 'end_user', id: endUser, appId: r.need('app_writer') }),
        "the second the member's": says(open[1]?.askedBy, { kind: 'member', id: r.member.subject }),
    }, open.map((x) => `${String(x.kind)} by ${String(asJson(x.askedBy).kind)}`)));
    const refused = r.ok(await r.admin(r.owner, ['requests', 'close', erasure, '--outcome', 'refused']), 'the erasure request closed');
    const done = r.ok(await r.admin(r.owner, ['requests', 'close', veto, '--outcome', 'done']), 'the veto request closed');
    const left = await r.listed(r.owner, ['requests', 'list'], 'the open requests again');
    checks.push(check('each closed as the administrator closed it, none open, each asker reading hers so', {
        'the erasure refused': isErasure(refused, 'refused'), 'the veto done': isVeto(done, 'done'), 'none open': left.length === 0, 'the end user reads hers refused': isErasure(r.ok(await hers(erasure), 'her request, read again'), 'refused'),
        'the member reads hers done': isVeto(r.ok(await r.as(r.member, ['requests', 'get', veto]), 'the veto request, read again'), 'done'),
    }, { refused: refused.state, done: done.state, left: left.length }));
    r.ok(await r.key('writer', ['end-users', 'delete', endUser]), 'the end user deleted');
    const gone = await hers(erasure);
    checks.push(check('the end user deleted, no request is read in her name', { 'she is found no more': asJson(gone.json).code === 'end_user_not_found' }, asJson(gone.json).code));
}
