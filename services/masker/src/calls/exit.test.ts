// The masker's answer to a clear request, family by family (exit.ts): every combination of the levels a call can carry -- the project's
// switches, an API key's level, its app's or an MCP host's app's, the host's approval -- against the narrowest of them, family by family;
// what the reply says on each path and what the continuation binds, both from one walk of the families; a request asked masked, masked
// whatever the levels, none read; and the levels read twice, the names' release among them, which only narrow.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EXIT_FAMILIES, EXIT_LEVELS, RELEASE_FAMILIES, TLS_CLEAR, familyExits, isPresentation, narrowedPolicy, type ExitFamily, type ExitPolicy } from '../../../../packages/masker-wire/src/index.ts';
import { boundConsent, exitsOf } from './exit.ts';

const SWITCHES: ReadonlyArray<readonly ExitFamily[]> = [[], ['PERSON'], ['EMAIL', 'AMOUNT', 'CARD'], EXIT_FAMILIES];
const LEVELS = [null, 'on_request', 'forbidden'] as const;
const HOSTS = [null, 'approved', 'unverified'] as const;

/** Every policy a call can carry: each set of switches against each key's, app's and host's level. */
const POLICIES: readonly ExitPolicy[] = SWITCHES.flatMap((forbidden) => LEVELS.flatMap((key) => LEVELS.flatMap((app) => HOSTS.map((host) => ({ forbidden, released: [], key, app, host })))));

/** The narrowest level a family meets under `policy`: forbidden where any level forbids it, else on request. */
const narrowest = (policy: ExitPolicy, family: ExitFamily) => (policy.forbidden.includes(family) || policy.key === 'forbidden' || policy.app === 'forbidden'
    || policy.host === 'unverified' ? 'forbidden' : 'on_request');

test('@lesson every combination of the levels: no family leaves past its narrowest level, each forbidden family names every level that forbids it, and nothing else does', () => {
    assert.equal(POLICIES.length, 4 * 3 * 3 * 3);
    for (const policy of POLICIES) {
        const exits = familyExits(policy);
        for (const family of EXIT_FAMILIES) {
            const exit = exits[family];
            assert.equal(exit.exit, narrowest(policy, family), `${family} under ${JSON.stringify(policy)}`);
            const by = [policy.forbidden.includes(family) ? 'project' : null, policy.key === 'forbidden' ? 'key' : null, policy.app === 'forbidden' ? 'app' : null,
                policy.host === 'unverified' ? 'host' : null].filter((level) => level !== null);
            assert.deepEqual(exit.exit === 'forbidden' ? exit.by : [], by, `${family}'s levels under ${JSON.stringify(policy)}`);
        }
    }
});

test('@lesson what a clear request is told and what its continuation binds: the families let out, on the sealed path sealed for its reader where it renders, masked all the same where it does not; none let out, masked and why', () => {
    for (const policy of POLICIES) {
        for (const renders of [true, false]) {
            const out = EXIT_FAMILIES.filter((family) => narrowest(policy, family) === 'on_request');
            const exits = exitsOf('clear', policy, 'app_encrypted.v1', renders);
            const told = exits.presentation;
            assert.ok(isPresentation(told), JSON.stringify(told));
            const why = out.length > 0 ? 'MODE_UNSUPPORTED' : policy.host === 'unverified' ? 'HOST_UNVERIFIED' : 'POLICY_REQUIRES_MASKED';
            assert.deepEqual(told, out.length > 0 && renders ? { requested: 'app_encrypted.v1', effective: 'app_encrypted.v1', families: familyExits(policy) }
                : { requested: 'app_encrypted.v1', effective: 'masked', degradedReason: why, families: familyExits(policy) }, JSON.stringify(policy));
            assert.deepEqual(exits.out, out, JSON.stringify(policy));
            assert.deepEqual(boundConsent(exits), out.length > 0 ? { consent: { mode: 'clear', families: out } } : { consent: { mode: 'masked' }, reason: why },
                JSON.stringify(policy));
        }
    }
});

// @lesson -- red with the edge's request told masked where a family is let out, or rendered where none is (exit.ts, exitsOf).
test('@lesson at the edge a clear request is rendered in TLS where its policy lets a family out, each family\'s exit said; none let out, masked and why, as on the sealed path', () => {
    for (const policy of POLICIES) {
        const out = EXIT_FAMILIES.filter((family) => narrowest(policy, family) === 'on_request');
        const exits = exitsOf('clear', policy, TLS_CLEAR, true);
        const why = policy.host === 'unverified' ? 'HOST_UNVERIFIED' : 'POLICY_REQUIRES_MASKED';
        assert.deepEqual(exits.presentation, out.length > 0 ? { requested: TLS_CLEAR, effective: TLS_CLEAR, families: familyExits(policy) }
            : { requested: TLS_CLEAR, effective: 'masked', degradedReason: why, families: familyExits(policy) }, JSON.stringify(policy));
        assert.deepEqual(exits.out, out, JSON.stringify(policy));
        assert.equal(isPresentation(exits.presentation), false, 'the sealed path\'s reader takes no reply of the edge\'s');
    }
});

