// The masker's start: load the secrets, compile the anchor the release carries, and hand back the custody only
// if every key it holds in service is one the anchor vouches for; else masker_key_uncertified, with the use, the kid and the reason,
// thrown for the server's process to report (services/masker/src/server/compose.ts). For each use of gbkey/1, the ingress key and the
// reply-signing key: a key in service at least, and for each key in service a certificate the verifier (packages/anchor/src/verify.ts)
// accepts for the masker's environment and that use, now, whose kid is the key's; a retired key needs none, it is used for nothing.
// The rollback is checked as a client that saw every certificate would check it: the highest min_ver among those accepted for a use is
// the floor, and a key in service below it is uncertified (anchor_rollback), so a rotation that raised min_ver to leave a key behind and
// forgot to retire it does not start, whatever the certificates' order. The reply signer must be a reply-signing key in service. The
// time is the clock given, in seconds; the custody keeps the check for the server's schedule (Custody.checkCertificates).

import {
    AnchorRefused, USES, compileAnchor, memoryAnchorState, parseCertificate, verifyCertificate,
    type AnchorSpec, type CompiledAnchor, type Use, type VerifiedKey,
} from '../../../../packages/anchor/src/index.ts';
import type { Random } from '../codec/gbc1.ts';
import type { Clock } from './cache.ts';
import { buildCustody, type Custody } from './custody.ts';
import type { MaskerSecrets, SecretStore } from './secretStore.ts';

/** The masker refused to start: a key of `use` it would hold in service has no valid certificate (kid null: no key at all). */
export class MaskerKeyUncertified extends Error {
    readonly use: Use;
    readonly kid: string | null;
    /** The verifier's code for the certificate that named the key, `no_certificate`, `no_key_in_service` or `signer_not_in_service`. */
    readonly reason: string;
    constructor(use: Use, kid: string | null, reason: string) {
        super(`masker_key_uncertified: ${use} ${kid ?? '(no key in service)'}: ${reason}`);
        this.name = 'MaskerKeyUncertified';
        this.use = use;
        this.kid = kid;
        this.reason = reason;
    }
}

export type StartOptions = {
    readonly store: SecretStore;
    /** The roots the release compiles; a suite gives packages/anchor's test anchor. */
    readonly anchor: AnchorSpec;
    /** Milliseconds since the Unix epoch: the certificates are checked at its second, the cache ages by it. */
    readonly clock: Clock;
    /** Where keys and nonces come from: the platform's CSPRNG unless a suite fixes them. */
    readonly random?: Random;
};

/** A certificate verified as a client without state verifies it, or the verifier's code. */
function verifyAlone(anchor: CompiledAnchor, certificate: string, env: MaskerSecrets['env'], use: Use, now: number): VerifiedKey | string {
    try {
        return verifyCertificate(anchor, memoryAnchorState(), certificate, { env, use, now });
    } catch (error) {
        if (error instanceof AnchorRefused) return error.code;
        throw error;
    }
}

/** The kid a certificate names, or null when it is not one. */
function namedKid(certificate: string): string | null {
    try {
        return parseCertificate(certificate).body.kid;
    } catch (error) {
        if (error instanceof AnchorRefused) return null;
        throw error;
    }
}

/**
 * The certificate that vouches for each key in service, by kid; or MaskerKeyUncertified for the first use, in gbkey/1's
 * order, with a key in service that none vouches for, or with no key in service at all.
 */
export function checkCertified(secrets: MaskerSecrets, anchor: CompiledAnchor, now: number): ReadonlyMap<string, VerifiedKey> {
    const certified = new Map<string, VerifiedKey>();
    for (const use of USES) {
        const inService = secrets.keys[use].filter((k) => k.state === 'in_service');
        if (inService.length === 0) throw new MaskerKeyUncertified(use, null, 'no_key_in_service');
        // Every certificate accepted for this use, whatever its key: together they are what a client sees.
        const accepted = secrets.certificates.map((c) => verifyAlone(anchor, c, secrets.env, use, now)).filter((v): v is VerifiedKey => typeof v !== 'string');
        const floor = Math.max(0, ...accepted.map((v) => v.minVer));
        for (const key of inService) {
            const own = accepted.filter((v) => v.kid === key.kid).sort((a, b) => b.ver - a.ver)[0];
            if (own === undefined) {
                const refused = secrets.certificates.filter((c) => namedKid(c) === key.kid).map((c) => verifyAlone(anchor, c, secrets.env, use, now));
                throw new MaskerKeyUncertified(use, key.kid, refused.find((r): r is string => typeof r === 'string') ?? 'no_certificate');
            }
            if (own.ver < floor) throw new MaskerKeyUncertified(use, key.kid, 'anchor_rollback');
            certified.set(key.kid, own);
        }
    }
    const signer = secrets.keys['reply-sign-p256'].find((k) => k.kid === secrets.replySigner);
    if (signer === undefined || signer.state !== 'in_service') throw new MaskerKeyUncertified('reply-sign-p256', secrets.replySigner, 'signer_not_in_service');
    return certified;
}

/** The custody, once every key in service is certified for the masker's environment; or the refusal, and no custody. */
export async function startCustody(options: StartOptions): Promise<Custody> {
    const secrets = await options.store.load();
    const anchor = compileAnchor(options.anchor);
    const check = () => { checkCertified(secrets, anchor, Math.floor(options.clock() / 1000)); };
    check();
    return buildCustody(secrets, { clock: options.clock, random: options.random, checkCertificates: check });
}
