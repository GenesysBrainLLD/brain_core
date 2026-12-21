// The reply-signing keys a client holds, by kid: a reply's head is a JWS of the masker's reply-signing key,
// which the client takes only from a certificate it verified with the anchor (verify.ts), use reply-sign-p256; its kid is the head's.
// A kid not held usable is what a rotation looks like: the client rereads the certificates through its caller's fetch, sync or async,
// and takes the key or refuses with reply_signing_key_unknown. Lookups that miss while a reread runs wait for it, its failure theirs
// alone; after one, a miss rereads again only past REREAD_INTERVAL_S of the caller's clock, or at once on a clock set back before it, so
// a run of forged heads costs one fetch; the clients of one process share their rereads (SharedRereads), each taking what was read
// against its own anchor and state. A certificate read before its start is held, PENDING_LIMIT at most, and weighed at its start. A key
// held is usable while its window holds the instant, its root is not revoked and its version is not below its slot's floor. The fetch's
// own failure, and a document that is not one (a TypeError), are passed on as they are, never a refusal, and start no interval. Time
// is the caller's, in seconds. No module logs: a refused certificate in a reread is skipped.

import { AnchorRefused, isKid, parseCertificate, refuse, type Env, type Slot, type Use } from './gbkey.ts';
import { acceptRevocation, checkNow, unraisedState, verifyCertificate, type AnchorState, type CompiledAnchor, type VerifiedKey } from './verify.ts';

/** What the core serves at GET /v1/masker/certificates: the certificates of the masker's keys and the main root's revocations, as their compact texts. */
export type CertificateDocument = { readonly certificates: readonly unknown[]; readonly rootRevocations?: readonly unknown[] };

/** How a client rereads the certificates: its caller's, sync or async. */
export type FetchCertificates = () => CertificateDocument | Promise<CertificateDocument>;

/**
 * How a client takes a document a reread brought it, its own or another client's, or the certificates held whose start came: its
 * directory's add, or its owner's, which reads and writes its stores around that add.
 */
export type TakeDocument = (document: CertificateDocument, now: number) => void;

/** The least time between two rereads a lookup's miss makes, in seconds of the caller's clock: a failed one, and an add, start none. */
export const REREAD_INTERVAL_S = 60;

/** The most certificates read before their start a directory holds: those that start first. */
export const PENDING_LIMIT = 4;

const REPLY_USE: Use = 'reply-sign-p256';

/** A document as the core serves it: a list of certificates, and a list of revocations or none. A TypeError for anything else. */
function checkDocument(document: CertificateDocument): void {
    const d = document as unknown as Record<string, unknown> | null;
    if (d === null || typeof d !== 'object' || !Array.isArray(d.certificates) || (d.rootRevocations !== undefined && !Array.isArray(d.rootRevocations))) {
        throw new TypeError('a certificate document holds a list of certificates, and a list of revocations or none');
    }
}

/**
 * The rereads the directories of one process's clients of one core share, so that a run of forged heads across them costs one fetch:
 * the reread running now, whose outcome, a failure among it, is the lookups' that wait for it and goes with them; when the last that
 * answered started, and the document it read, which each directory takes for itself.
 */
export class SharedRereads {
    reading: Promise<CertificateDocument> | null = null;
    readAt: number | null = null;
    document: CertificateDocument | null = null;
}

/** The verified reply-signing keys of one client, by kid, and its rereads of the certificates on a kid it does not hold. */
export class ReplyKeyDirectory {
    readonly #anchor: CompiledAnchor;
    readonly #state: AnchorState;
    readonly #env: Env;
    readonly #fetch: FetchCertificates;
    readonly #keys = new Map<string, VerifiedKey>();
    /** The certificates read before their start, by kid, with their start; and the first start among them. */
    readonly #pending = new Map<string, { readonly certificate: unknown; readonly nbf: number }>();
    #nextStart = Number.POSITIVE_INFINITY;
    /** Its rereads, its own or shared with other clients'; how it takes what they read; and the document of theirs it took last. */
    readonly #rereads: SharedRereads;
    readonly #take: TakeDocument;
    #added: CertificateDocument | null = null;

    /**
     * A directory for a client of `env`, verifying against its anchor and keeping its rollback state in `state`; its rereads, `rereads`;
     * what a reread brings taken by `take`, its own add unless given.
     */
    constructor(anchor: CompiledAnchor, state: AnchorState, env: Env, fetch: FetchCertificates, rereads: SharedRereads = new SharedRereads(), take?: TakeDocument) {
        this.#anchor = anchor;
        this.#state = state;
        this.#env = env;
        this.#fetch = fetch;
        this.#rereads = rereads;
        this.#take = take ?? ((document, now) => { this.add(document, now); });
    }

