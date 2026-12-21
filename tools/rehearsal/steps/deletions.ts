// The journey's twelfth and last steps: a document's, a Space's, a key's, an app's and the project's deletion. What each must take is asked
// before it and after it at every door that gave it; what it must leave is read whole, before and after (standing.ts), with the other
// Spaces, keys and apps and the owner's other project, each by its id.

import { check, refusalHolds, sameJson, sameSet, type Check } from '../checks.ts';
import { asJson, listOf, type Json } from '../contracts.ts';
import { credentialOf } from '../doors.ts';
import { COPY_QUESTION, GERMAN } from '../material.ts';
import type { Own, Rehearsal, Step } from '../rehearsal.ts';
import { sdkSession } from '../signIns.ts';
import { askedAgain } from './answers.ts';
import { edgeSpaces, edgeToken } from './identities.ts';
import { controlStands, keysRead, revokedSince } from './project.ts';
import { dataOf, leaves, pageRead, readAs, readsNone, tool } from './readings.ts';
import { went } from './replies.ts';
import { administrationCalls, keptOut, memoryCalls } from './rights.ts';
import { lastRetired, standing, standsPast, type Standing } from './standing.ts';

/** A question asked in a conversation of the writer's key, in its Space, until it is answered. */
export const asks = (r: Rehearsal, conversation: string, space: string, question: string): Promise<Json> => askedAgain(async () =>
    r.ok(await r.key('writer', ['chat', 'send', r.need(conversation), '--file', '-', '--want', 'answer', '--space', r.need(space)], { stdin: question }), `a question asked in ${space}`));

/** Whether a document's row says the change that was made to it, one more than before, its version and its stage as they were. */
export const changedTo = (change: string, before: Json | undefined, after: Json | undefined): boolean =>
    after?.change === change && after.changes === Number(before?.changes) + 1 && after.version === before?.version && after.stage === before?.stage;

/** A question the owner's host asks the memory in alpha, masked: the document of each row. */
export const searchedByHost = async (r: Rehearsal, question: string): Promise<readonly string[]> =>
    listOf(r.value(await r.hosted.tool('genesysbrain_search', { projectId: r.project, question, spaces: [r.need('alpha')] }), 'a search by the hosted MCP').data).map((row) => String(row.documentId));

/** Whether some of the run's keys, read before and after, are as they were, and each live then. */
const keptKeys = (names: readonly string[], before: Readonly<Record<string, Json>>, after: Readonly<Record<string, Json>>): boolean =>
    names.every((name) => before[name]?.revokedAt === null && sameJson(after[name], before[name]));

