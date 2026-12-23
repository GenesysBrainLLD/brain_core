// The journey's third and fourth steps: a project of the owner's, with its Spaces, its people, its apps, its keys and its policy, each
// read back by its id with what it was given and nothing more, and a second project of hers, the one no deletion of the run's may touch;
// a key adopted and a person's other keys revoked, the rest alive; and the masking profile, changed by an administrator alone, read whole
// again after each refused change.

import { mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { chain } from '../chain.ts';
import { check, refusalHolds, sameJson, sameSet, type Check, type Conditions } from '../checks.ts';
import { asJson, listOf, texts, type Json } from '../contracts.ts';
import { SERVED_CORE } from '../coverage.ts';
import { credentialOf } from '../doors.ts';
import { NOTES, PROFILE } from '../material.ts';
import type { Rehearsal, Step } from '../rehearsal.ts';
import type { Person } from '../issuer.ts';
import { chainCaller } from './entrance.ts';
import { auditsOf, jobHolds, readAs } from './readings.ts';
import { administrationCalls, keptOut, memoryCalls } from './rights.ts';

export const SPACES = ['alpha', 'beta', 'gamma'] as const;
const ALL = ['ingest', 'search', 'chat', 'history'] as const;

/** The run's keys, each with the app it is of, the Spaces it writes and reads, and its operations. */
export const KEYS: Readonly<Record<string, { readonly app: string; readonly spaces: readonly string[]; readonly readSpaces: readonly string[]; readonly operations: readonly string[] }>> = {
    writer: { app: 'writer', spaces: ['alpha', 'beta'], readSpaces: ['alpha', 'beta'], operations: ALL },
    reader: { app: 'reader', spaces: ['gamma'], readSpaces: ['alpha', 'beta'], operations: ALL },
    closer: { app: 'closer', spaces: ['alpha'], readSpaces: ['alpha'], operations: ['ingest', 'search'] },
    limited: { app: 'limited', spaces: ['alpha'], readSpaces: [], operations: ['search'] },
    outsider1: { app: 'closer', spaces: ['alpha'], readSpaces: [], operations: ['search'] },
    outsider2: { app: 'closer', spaces: ['alpha'], readSpaces: [], operations: ['search'] },
};

/** The names' families a project lets out to the release, or keeps, each at `level`. */
const NAMES = ['PERSON', 'ORGANIZATION', 'LOCATION'];
export const releaseIs = (release: Json, level: string): boolean => NAMES.every((name) => release[name] === level);

/** Each Space a list gives, by its id, its name and what of a name its project lets out to the release; and some of the run's, as a list says them where that project lets every name out at `level`. */
export const spacesSaid = (list: unknown): readonly string[] => listOf(asJson(list).data).map((s) => [s.spaceId, s.name, ...NAMES.map((name) => asJson(s.release)[name])].join(' '));
export const spacesDue = (r: Rehearsal, names: readonly string[], level = 'on_request'): readonly string[] => names.map((name) => [r.need(name), name, ...NAMES.map(() => level)].join(' '));

const idsOf = (names: readonly string[], r: Rehearsal): readonly string[] => names.map((name) => r.need(name));

/** What a key says of itself, its scope held to the one it was made with: its app, its Spaces, its operations and the clear, no more and no less. */
function scopeHolds(r: Rehearsal, name: string, key: Json): Readonly<Record<string, boolean>> {
    const given = KEYS[name] as (typeof KEYS)[string];
    return {
        'its app': key.appId === r.need(`app_${given.app}`), 'the Spaces it writes': sameSet(texts(key.spaces), idsOf(given.spaces, r)), 'the Spaces it reads': sameSet(texts(key.readSpaces), idsOf(given.readSpaces, r)),
        'its operations': sameSet(texts(key.operations), given.operations), 'its clear on request': key.clear === 'on_request', 'the clear of what it only reads forbidden': key.readClear === 'forbidden',
    };
}

/** Some of the run's keys, each whole as the owner reads it by its id; and whether one of them was revoked since `before`, nothing else of it changed. */
export async function keysRead(r: Rehearsal, names: readonly string[]): Promise<Readonly<Record<string, Json>>> {
    const out: Record<string, Json> = {};
    for (const name of names) out[name] = await r.owned('getKey', { keyId: r.need(`key_${name}`) });
    return out;
}
export const revokedSince = (before: Json | undefined, after: Json | undefined): boolean =>
    typeof after?.revokedAt === 'string' && sameJson({ ...after, revokedAt: null }, before);

/** The key a creation or an adoption answered, as any reading of it gives it: without what is said of its secret, and of the key it replaced. */
function keyIn({ stored: _stored, secretShown: _shown, readSpacesDropped: _dropped, replaced: _replaced, ...key }: Json): Json { return key; }

/** A list of the project's, held to what the makings of its things answered: each of those, whole, and no other. */
const asMade = (listed: readonly Json[], made: readonly Json[], id: string): Conditions => ({
    'those made, no other': sameSet(listed.map((x) => x[id]), made.map((x) => x[id])), 'each as its making answered': listed.every((x) => made.some((one) => sameJson(x, one))),
});

/** What a project's policy lets out, as a key of its own says it: each family's exit, and each name's to the release. */
const opens = (policy: Json): { readonly families: Json; readonly release: Json } =>
    ({ families: Object.fromEntries(Object.entries(asJson(policy.families)).map(([family, exit]) => [family, { exit }])), release: asJson(policy.release) });

/** A key's own status, held to the key as it was made and to its project's policy: whose it is, its scope, its end and what it lets out. */
const answersFor = (r: Rehearsal, status: Json, key: Json, name: string, policy: Json): Readonly<Record<string, boolean>> => ({
    'that key': status.kind === 'api_key' && status.keyId === key.keyId, 'bound to its client key': status.bound === true, 'of the project': status.projectId === r.project, ...scopeHolds(r, name, status), 'its end': status.expiresAt === key.expiresAt,
    'what its project lets out': sameJson({ families: status.families, release: status.release }, opens(policy)),
});

/** A project of the owner's, made under a key the ledger holds before it is asked: what its creation answered. */
async function made(r: Rehearsal, name: string): Promise<Json> {
    const key = randomUUID();
    r.ledger.put({ kind: 'project', name, key });
    const created = r.ok(await r.admin(r.owner, ['projects', 'create', name, '--idempotency-key', key]), `the project ${name}`);
    r.ledger.put({ kind: 'project', name, key, id: String(created.projectId) });
    return created;
}

const masked = (project: Json | undefined, version: number, off: readonly string[]): boolean => asJson(project?.masking).version === version && sameSet(texts(asJson(project?.masking).off), off);

/** The second project's note, as its owner reads it again: what a deletion of another project's leaves as it was. */
export async function controlStands(r: Rehearsal): Promise<Readonly<Record<string, boolean>>> {
    const of = { projectId: r.need('control') };
    const projects = await r.listed(r.owner, ['projects', 'list'], 'the projects');
    const spaces = await r.sdk.call(r.credential('owner'), 'listSpaces', of);
    const read = await r.sdk.call(r.credential('owner'), 'toolRead', { ...of, spaces: [r.need('kept')], doc: r.need('controlNote'), page: 1 });
    const audits = await auditsOf(r, r.need('control'));
    return {
        'the other project listed': projects.some((p) => p.projectId === r.need('control') && p.role === 'owner'),
        'its Space listed, alone': sameSet(listOf(asJson(spaces.value).data).map((s) => s.spaceId), [r.need('kept')]),
        'its document read': listOf(asJson(asJson(read.value).data).passages).some((p) => readAs(r, p.text, NOTES.control) !== null), 'nothing of it read in clear': audits.length === 0,
    };
}

export const PROJECT: readonly Step[] = [
    {
        name: 'a project, its Spaces, its people, its apps and its keys',
        async run(r, checks) {
            const s = r.settings;
            const name = `rehearsal-${r.run}`;
            const created = await made(r, name);
            r.made.ids.project = String(created.projectId);
            checks.push(check('the project is made, its maker its owner, its masking profile unset', {
                'its name': created.name === name, 'its maker its owner': created.role === 'owner' && created.ownerId === r.owner.subject, 'no other administrator': sameSet(texts(created.administrators), [r.owner.subject]),
                active: created.status === 'active', 'its records extracted': created.recordExtraction === true, 'its masking profile unset': masked(created, 0, []),
            }, created));
            // The project no step deletes: what a deletion of the run's reaches beyond its own is seen on it (controlStands).
            const control = await made(r, `${name}-control`);
            r.made.ids.control = String(control.projectId);
            r.made.ids.kept = String(r.ok(await r.admin(r.owner, ['spaces', 'create', 'kept', '--project', r.need('control')]), "the control's Space").spaceId);
            const note = await r.sdk.call(r.credential('owner'), 'ingestMemory', { projectId: r.need('control'), spaceId: r.need('kept'), content: NOTES.control });
            r.made.ids.controlNote = r.wrote('kept', r.value(note, "the control's note"), { app: null }, NOTES.control).documentId;
            const listed = await r.listed(r.owner, ['projects', 'list'], 'the projects');
            checks.push(check("the owner's projects are the two, each listed as its making answered", asMade(listed, [created, control], 'projectId'), listed.map((p) => `${String(p.name)} ${String(p.role)}`)));
            for (const space of SPACES) r.made.ids[space] = String(r.ok(await r.admin(r.owner, ['spaces', 'create', space]), `the Space ${space}`).spaceId);
            const spaces = listOf(r.ok(await r.as(r.owner, ['spaces', 'list']), 'the Spaces').data);
            checks.push(check('its three Spaces are listed by their names, no name let out to the release yet', {
                'the three, no other': sameSet(spaces.map((x) => x.spaceId), idsOf(SPACES, r)), 'each by its name': SPACES.every((space) => spaces.some((x) => x.spaceId === r.need(space) && x.name === space)),
                'no release': spaces.every((x) => releaseIs(asJson(x.release), 'forbidden')),
            }, spaces.map((x) => x.name)));
            r.ok(await r.admin(r.owner, ['members', 'add', r.member.subject, '--space', r.need('alpha')]), 'the member');
            const membersOf = async (space: string) => (await r.listed(r.owner, ['members', 'list', '--space', r.need(space)], 'the members')).map((m) => m.subject);
            const [inAlpha, inBeta] = [await membersOf('alpha'), await membersOf('beta')];
            checks.push(check('the member is a member of alpha, of no other Space', { 'in alpha, alone': sameSet(inAlpha, [r.member.subject]), 'not in beta': inBeta.length === 0 }, `${inAlpha.length} in alpha, ${inBeta.length} in beta`));
            r.ok(await r.admin(r.owner, ['administrators', 'add', r.outsider.subject]), 'the outsider made an administrator');
            const administrators = async () => (await r.listed(r.owner, ['administrators', 'list'], 'the administrators')).map((a) => `${String(a.subject)} ${String(a.role)}`);
            const both = await administrators();
            checks.push(check('the outsider is an administrator for a while, the owner first', {
                'the owner first': both[0] === `${r.owner.subject} owner`, 'the outsider an administrator': both[1] === `${r.outsider.subject} admin`, 'no one else': both.length === 2,
            }, `${both.length} listed`));
            const apps: ReadonlyArray<readonly [string, readonly string[]]> = [
                ['writer', ['--kind', 'agent']], ['reader', ['--kind', 'agent']], ['closer', ['--kind', 'agent']],
                ['limited', ['--kind', 'agent', '--limits', '{"requestsPerMinute":1}']], ['host', ['--kind', 'mcp_client', '--mcp-client-id', s.mcpClient]],
            ];
            const appsMade: Json[] = [];
            for (const [app, flags] of apps) {
                appsMade.push(r.ok(await r.admin(r.owner, ['apps', 'create', app, ...flags]), `the app ${app}`));
                r.made.ids[`app_${app}`] = String(appsMade.at(-1)?.appId);
            }
            const held = await r.listed(r.owner, ['apps', 'list'], 'the apps');
            const host = r.ok(await r.as(r.owner, ['apps', 'get', r.need('app_host')]), 'the host app');
            const appOf = (app: string) => held.find((x) => x.appId === r.need(`app_${app}`));
            checks.push(check('five apps listed, each of its kind; the MCP host unverified until an administrator approves it', {
                ...asMade(held, appsMade, 'appId'), 'each of its name and kind': apps.every(([app, flags]) => appOf(app)?.name === app && appOf(app)?.kind === flags[1]),
                "the limited's rate": asJson(appOf('limited')?.limits).requestsPerMinute === 1, "the host's own client": host.mcpClientId === s.mcpClient, 'the host unverified': host.approval === 'unverified',
                'the host, read by its id, as it is listed': sameJson(host, appOf('host')),
            }, { apps: held.length, host: host.approval }));
            const keys: Record<string, Json> = {};
            for (const key of Object.keys(KEYS)) {
                const given = KEYS[key] as (typeof KEYS)[string];
                const maker = key.startsWith('outsider') ? r.outsider : r.owner;
                keys[key] = keyIn(r.ok(await r.admin(maker, ['keys', 'create', '--app', r.need(`app_${given.app}`), '--spaces', idsOf(given.spaces, r).join(','),
                    '--read-spaces', idsOf(given.readSpaces, r).join(','), '--operations', given.operations.join(','), '--name', key, '--out', r.keyFile(key)]), `the key ${key}`));
                r.made.ids[`key_${key}`] = String(keys[key]?.keyId);
            }
            const listedKeys = await r.listed(r.owner, ['keys', 'list'], 'the keys');
            checks.push(check('the six keys are listed, no other, each as its making answered', asMade(listedKeys, Object.values(keys), 'keyId'), `${listedKeys.length} listed`));
            for (const [key, made] of Object.entries(keys)) {
                const read = r.ok(await r.as(r.owner, ['keys', 'get', r.need(`key_${key}`)]), `the key ${key}, read`);
                checks.push(check(`the key ${key}, read by its id, is as it was made`, {
                    'as its making answered': sameJson(read, made), 'by its name': read.name === key, ...scopeHolds(r, key, read), 'live, its end to come': read.revokedAt === null && Date.parse(String(read.expiresAt)) > r.installed.clock.now(),
                    'held by its maker': read.heldBy === (key.startsWith('outsider') ? r.outsider : r.owner).subject,
                }, read));
            }
            const policy = r.ok(await r.as(r.owner, ['policy', 'get']), 'the policy');
            for (const key of ['writer', 'reader', 'outsider1', 'outsider2']) {
                const status = r.ok(await r.key(key, ['auth', 'status']), `the key ${key}, asked of itself`);
                checks.push(check(`the key ${key} answers for itself with the rights it was given`, answersFor(r, status, keys[key] as Json, key, policy), status));
            }
            await handedOver(r, checks, administrators, keys, policy);
            const letOut = opens(await released(r, checks, policy));
            mkdirSync(r.file('local'), { mode: 0o700 });
            const manifest = r.ok(await r.cli.gb(['init', '--project', r.project, '--app', r.need('app_writer'), '--space', r.need('alpha')], { cwd: r.file('local') }), 'the working folder');
            checks.push(check('the working folder names the installation, the project, the app and the Space', { 'its installation': manifest.endpoint === s.core, 'its project': manifest.project === r.project, 'its app': manifest.app === r.need('app_writer'), 'its Space': sameSet(texts(manifest.spaces), [r.need('alpha')]) }, manifest));
            const kept = `acc_${'a'.repeat(20)}`;
            const using = r.ok(await r.as(r.owner, ['account', 'use', kept]), 'the account kept');
            const service = r.ok(await r.as(r.owner, ['account', 'status']), 'the account service');
            const accounts = asJson((await r.as(r.owner, ['account', 'accounts', 'list'])).json);
            checks.push(check('the CLI says the account service of the installation, or that it has none, and keeps the account it is given', {
                'its answer, or its refusal where there is none': service.service === null ? accounts.code === 'account_service_none' : Array.isArray(accounts.items), 'the account it keeps': using.account === kept && service.account === kept,
            }, { service: service.service, code: accounts.code ?? null }));
            await r.keyCredential('writer');
            const { operations } = KEYS.writer as (typeof KEYS)[string];
            const spaceIds = [r.need('alpha'), r.need('beta')];
            const onKey = await chain(chainCaller(r, 'writer'), {
                rights: { kind: 'api_key', keyId: r.need('key_writer'), appId: r.need('app_writer'), projectId: r.project, spaces: spaceIds, readSpaces: spaceIds, operations, clear: 'on_request', readClear: 'forbidden', ...letOut },
                surface: SERVED_CORE, project: { projectId: r.project, spaceIds, role: 'owner', masking: { version: 0, off: [] } },
            });
            const onSession = await chain(chainCaller(r, 'owner'), {
                rights: { kind: 'session', subject: r.owner.subject, sessionUse: 'data' }, surface: SERVED_CORE, project: { projectId: r.project, spaceIds: idsOf(SPACES, r), role: 'owner', masking: { version: 0, off: [] } },
            });
            checks.push(...onKey.map((c) => ({ ...c, what: `the chain, on the writer's key: ${c.what}` })), ...onSession.map((c) => ({ ...c, what: `the chain, on the owner's session in her project: ${c.what}` })));
        },
    },
    {
        name: 'the masking profile, read, changed by an administrator, refused to anyone else',
        async run(r, checks) {
            const projectsOf = (person: Person) => r.listed(person, ['projects', 'list'], `the projects as the ${person.label} reads them`);
            const inIt = (projects: readonly Json[], project = r.project) => projects.find((p) => p.projectId === project);
            const profileOf = async (person: Person) => inIt(await projectsOf(person));
            // The control: an address written under the profile as no administrator set it, which masks every category.
            const before = r.wrote('alpha', r.ok(await r.key('writer', ['memories', 'ingest', '--file', r.text('before.txt', NOTES.before), '--publish', '--space', r.need('alpha')]), 'a note written before the profile changes'), { app: 'writer' }, NOTES.before);
            r.made.ids.beforeNote = before.documentId;
            const job = r.ok(await r.key('writer', ['jobs', 'get', before.jobId, '--wait']), "the note's first stage");
            checks.push(check('a note written before the change, under the profile unset, has its first stage', jobHolds(job, before), job));
            const change = (off: string) => ['projects', 'update', '--project-id', r.project, '--masking', JSON.stringify({ off: [off] })];
            const first = await projectsOf(r.owner);
            const was = inIt(first);
            checks.push(check('the profile reads unset: every category masked', { unset: masked(was, 0, []) }));
            /** A refused change: the whole project read again after it, its profile with it. */
            const unchanged = async (by: string) => {
                const now = await profileOf(r.owner);
                checks.push(check(`after the change refused to ${by}, the project is as it was, its profile unset`, { 'as it was': sameJson(now, was) }, asJson(now?.masking)));
            };
            const byMember = await r.admin(r.member, change(PROFILE.category));
            await unchanged('the member');
            const byOutsider = await r.admin(r.outsider, change(PROFILE.category));
            await unchanged('the outsider');
            const byCli = await r.as(r.owner, change(PROFILE.category));
            checks.push(refusalHolds("the owner on her data session, refused by the CLI before it sends: use the administrator's session", asJson(byCli.json), 'admin_session_required', false));
            await unchanged("the owner's data session by the CLI");
            const { use: _use, ...bare } = await credentialOf(r.sessionFile(r.owner));
            const onData = await r.sdk.call(bare, 'updateProject', { projectId: r.project, masking: { off: [PROFILE.category] } });
            await unchanged("the owner's data session by a program that names no use");
            const floor = await r.admin(r.owner, change('card'));
            await unchanged('the owner, of a category of the floor');
            const changed = r.ok(await r.admin(r.owner, change(PROFILE.category)), 'the profile changed by the owner');
            const [hers, asMember] = [await projectsOf(r.owner), await profileOf(r.member)];
            const [asOwner, elsewhere] = [inIt(hers), inIt(hers, r.need('control'))];
            checks.push(check("the change is the project's alone: the owner's other project is as it was, its profile unset", { 'as it was': sameJson(elsewhere, inIt(first, r.need('control'))) && masked(elsewhere, 0, []) }, asJson(elsewhere?.masking)));
            const stands = {
                'changed, as answered': changed.projectId === r.project && masked(changed, 1, [PROFILE.category]) && changed.recordExtraction === was?.recordExtraction && changed.withheld === 0,
                'read so by the owner, the rest as it was': masked(asOwner, 1, [PROFILE.category]) && sameJson({ ...asOwner, masking: was?.masking }, was), 'and by the member': masked(asMember, 1, [PROFILE.category]) && asMember?.role === 'member',
            };
            const seen = asOwner?.masking;
            r.followed(checks, 'the member changing the profile', asJson(byMember.json), 'operation_not_permitted', 'an administrator asked: the owner changes it', stands, seen);
            r.followed(checks, 'the outsider changing the profile', asJson(byOutsider.json), 'not_a_member', 'an administrator asked: the owner changes it', stands, seen);
            r.followed(checks, 'the owner changing it on her data session, by a program that names no use', onData.refused, 'admin_session_required', "the administrator's session: the owner changes it under one", stands, seen);
            r.followed(checks, "a category of the floor, which no profile switches off", asJson(floor.json), 'invalid_request', 'the request fixed: a category the profile may switch off', stands, seen);
        },
    },
];

/** The outsider's grant taken back: her keys hold no more; one adopted by the owner, with its rights, the other revoked; every other key, of `keys` as they were made, as it was. */
async function handedOver(r: Rehearsal, checks: Check[], administrators: () => Promise<readonly string[]>, keys: Readonly<Record<string, Json>>, policy: Json): Promise<void> {
    const removed = r.ok(await r.admin(r.owner, ['administrators', 'remove', r.outsider.subject]), "the outsider's grant removed");
    const left = await administrators();
    const ended = [await r.key('outsider1', ['auth', 'status']), await r.key('outsider2', ['auth', 'status'])];
    checks.push(check('the outsider is no administrator any more, and the keys she holds end with her grant', {
        removed: removed.removed === true, 'the owner alone': left.length === 1 && left[0] === `${r.owner.subject} owner`, 'both her keys refused': ended.every((k) => asJson(k.json).code === 'unauthorized'),
    }, { left: left.length, codes: ended.map((k) => asJson(k.json).code) }));
    const [first, other, herself] = [await credentialOf(r.keyFile('outsider1')), await credentialOf(r.keyFile('outsider2')), await credentialOf(r.sessionFile(r.outsider))];
    await keptOut(r, checks, 'her grant taken back, every operation is refused the outsider and a key she holds', [
        ['the memory, on a key she holds', other, memoryCalls(r), 'unauthorized'], ['the memory, on her session', herself, memoryCalls(r), 'not_a_member'], ['the administration, on her session', herself, administrationCalls(r, 'all'), 'not_a_member'],
    ]);
    const heir = r.ok(await r.admin(r.owner, ['keys', 'adopt', r.need('key_outsider1'), '--out', r.keyFile('heir')]), "the owner adopting the outsider's first key");
    r.made.ids.key_heir = String(heir.keyId);
    checks.push(check("the owner adopts the outsider's first key: a key of her own with the same rights, the old one named and revoked", {
        'the old key named': asJson(heir.replaced).keyId === r.need('key_outsider1'), 'another key': heir.keyId !== r.need('key_outsider1'), "the owner's": heir.heldBy === r.owner.subject, 'of the same lineage': heir.lineageId === r.need('key_outsider1'),
        ...scopeHolds(r, 'outsider1', heir), 'live, its end the old one\'s': heir.revokedAt === null && heir.expiresAt === keys.outsider1?.expiresAt, 'no Space it read dropped': texts(heir.readSpacesDropped).length === 0,
    }, heir));
    const revoked = r.ok(await r.admin(r.owner, ['keys', 'revoke', '--held-by', r.outsider.subject]), "the outsider's other keys revoked");
    const hers = ['outsider1', 'outsider2'];
    const after = await keysRead(r, [...Object.keys(keys), 'heir']);
    checks.push(check('what else the outsider holds is revoked, and no key of anyone else', {
        'one, the other key': revoked.revoked === 1, 'both hers revoked': hers.every((name) => revokedSince(keys[name], after[name])), 'every other as it was made': Object.keys(keys).every((name) => hers.includes(name) || sameJson(after[name], keys[name])),
        'the heir as its adoption answered': sameJson(after.heir, keyIn(heir)),
    }, { revoked: revoked.revoked, ended: Object.fromEntries(Object.entries(after).map(([name, key]) => [name, key.revokedAt])) }));
    await keptOut(r, checks, 'the key the owner adopted is refused every operation', [['the memory, on the key it was', first, memoryCalls(r), 'unauthorized']]);
    const old = await r.key('outsider1', ['auth', 'status']);
    const kept = r.ok(await r.key('heir', ['auth', 'status']), "the heir's own status");
    r.followed(checks, "the outsider's first key, revoked by its adoption", asJson(old.json), 'unauthorized', 'a live key: the heir answers, with its rights', answersFor(r, kept, keyIn(heir), 'outsider1', policy), kept);
}

/** The project's policy: what leaves in clear as a new project has it, `before`, and the three names' families let out to the release on request; as it then reads. */
async function released(r: Rehearsal, checks: Check[], before: Json): Promise<Json> {
    const set = r.ok(await r.admin(r.owner, ['policy', 'set', '--release', JSON.stringify(Object.fromEntries(NAMES.map((name) => [name, 'on_request'])))]), 'the release of names');
    const after = r.ok(await r.as(r.owner, ['policy', 'get']), 'the policy again');
    checks.push(check("the project's policy lets a person's name out to the release on request, where it did not, and changes nothing else", {
        'forbidden before': releaseIs(asJson(before.release), 'forbidden'), 'on request when read': releaseIs(asJson(after.release), 'on_request'), 'as its change answered': sameJson(after, set),
        'every family on request': Object.values(asJson(after.families)).every((level) => level === 'on_request'), 'the families as they were': sameJson(after.families, before.families),
    }, { before: before.release, after: after.release }));
    return after;
}
