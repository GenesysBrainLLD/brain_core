// The start's check: the masker does not start (masker_key_uncertified, with the use and the kid) when any of its keys in
// service lacks a valid certificate of its environment -- no certificate, one of another environment or use, expired,
// not yet valid, signed by the recovery root or by a root not pinned, below the floor the release compiles, below the
// min_ver its own newer certificate raised, or for another key --, nor with no key in service for a use, nor with a reply
// signer out of service; and it starts with its ingress and reply-signing keys certified, a retired key needing none (the
// control). The custody is built in one place, after the check.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { USES, type Use } from '../../../../packages/anchor/src/index.ts';
import { certify, mintTestAnchor, mintTestRoot } from '../../../../packages/anchor/src/testing/testAnchor.ts';
import { MaskerKeyUncertified, startCustody } from './start.ts';
import { DAY_S, NOW_S, defaultTerms, manualClock, storeOf, testMaterial, type MaterialOptions, type TermsFor } from './testing/material.ts';

type Outcome = 'started' | { readonly use: Use; readonly kid: string | null; readonly reason: string };

async function start(options: MaterialOptions & { readonly anchor?: ReturnType<typeof mintTestAnchor> } = {}, edit?: (text: string) => string): Promise<{ readonly outcome: Outcome; readonly kids: Readonly<Record<Use, readonly string[]>> }> {
    const material = testMaterial(options.anchor ?? mintTestAnchor(), options);
    const kids = Object.fromEntries(USES.map((use) => [use, material.document.keys[use].map((k) => k.kid)])) as Record<Use, string[]>;
    try {
        const custody = await startCustody({ store: storeOf(edit ? edit(material.text) : material.text), anchor: material.anchor.spec, clock: manualClock() });
        assert.equal(custody.env, options.env ?? 'dev');
        return { outcome: 'started', kids };
    } catch (error) {
        if (error instanceof MaskerKeyUncertified) {
            return { outcome: { use: error.use, kid: error.kid, reason: error.reason }, kids };
        }
        throw error;
    }
}

/** Terms that change the certificate of the first key of `use` alone. */
const forFirst = (use: Use, terms: ReturnType<TermsFor>): TermsFor => (key, i) => (key.use === use && i === 0 ? terms : key.state === 'in_service' ? {} : null);

// @lesson -- the start asks a certified key in service of every use gbkey/1 names: a use more would hold the masker to a key nothing reads.
test('@lesson the control: with its ingress and reply-signing keys certified for its environment the masker starts, gbkey/1 naming no other use, and a retired key needs no certificate', async () => {
    assert.deepEqual([...USES], ['ingress-p256', 'reply-sign-p256']);
    assert.equal((await start()).outcome, 'started');
    assert.equal((await start({ retired: { 'ingress-p256': 1, 'reply-sign-p256': 1 } })).outcome, 'started');
    assert.equal((await start({ env: 'prod' })).outcome, 'started', 'a prod masker with prod certificates');
});

test('the masker does not start with any of its keys uncertified, case by case, and names the use, the kid and the reason', async () => {
    const recovery = mintTestAnchor();
    for (const use of USES) {
        const otherUse = use === 'ingress-p256' ? 'reply-sign-p256' : 'ingress-p256';
        const cases: [string, MaterialOptions & { anchor?: ReturnType<typeof mintTestAnchor> }, string][] = [
            ['no certificate', { terms: forFirst(use, null) }, 'no_certificate'],
            ['another environment', { terms: forFirst(use, { env: 'staging' }) }, 'anchor_env_mismatch'],
            ['expired', { terms: forFirst(use, { nbf: NOW_S - 100 * DAY_S, exp: NOW_S }) }, 'anchor_expired'],
            ['not yet valid', { terms: forFirst(use, { nbf: NOW_S + 1, exp: NOW_S + DAY_S }) }, 'anchor_not_yet_valid'],
            ['signed by the recovery root Rr', { anchor: recovery, terms: forFirst(use, { root: recovery.recovery }) }, 'anchor_use_mismatch'],
            ['signed by a root the anchor does not pin', { terms: forFirst(use, { root: mintTestRoot() }) }, 'anchor_root_unknown'],
            ['below the floor the release compiles', { anchor: mintTestAnchor({ floors: { [`dev/${use}`]: 3 } }), terms: forFirst(use, { ver: 2, minVer: 2 }) }, 'anchor_rollback'],
            ['another use', { terms: forFirst(use, { use: otherUse }) }, 'anchor_use_mismatch'],
        ];
        for (const [name, options, reason] of cases) {
            const { outcome, kids } = await start(options);
            assert.deepEqual(outcome, { use, kid: kids[use][0], reason }, `${use}: ${name}`);
        }
    }
});