export const DELETIONS: Step = {
    name: "a document's, a Space's, a key's and an app's deletion, each reaching what it must and no more",
    async run(r, checks) {
        const german = r.document('de').documentId;
        const tag = r.tagOf(GERMAN.people[0] as string);
        const readGerman = () => pageRead(r, german, 'the German document');
        const searched = async () => listOf(r.ok(await r.key('writer', ['search', '--file', '-', '--spaces', r.need('alpha')], { stdin: GERMAN.question }), 'a search of it').data).map((row) => String(row.documentId));
        // Where the memory holds whom it names, or one of her class, which other documents name.
        const named = async () => dataOf(await tool(r, 'writer', 'entity', { tag }, ['alpha'], 'where the memory holds whom it names'));
        // An answer is retired where its completion was shown a passage that went, cited or not: every one asked in alpha. One asked in beta stands.
        r.made.ids.elsewhere = String(r.ok(await r.key('writer', ['chat', 'new', '--space', r.need('beta')]), 'a conversation in beta').conversationId);
        await asks(r, 'elsewhere', 'beta', COPY_QUESTION);
        const [before, held, found, hers] = [await standing(r, german), await readGerman(), await searched(), await named()];
        r.ok(await r.admin(r.owner, ['documents', 'delete', german, '--space', r.need('alpha')]), 'the German document deleted');
        went(r, german);
        const [after, gone, left, hosted, none] = [await standing(r, german), await readGerman(), await searched(), await searchedByHost(r, GERMAN.question), await named()];
        const elsewhere = listOf(hers.places).filter((place) => place.document !== german);
        const toOwner = dataOf(await r.owned('toolRead', { doc: german, page: 1, spaces: [r.need('alpha')] }));
        checks.push(check('a document deleted is read and found no more, by its page, a search, its records or whom it names; the feed says it deleted', {
            'read before': held.behind !== null, 'read no more, on a key or on a session': readsNone(gone.data) && readsNone(toOwner), 'searched before': found.includes(german),
            'no row of it after, others there': [left, hosted].every((rows) => rows.length > 0 && !rows.includes(german)), 'its records before, none after': before.its.length > 0 && after.its.length === 0,
            'whom it names in it before, and after wherever else she stood, no more and no less': elsewhere.length === listOf(hers.places).length - 1 && sameJson([none.found, none.places_total, none.places], [elsewhere.length > 0, elsewhere.length, elsewhere]), 'deleted in the feed': changedTo('deleted', before.feed.get(german), after.feed.get(german)),
        }, { gone: gone.data.error, rows: left, row: after.feed.get(german) }));
        checks.push(check('the answer that rested on it is retired, its words gone; every other document, record and turn stands as it was', { ...lastRetired(before, after, 'sdkConversation', 'deleted'), ...standsPast(before, after, { document: german, because: 'deleted' }) },
            { units: before.units.size, pages: before.pages.size, its: before.its }));
        const again = await r.admin(r.owner, ['documents', 'delete', german, '--space', r.need('alpha')]);
        checks.push(refusalHolds('deleted again, it is not found', asJson(again.json), 'document_not_found'));

        const past = await ofASpace(r, checks, after);

        const names = ['closer', 'limited', 'writer', 'heir'];
        const whole = await keysRead(r, names);
        r.ok(await r.admin(r.owner, ['keys', 'revoke', r.need('key_closer')]), "the closer's key revoked");
        const [closer, keys] = [await r.key('closer', ['auth', 'status']), await keysRead(r, names)];
        checks.push(check('a key revoked is refused, and every other key as it was', {
            refused: asJson(closer.json).code === 'unauthorized', 'it, revoked': revokedSince(whole.closer, keys.closer), 'the others as they were': keptKeys(['limited', 'writer', 'heir'], whole, keys),
        }, asJson(closer.json).code));

        const apps = async () => new Map((await r.listed(r.owner, ['apps', 'list'], 'the apps')).map((app) => [String(app.appId), app]));
        const appsBefore = await apps();
        r.ok(await r.admin(r.owner, ['apps', 'delete', r.need('app_limited')]), 'the limited app deleted');
        const [app, limited, appsAfter, last] = [await r.as(r.owner, ['apps', 'get', r.need('app_limited')]), await r.key('limited', ['auth', 'status']), await apps(), await keysRead(r, names)];
        const others = [...appsBefore.keys()].filter((id) => id !== r.need('app_limited'));
        checks.push(check('an app deleted is found no more, its key ended with it; every other app and key as it was', {
            'found no more': asJson(app.json).code === 'app_not_found', 'its key refused': asJson(limited.json).code === 'unauthorized', 'its key revoked': revokedSince(keys.limited, last.limited),
            'the other apps as they were': appsBefore.has(r.need('app_limited')) && sameSet([...appsAfter.keys()], others) && others.every((id) => sameJson(appsAfter.get(id), appsBefore.get(id))),
            'the other keys as they were': keptKeys(['writer', 'heir'], keys, last) && sameJson(last.closer, keys.closer),
        }, { app: asJson(app.json).code, key: asJson(limited.json).code, apps: appsAfter.size }));
        checks.push(check('what the ended key and the ended app wrote stands, with all the rest, as it was', standsPast(past, await standing(r)), { pages: past.pages.size }));
        const key = async (name: string) => credentialOf(r.keyFile(name));
        await keptOut(r, checks, 'what a deletion ended is refused every operation of the memory', [
            ["the reader's key, its Space gone", await key('reader'), memoryCalls(r), 'unauthorized'], ["the closer's key, revoked", await key('closer'), memoryCalls(r), 'unauthorized'],
            ["the limited key, its app gone", await key('limited'), memoryCalls(r), 'unauthorized'], ['the Space gone, to its owner', r.credential('owner'), memoryCalls(r, 'gamma'), 'space_not_found'],
        ]);
    },
};

