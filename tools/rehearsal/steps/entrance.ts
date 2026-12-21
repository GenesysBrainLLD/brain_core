// The journey's first two steps: what a client meets with no credential -- the surface the core and the edge serve, the masker's
// certificates --, and the run's people, made at the issuer under names of the run's own, each signed in by the CLI as a person is.

import { CLI_VERSION } from '../../../apps/cli/src/main.ts';
import { check, coverage, sameJson, servedOperations } from '../checks.ts';
import { chain } from '../chain.ts';
import { asJson, texts, type Json } from '../contracts.ts';
import { DECLARED, SERVED_CORE, SERVED_EDGE } from '../coverage.ts';
import type { Person } from '../issuer.ts';
import { profileOf, type Label, type Rehearsal, type Step } from '../rehearsal.ts';
import { sdkSession } from '../signIns.ts';

/** The chain's caller on one of the run's SDK credentials, which the SDK sends to no operation that takes none. */
export const chainCaller = (r: Rehearsal, name: string) => ({
    call: (operation: string, input: Readonly<Record<string, unknown>>) => r.sdk.call(r.credential(name), operation, input),
    certificates: () => r.sdk.certificates(r.credential(name)),
});

export const ENTRANCE: readonly Step[] = [
    {
        name: 'the installation answers, as a client meets it with no credential',
        async run(r, checks) {
            const s = r.settings;
            const profile = r.ok(await r.cli.gb(profileOf(s)), 'the profile');
            checks.push(check("the CLI's profile is of the installation given", {
                'the core': profile.endpoint === s.core, 'its environment': profile.environment === s.environment, 'its issuer': profile.issuer === s.issuer,
                "its client's id": profile.clientId === s.appClient, 'its anchor': profile.anchor === s.anchorFile, 'its default': profile.default === true,
            }, profile));
            const described = r.ok(await r.cli.gb(['describe']), 'the served surface');
            const edge = await r.rest.ask("the edge's surface", `${s.edge}/v1/openapi.json`, 'getEdgeSurface');
            const edgeDocument = asJson(edge.value);
            checks.push(coverage("the installation serves every operation this checkout's surface declares for callers", DECLARED, new Set(servedOperations([described as never, edgeDocument as never]))));
            checks.push(check('the edge serves the surface the clients were emitted from, document for document', {
                answered: edge.refused === null, 'the same document': sameJson(edgeDocument, SERVED_EDGE),
            }, String(asJson(edgeDocument.info).version)));
            const printed = texts(r.ok(await r.cli.gb(['masker', 'certificates']), "the masker's certificates").certificates);
            const bySdk = await r.sdk.certificates(null);
            checks.push(check("the masker's certificates, verified by the anchor the clients hold, the same to the CLI and to the SDK", {
                'some there': printed.length > 0, 'the same to both': sameJson(asJson(bySdk.value).certificates, printed),
            }, `${printed.length} certificates`));
            const version = r.ok(await r.cli.gb(['--version']), "the CLI's version");
            Object.assign(r.made.versions, { core: asJson(described.info).version, edge: asJson(edgeDocument.info).version, cli: version.version });
            checks.push(check("the core's surface is of the checkout's version, and the CLI names itself and its own", {
                'the core of it': asJson(described.info).version === asJson(SERVED_CORE.info).version, "the CLI's": version.name === 'gb' && version.version === CLI_VERSION,
            }, r.made.versions));
        },
    },
    {
        name: 'people sign in through the issuer',
        async run(r, checks) {
            const labels: readonly Label[] = ['owner', 'member', 'outsider'];
            for (const label of labels) {
                const username = `rehearsal-${r.run}-${label}`;
                if (await r.installed.issuer.found(username) !== null) throw new Error(`the issuer has a ${username} already, whom this run did not make`);
                const file = r.file(`${label}.person.json`);
                r.ledger.put({ kind: 'person', name: username, label, file });
                r.made.people[label] = await r.installed.issuer.make(label, username, file);
            }
            const subjects = labels.map((label) => r.person(label).subject);
            checks.push(check('three people made at the issuer, each with a subject of her own', { 'three subjects': new Set(subjects).size === labels.length && subjects.every((s) => s !== '') }));
            /** A session as its sign-in answered it and as it says itself, held to the person who signed in. */
            const sessionHolds = (what: string, { subject }: Person, login: Json, status: Json) => checks.push(check(`${what} is hers, the issuer's subject, of the data plane`, {
                'a session': status.kind === 'session', hers: status.subject === subject, 'of the data plane': status.sessionUse === 'data' && login.use === 'data',
                'bound to its client key': status.bound === true, 'still to end': Date.parse(String(status.expiresAt)) > r.installed.clock.now() && login.expiresAt === status.expiresAt,
            }, { kind: status.kind, use: status.sessionUse, expiresAt: status.expiresAt }));
            for (const person of labels.map((label) => r.person(label))) {
                const login = r.ok(await r.cli.gb(['auth', 'login', '--out', r.sessionFile(person)], { as: person }), `${person.label} signing in`);
                sessionHolds(`the ${person.label}'s session`, person, login, r.ok(await r.as(person, ['auth', 'status']), `${person.label}'s session`));
            }
            const own = await sdkSession(r.installed, r.sdk, r.owner, 'data');
            if (own.credential === null) throw new Error(`the owner's session through the SDK: ${String(own.refused?.code)}`);
            r.made.credentials.owner = own.credential;
            sessionHolds("the owner's session through the SDK", r.owner, asJson(own.value), r.value(await r.sdk.call(own.credential, 'getCurrentCredential', {}), 'that session'));
            checks.push(...(await chain(chainCaller(r, 'owner'), { rights: { kind: 'session', subject: r.owner.subject, sessionUse: 'data' }, surface: SERVED_CORE }))
                .map((c) => ({ ...c, what: `the chain, on the owner's own SDK session: ${c.what}` })));
        },
    },
];
