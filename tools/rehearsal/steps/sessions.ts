// The journey's fifteenth step: the two shells, each answering its every line; a session the CLI keeps in the system's keychain, its client
// key rotated, the old key refused and the new one answered; and a logout, which ends that session and the edge token it minted, and no
// other of hers.

import { ENVELOPE_SKEW_SECONDS } from '../../../packages/seal/src/index.ts';
import { check, sameSet, says, type Check } from '../checks.ts';
import { asJson, listOf } from '../contracts.ts';
import { ANSWER_MS, credentialOf } from '../doors.ts';
import { profileOf, type Rehearsal, type Step } from '../rehearsal.ts';
import { edgeIdentities, edgeSpaces, edgeToken } from './identities.ts';
import { releaseIs, spacesDue, spacesSaid } from './project.ts';
import { ownersSession } from './readings.ts';
import { administrationCalls, keptOut, memoryCalls } from './rights.ts';

const KEPT = 'rehearsal-keychain';

/** The refusal of a credential that is ended, or whose key is no more its own. */
const ENDED = { code: 'unauthorized', status: 401 };

export const SESSIONS: Step = {
    name: 'sessions: the shells, a key rotated, a logout',
    async run(r, checks) {
        const { project } = r;
        const both = [project, r.need('control')];
        const admin = await r.cli.shell(['--admin', '--no-keep'], [['projects', 'list'], ['policy', 'get', '--project', project], ['administrators', 'list', '--project', project]], { as: r.owner });
        const [projects, policy, administrators] = admin.answers.map((a) => asJson(a.json));
        checks.push(check("the administrator's shell answers its every line under one session", {
            'its exit': admin.status === 0, 'her projects': sameSet(listOf(projects?.data).map((p) => p.projectId), both), "the project's policy": policy?.projectId === project, 'its names let out on request': releaseIs(asJson(policy?.release), 'on_request'),
            'its administrators, she alone': sameSet(listOf(administrators?.data).map((a) => a.subject), [r.owner.subject]),
        }, admin.answers.map((a) => a.json)));
        const data = await r.cli.shell(['shell'], [['spaces', 'list', '--project', project], ['auth', 'status'], ['spaces', 'list', '--project', r.need('control')]], { credentials: r.sessionFile(r.owner) });
        const [spaces, status, kept] = data.answers.map((a) => asJson(a.json));
        checks.push(check("the data plane's shell answers its every line on her data session", {
            'its exit': data.status === 0, "the project's Spaces": sameSet(spacesSaid(spaces), spacesDue(r, ['alpha', 'beta', 'delta', 'epsilon'])), 'her session': says(status, ownersSession(r)),
            "the other project's Space": sameSet(spacesSaid(kept), spacesDue(r, ['kept'], 'forbidden')),
        }, data.answers.map((a) => a.json)));
        await rotated(r, checks);
        const authorization = await edgeToken(r);
        const [before, hers] = [await edgeSpaces(r, authorization), await credentialOf(r.sessionFile(r.owner))];
        r.ok(await r.as(r.owner, ['auth', 'logout']), "the owner's session ended");
        const [session, after, identities] = [await r.as(r.owner, ['auth', 'status']), await edgeSpaces(r, authorization), await edgeIdentities(r, authorization)];
        const other = await r.sdk.call(r.credential('owner'), 'getCurrentCredential', {});
        const host = await r.hosted.tool('genesysbrain_spaces', { projectId: project });
        const again = r.ok(await r.cli.gb(['auth', 'login', '--out', r.out(r.sessionFile(r.owner))], { as: r.owner }), 'the owner signs in again');
        const status2 = r.ok(await r.as(r.owner, ['auth', 'status']), "the owner's new session");
        r.followed(checks, 'her session, ended by its logout', asJson(session.json), 'unauthorized', 'signed in again, she has a session', { 'hers, of the data plane, to its end': says(status2, { ...ownersSession(r), expiresAt: again.expiresAt }) }, status2);
        checks.push(check('the logout ends that session and the edge token it minted, and no other of hers', {
            'the token answered before': sameSet(spacesSaid(before.value), spacesSaid(spaces)), 'the token refused after': [after, identities].every(({ refused }) => says(refused, ENDED)), 'her session of the SDK stands': says(other.value, ownersSession(r)),
            'the host she let in stands': sameSet(spacesSaid(host.value), spacesSaid(spaces)),
        }, { before: before.refused, after: after.refused, sdk: other, host: host.refused }));
        await keptOut(r, checks, 'a session ended by its logout is refused every operation', [['of the memory', hers, memoryCalls(r), 'unauthorized'], ['of the administration', hers, administrationCalls(r, 'all'), 'unauthorized']]);
    },
};

/** A session kept in a keychain, the run's own where the system has one a profile can name: its client key rotated by the CLI, then its logout. */
async function rotated(r: Rehearsal, checks: Check[]): Promise<void> {
    const { keychain } = r.installed;
    const wait = { ms: ANSWER_MS };
    const path = r.file('rehearsal.keychain-db');
    r.ledger.put({ kind: 'keychain', name: path, profile: KEPT });
    const own = await keychain.made(path, wait) ? path : null;
    r.ok(await r.cli.gb(profileOf(r.settings, KEPT, own === null ? [] : ['--keychain', own])), 'a profile whose session is in a keychain');
    const gb = (argv: readonly string[]) => r.cli.gb(['--profile', KEPT, ...argv], { as: r.owner });
    r.ok(await gb(['auth', 'login']), 'a sign-in kept in the keychain');
    const before = await keychain.session(own, KEPT);
    const turned = await gb(['auth', 'rotate-key']);
    const after = await keychain.session(own, KEPT);
    if (before === null || after === null) throw new Error('the keychain keeps no session of the profile after its sign-in');
    const current = (credential: typeof before) => r.sdk.call(credential, 'getCurrentCredential', {});
    const [old, now, status] = [await current(before), await current(after), await gb(['auth', 'status'])];
    checks.push(check("the session's client key is rotated: the same session answers to the new key, and to the old one no more", {
        'its exit': turned.status === 0, 'the same session': String(before.bearer) === String(after.bearer), 'another key': before.clientKey.thumbprint !== after.clientKey.thumbprint, 'the old key refused': says(old.refused, ENDED),
        'the new key answered': says(now.value, ownersSession(r)), 'the CLI with it': says(status.json, ownersSession(r)),
    }, { old, now }));
    // The old key's envelopes made within the clocks' tolerance of the rotation are rightly taken still, and the run's clock may be behind the
    // installation's by as much: past twice the tolerance, the old key is one no clock within it still holds.
    await r.installed.clock.sleep((2 * ENVELOPE_SKEW_SECONDS + 1) * 1000);
    await keptOut(r, checks, 'a client key rotated away is refused every operation', [['of the memory', before, memoryCalls(r), 'unauthorized']]);
    r.ok(await gb(['auth', 'logout']), 'its logout');
    const [ended, left] = [await current(after), await keychain.session(own, KEPT)];
    if (own === null || await keychain.gone(own, wait)) r.ledger.gone('keychain', path);
    checks.push(check('its logout ends it, and the keychain keeps it no more', { 'refused after': says(ended.refused, ENDED), 'kept no more': left === null, 'nothing of it left': r.ledger.of('keychain').length === 0 }, ended));
}