/** The Space gamma deleted, its note with it and the keys that write there; the other Spaces, what they hold and the keys that never named it, as they were: what stands since. */
async function ofASpace(r: Rehearsal, checks: Check[], before: Standing): Promise<Standing> {
    const note = r.json('gamma-note', { doc: r.need('gammaNote'), page: 1 });
    const readNote = () => r.as(r.owner, ['tools', 'read', '--file', note, '--spaces', r.need('gamma')]);
    const spaces = async () => listOf(r.ok(await r.as(r.owner, ['spaces', 'list']), 'the Spaces').data);
    const rest = ['writer', 'closer', 'limited', 'heir'];
    const [held, listed, keysBefore] = [await readNote(), await spaces(), await keysRead(r, ['reader', ...rest])];
    r.ok(await r.admin(r.owner, ['spaces', 'delete', '--space', r.need('gamma')]), 'the Space gamma deleted');
    went(r, ...r.writtenIn('gamma'));
    const [gone, left, reader, keys, after] = [await readNote(), await spaces(), await r.key('reader', ['auth', 'status']), await keysRead(r, ['reader', ...rest]), await standing(r)];
    checks.push(check('a Space deleted is listed no more and what it held read no more; the other Spaces and all they hold as they were', {
        'its note read before': readAs(r, listOf(dataOf(held.json).passages)[0]?.text, (r.made.own[r.need('gammaNote')] as Own).words) !== null, 'its note read no more': asJson(gone.json).code === 'space_not_found',
        'the others listed as they were, it alone gone': listed.some((s) => s.spaceId === r.need('gamma')) && sameJson(left, listed.filter((s) => s.spaceId !== r.need('gamma'))),
        ...standsPast(before, after), ...(await controlStands(r)),
    }, { before: listed.map((s) => s.name), after: left.map((s) => s.name), note: asJson(gone.json).code }));
    checks.push(check('the key that writes in it ends with it; every key that never named it is as it was', {
        'it, refused': asJson(reader.json).code === 'unauthorized', 'it, revoked': revokedSince(keysBefore.reader, keys.reader), 'the others as they were': keptKeys(rest, keysBefore, keys),
    }, asJson(reader.json).code));
    return after;
}

export const PROJECT_DELETION: Step = {
    name: "the project's deletion, reaching every key and door of it, and nothing of another",
    async run(r, checks) {
        const { project } = r;
        await leaves(r, checks, 'what the run read since, nothing of it in clear,', null);
        const projects = async () => (await r.listed(r.owner, ['projects', 'list'], 'the projects')).map((p) => String(p.projectId));
        r.ok(await r.admin(r.owner, ['administrators', 'add', r.outsider.subject]), 'the outsider an administrator again');
        const byAdmin = await r.admin(r.outsider, ['projects', 'delete', '--project-id', project]);
        const listed = await projects();
        checks.push(refusalHolds("the project's deletion is its owner's alone: an administrator of it is refused", asJson(byAdmin.json), 'operation_not_permitted'));
        checks.push(check('...and the project stands, its key alive', { 'listed still': sameSet(listed, [project, r.need('control')]), 'its key alive': asJson((await r.key('writer', ['auth', 'status'])).json).keyId === r.need('key_writer') }, listed));
        const authorization = await edgeToken(r);
        const atEdge = () => edgeSpaces(r, authorization);
        const atHost = () => r.hosted.tool('genesysbrain_spaces', { projectId: project });
        const namesAlpha = ({ value }: { readonly value: unknown }): boolean => listOf(asJson(value).data).some((space) => space.spaceId === r.need('alpha'));
        const [edgeBefore, hostBefore] = [await atEdge(), await atHost()];
        r.ok(await r.admin(r.owner, ['projects', 'delete', '--project-id', project]), 'the project deleted by its owner');
        r.ledger.gone('project', `rehearsal-${r.run}`);
        const keys = [await r.key('writer', ['auth', 'status']), await r.key('heir', ['auth', 'status'])];
        const [owner, outsider] = [await r.as(r.owner, ['spaces', 'list']), await r.as(r.outsider, ['spaces', 'list'])];
        const [edge, host, left] = [await atEdge(), await atHost(), await projects()];
        const code = (problem: unknown) => asJson(problem).code;
        checks.push(check("the project deleted, its keys are refused, and neither its owner, its administrator, the edge nor the hosted MCP finds it", {
            'each of its keys refused': keys.every((k) => code(k.json) === 'unauthorized'), 'its owner finds none': code(owner.json) === 'project_not_found', 'its administrator finds none': code(outsider.json) === 'project_not_found',
            'at the edge before, not after': namesAlpha(edgeBefore) && code(edge.refused) === 'project_not_found', 'by the hosted MCP before, not after': namesAlpha(hostBefore) && code(host.refused) === 'project_not_found',
        }, { keys: keys.map((k) => code(k.json)), owner: code(owner.json), administrator: code(outsider.json), edge: code(edge.refused), host: code(host.refused) }));
        checks.push(check("the owner's other project stands as it was, the one left", { 'it alone listed': sameSet(left, [r.need('control')]), ...(await controlStands(r)) }, left));
        const { credential: admin } = await sdkSession(r.installed, r.sdk, r.owner, 'admin');
        if (admin === null) throw new Error("the owner's administrator's session");
        await keptOut(r, checks, 'the project deleted, every operation on it is refused', [
            ["the writer's key, of the memory", await credentialOf(r.keyFile('writer')), memoryCalls(r), 'unauthorized'], ["the heir's key, of the memory", await credentialOf(r.keyFile('heir')), memoryCalls(r), 'unauthorized'],
            ['its owner, of the memory', r.credential('owner'), memoryCalls(r), 'project_not_found'], ['its owner, of its administration', admin, administrationCalls(r, 'all'), 'project_not_found'],
        ]);
    },
};