    /**
     * A document's revocations accepted and its certificates verified, at `now`, as reply-signing keys of this client's environment: the
     * kids it added, sorted. What the verifier refuses is skipped -- a certificate of another use among them, as the document holds the
     * ingress keys' too --, and leaves the state as it was; one refused only as not yet valid is held to be weighed at its start.
     */
    add(document: CertificateDocument, now: number): readonly string[] {
        checkNow(now);
        checkDocument(document);
        for (const revocation of document.rootRevocations ?? []) {
            try {
                acceptRevocation(this.#anchor, this.#state, revocation);
            } catch (error) {
                if (!(error instanceof AnchorRefused)) throw error;
            }
        }
        const added = new Set<string>();
        for (const certificate of document.certificates) {
            try {
                const key = verifyCertificate(this.#anchor, this.#state, certificate, { env: this.#env, use: REPLY_USE, now });
                this.#keys.set(key.kid, key);
                this.#pending.delete(key.kid);
                added.add(key.kid);
            } catch (error) {
                if (!(error instanceof AnchorRefused)) throw error;
                if (error.code === 'anchor_not_yet_valid') this.#hold(certificate);
            }
        }
        return [...added].sort();
    }

    /**
     * The reply-signing key of `kid`, usable at `now`, the certificates held whose start came taken first: one held, with no fetch; else
     * after the reread running now, or a new one where the last started REREAD_INTERVAL_S ago or more, or after `now`, the key among what
     * the last read; else reply_signing_key_unknown. A fetch's failure is the caller's, passed on to every lookup that waited.
     */
    async resolve(kid: string, now: number): Promise<VerifiedKey> {
        checkNow(now);
        if (!isKid(kid)) refuse('reply_signing_key_unknown', 'the head names no kid');
        this.#takeShared(now);
        if (now >= this.#nextStart) this.#weigh(now);
        const held = this.#usable(kid, now);
        if (held !== undefined) return held;
        const shared = this.#rereads;
        if (shared.reading === null && (shared.readAt === null || now - shared.readAt >= REREAD_INTERVAL_S || now < shared.readAt)) shared.reading = this.#reread(now);
        if (shared.reading !== null) await shared.reading;
        this.#takeShared(now);
        const read = this.#usable(kid, now);
        if (read === undefined) refuse('reply_signing_key_unknown', `${kid} is none of the ${this.#keys.size} reply-signing keys verified, the certificates read at ${String(shared.readAt)}`);
        return read;
    }

    /**
     * What the rereads this client shares last read, its own or another client's, taken once before a lookup and after a reread, against
     * this client's own anchor and state: so that a hit takes a rotation another verified, and a miss a certificate another held. One whose
     * take threw -- a store's load that failed -- is taken again by the next lookup, so that no floor it raises is left.
     */
    #takeShared(now: number): void {
        const document = this.#rereads.document;
        if (document === null || document === this.#added) return;
        // Marked before its take, so that a lookup the take makes itself takes nothing again.
        this.#added = document;
        try {
            this.#take(document, now);
        } catch (error) {
            this.#added = null;
            throw error;
        }
    }

    /**
     * One reread at `now`, its fetch begun once the slot holds it, so that a fetch that throws at once frees the slot after it took it:
     * the document, held to its form, shared, and its start the last reread's where it answered; the slot freed either way.
     */
    #reread(now: number): Promise<CertificateDocument> {
        const shared = this.#rereads;
        return Promise.resolve().then(() => this.#fetch()).then((document) => {
            checkDocument(document);
            shared.document = document;
            shared.readAt = now;
            return document;
        }).finally(() => { shared.reading = null; });
    }

    /** A certificate read before its start, held where every other check admits it at that start, the state left as it is. */
    #hold(certificate: unknown): void {
        const { body } = parseCertificate(certificate);
        try {
            verifyCertificate(this.#anchor, unraisedState(this.#state), certificate, { env: this.#env, use: REPLY_USE, now: body.nbf });
        } catch (error) {
            if (error instanceof AnchorRefused) return;
            throw error;
        }
        this.#pending.set(body.kid, { certificate, nbf: body.nbf });
        this.#nextStart = Math.min(this.#nextStart, body.nbf);
        if (this.#pending.size <= PENDING_LIMIT) return;
        let last: string | null = null;
        let lastNbf = -1;
        for (const [kid, { nbf }] of this.#pending) {
            if (nbf > lastNbf || (nbf === lastNbf && last !== null && kid > last)) {
                last = kid;
                lastNbf = nbf;
            }
        }
        if (last !== null) this.#pending.delete(last);
    }

    /**
     * The certificates held whose start came by `now`, taken against the state and the revocations of this moment, or let go; held again
     * where their take threw, so that the next lookup weighs them again and no floor one raises is left.
     */
    #weigh(now: number): void {
        const due = new Map<string, { readonly certificate: unknown; readonly nbf: number }>();
        this.#nextStart = Number.POSITIVE_INFINITY;
        for (const [kid, held] of this.#pending) {
            if (held.nbf > now) {
                this.#nextStart = Math.min(this.#nextStart, held.nbf);
                continue;
            }
            this.#pending.delete(kid);
            due.set(kid, held);
        }
        if (due.size === 0) return;
        try {
            this.#take({ certificates: [...due.values()].map((held) => held.certificate) }, now);
        } catch (error) {
            for (const [kid, held] of due) {
                this.#pending.set(kid, held);
                this.#nextStart = Math.min(this.#nextStart, held.nbf);
            }
            throw error;
        }
    }

    /** The key of a kid if it is held and usable now: its window, its root not revoked, its version not below its slot's floor. */
    #usable(kid: string, now: number): VerifiedKey | undefined {
        const key = this.#keys.get(kid);
        if (key === undefined || now < key.nbf || now >= key.exp) return undefined;
        if (this.#anchor.revoked.has(key.issuer) || this.#state.isRevoked(key.issuer)) return undefined;
        const slot: Slot = `${key.env}/${key.use}`;
        if (key.ver < Math.max(this.#anchor.floors.get(slot) ?? 0, this.#state.minVerSeen(slot))) return undefined;
        return key;
    }
}