test('a certificate of another key vouches for nothing: the key\'s own is required', async () => {
    const anchor = mintTestAnchor();
    const stranger = certify(anchor.principal, generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey, defaultTerms('dev', 'ingress-p256'));
    const { outcome, kids } = await start({ anchor, terms: forFirst('ingress-p256', null), extraCertificates: [stranger] });
    assert.deepEqual(outcome, { use: 'ingress-p256', kid: kids['ingress-p256'][0], reason: 'no_certificate' });
});

test('a key below the min_ver its own newer certificate raised is uncertified, as a client that saw both would refuse it; with min_ver left low both start', async () => {
    const raise = (minVer: number): TermsFor => (key, i) => (key.use === 'reply-sign-p256' ? { ver: i + 1, minVer: i === 1 ? minVer : 1 } : {});
    const raised = await start({ inService: { 'reply-sign-p256': 2 }, terms: raise(2) });
    assert.deepEqual(raised.outcome, { use: 'reply-sign-p256', kid: raised.kids['reply-sign-p256'][0], reason: 'anchor_rollback' });
    assert.equal((await start({ inService: { 'reply-sign-p256': 2 }, terms: raise(1) })).outcome, 'started');
    // The order of the certificates in the store changes nothing: the newer one listed first refuses the older all the same.
    const reversed = await start({ inService: { 'reply-sign-p256': 2 }, terms: raise(2) }, (text) => {
        const doc = JSON.parse(text);
        doc.certificates.reverse();
        return JSON.stringify(doc);
    });
    assert.deepEqual(reversed.outcome, { use: 'reply-sign-p256', kid: reversed.kids['reply-sign-p256'][0], reason: 'anchor_rollback' });
});

test('no key in service for a use, or a reply signer out of service, does not start', async () => {
    for (const use of USES) {
        const { outcome } = await start({ inService: { [use]: 0 }, retired: { [use]: 1 } });
        assert.deepEqual(outcome, { use, kid: null, reason: 'no_key_in_service' }, use);
    }
    const { outcome, kids } = await start({ retired: { 'reply-sign-p256': 1 } }, (text) => {
        const doc = JSON.parse(text);
        doc.replySigner = doc.keys['reply-sign-p256'][1].kid;
        return JSON.stringify(doc);
    });
    assert.deepEqual(outcome, { use: 'reply-sign-p256', kid: kids['reply-sign-p256'][1], reason: 'signer_not_in_service' });
});

test('the custody keeps the check for a long run: on its clock, a certificate that expires while it runs is the start\'s own refusal, its use and its kid; the masker\'s K_wrap known by its kid', async () => {
    const material = testMaterial(mintTestAnchor());
    const clock = manualClock();
    const custody = await startCustody({ store: storeOf(material.text), anchor: material.anchor.spec, clock });
    custody.checkCertificates();
    clock.advance(89 * DAY_S * 1000);
    custody.checkCertificates();
    clock.advance(2 * DAY_S * 1000);
    assert.throws(() => custody.checkCertificates(), (error: unknown) => error instanceof MaskerKeyUncertified && error.use === 'ingress-p256' && error.kid === material.document.keys['ingress-p256'][0]!.kid && error.reason === 'anchor_expired');
    assert.ok(custody.holdsWrapKey(custody.wrapKid()));
    assert.ok(!custody.holdsWrapKey('A'.repeat(43)));
});

test('the custody is built in one place: start.ts alone calls buildCustody, after the check', () => {
    const root = join(import.meta.dirname, '..', '..', '..', '..');
    const masker = join(root, 'services', 'masker', 'src');
    const files: string[] = [];
    const walk = (dir: string) => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            if (entry.isDirectory()) walk(join(dir, entry.name));
            else if (entry.name.endsWith('.ts')) files.push(join(dir, entry.name));
        }
    };
    walk(masker);
    const naming = files.filter((f) => /\bbuildCustody\b/.test(readFileSync(f, 'utf8'))).map((f) => relative(root, f)).sort();
    assert.deepEqual(naming, ['services/masker/src/custody/custody.ts', 'services/masker/src/custody/start.test.ts', 'services/masker/src/custody/start.ts']);
    const start = readFileSync(join(masker, 'custody', 'start.ts'), 'utf8');
    const check = start.indexOf('    check();\n');
    assert.ok(check >= 0 && check < start.lastIndexOf('return buildCustody('), 'the check, before the custody');
});