// @lesson -- red with a later read of the levels widening an earlier one (packages/masker-wire, narrowedPolicy): a family forbidden at the
// admission and on request at the search let out.
test('@lesson the levels read twice only narrow: under every pair of policies a family is let out only where both let it out, and each level that forbids it in either is named', () => {
    for (const first of POLICIES) {
        for (const then of POLICIES) {
            const narrowed = familyExits(narrowedPolicy(first, then));
            const [a, b] = [familyExits(first), familyExits(then)];
            for (const family of EXIT_FAMILIES) {
                const both = a[family].exit === 'on_request' && b[family].exit === 'on_request';
                assert.equal(narrowed[family].exit, both ? 'on_request' : 'forbidden', `${family}: ${JSON.stringify([first, then])}`);
                const by = (exit: (typeof narrowed)[ExitFamily]) => (exit.exit === 'forbidden' ? exit.by : []);
                assert.deepEqual(by(narrowed[family]), EXIT_LEVELS.filter((level) => by(a[family]).includes(level) || by(b[family]).includes(level)));
            }
        }
    }
});

// @lesson -- red with the release left out of the levels read twice (packages/masker-wire, narrowedPolicy): a name released by the first
// read and switched off by the second still released, or one the first never released let out by the second.
test('@lesson a release read twice only narrows: under every pair of the names\' releases, a name is released only where both reads release it, in their order', () => {
    const subsets = RELEASE_FAMILIES.reduce<ExitFamily[][]>((all, family) => [...all, ...all.map((some) => [...some, family])], [[]]);
    assert.equal(subsets.length, 2 ** RELEASE_FAMILIES.length);
    for (const policy of [POLICIES[0]!, POLICIES.at(-1)!]) {
        for (const first of subsets) {
            for (const then of subsets) {
                const narrowed = narrowedPolicy({ ...policy, released: first }, { ...policy, released: then }).released;
                assert.deepEqual(narrowed, RELEASE_FAMILIES.filter((family) => first.includes(family) && then.includes(family)), JSON.stringify([first, then]));
            }
        }
    }
});

test('@lesson no level makes a consent: a request asked masked is told masked and binds masked, under every combination of the levels, on either path', () => {
    for (const policy of POLICIES) {
        for (const exits of [exitsOf('masked', policy, 'app_encrypted.v1', true), exitsOf('masked', policy, TLS_CLEAR, true)]) {
            assert.deepEqual(exits, { presentation: { requested: 'masked', effective: 'masked' }, out: [] }, JSON.stringify(policy));
            assert.deepEqual(boundConsent(exits), { consent: { mode: 'masked' } }, JSON.stringify(policy));
        }
    }
});

test('the reply\'s presentation is read strictly: a member more, a family missing, a level out of its order or none, a reason of no list, each refused', () => {
    const told = exitsOf('clear', { forbidden: ['PERSON'], key: 'forbidden', app: null, host: null }, 'app_encrypted.v1', true).presentation;
    assert.ok(isPresentation(told));
    const families = told.requested === 'app_encrypted.v1' ? told.families : {};
    const { PERSON: _person, ...missing } = families as Record<string, unknown>;
    for (const wrong of [
        { ...told, more: 1 }, { ...told, families: missing }, { ...told, families: { ...families, PERSON: { exit: 'forbidden', by: ['key', 'project'] } } },
        { ...told, families: { ...families, PERSON: { exit: 'forbidden', by: [] } } }, { ...told, families: { ...families, EMAIL: { exit: 'on_request', by: [] } } },
        { ...told, degradedReason: 'ENCRYPTION_NEGOTIATION_FAILED' }, { requested: 'masked', effective: 'masked', degradedReason: 'MODE_UNSUPPORTED' },
        { requested: 'masked', effective: 'app_encrypted.v1' },
    ]) assert.equal(isPresentation(wrong), false, JSON.stringify(wrong).slice(0, 120));
});

// @lesson -- red with a clear request's exits decided more than once (exit.ts): the presentation and the continuation's consent each
// walking the families, or the consent walking them again.
test('@lesson a request\'s exits are decided once: asked in clear, its families walked once, the presentation and the consent from that one walk; asked masked, none read', () => {
    let reads = 0;
    const counted = (forbidden: readonly ExitFamily[]): ExitPolicy => ({ get forbidden() { reads += 1; return forbidden; }, released: [], key: null, app: 'on_request', host: null });
    for (const forbidden of SWITCHES) {
        reads = 0;
        const exits = exitsOf('clear', counted(forbidden), TLS_CLEAR, true);
        assert.equal(reads, EXIT_FAMILIES.length, `the families walked once under ${JSON.stringify(forbidden)}`);
        const bound = boundConsent(exits);
        assert.equal(reads, EXIT_FAMILIES.length, 'the consent from the walk, the policy read no more');
        assert.deepEqual(bound.consent.mode === 'clear' ? bound.consent.families : [], exits.out);
        reads = 0;
        boundConsent(exitsOf('masked', counted(forbidden), TLS_CLEAR, true));
        assert.equal(reads, 0, 'asked masked, no family read');
    }
});
