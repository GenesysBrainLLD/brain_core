// GET /v1/masker/certificates, getMaskerCertificates: the gbkey/1 certificates of the masker's keys and the main root's revocations,
// served as a transport the client verifies with the installation's anchor, which it is given in a file or in its options (packages/anchor;
// packages/surface/src/operations/administration.ts). A handler factory, which the composition serves on the public listener. WHERE THE CORE GETS THEM: the deploy's
// configuration, a document the composition is handed -- the masker's certificates are public, and change at a ceremony and a deploy, the
// new certificate in service before the key it certifies becomes current --, held to its shape when the route is made: each certificate a
// gbkey/1 text and each revocation a gbkey-revocation/1 text, as the anchor's own parsers read them, or the composition fails, never a
// request. Its bytes and their ETag are made then, once, as the description's are (surfaceRoute.ts): no statement, no call to the masker.
// Asking the masker at each request would put its availability, and a call in series, under a read that needs neither; a document it served
// once, cached by the core, would be a cache to invalidate at the ceremony that the deploy's own update already is. The core vouches for
// nothing it serves: a certificate a core in error, or a hostile one, served is refused by the client's anchor, which no core can change.

import { createHash } from 'node:crypto';
import { parseCertificate, parseRevocation, type CertificateDocument } from '../../../../packages/anchor/src/index.ts';
import { canonical, type Json } from '../../../../packages/surface/src/index.ts';
import type { Handler, RouteAnswer } from './server.ts';

/** The certificates the composition is handed, as the deploy configures them: the anchor's document. */
export type MaskerCertificatesOptions = { readonly document: CertificateDocument };

/** A document the route will not serve: what is wrong with it, by its place. Thrown when the route is made. */
export class CertificatesRefused extends Error {
    constructor(detail: string) {
        super(`the masker's certificates are not served: ${detail}`);
        this.name = 'CertificatesRefused';
    }
}

/** The document as it is served: its two lists of compact texts and nothing else, each text the anchor's parser reads. */
function heldToItsShape(document: CertificateDocument): { certificates: string[]; rootRevocations?: string[] } {
    const raw = document as unknown as Readonly<Record<string, unknown>> | null;
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new CertificatesRefused('a document is an object');
    const extra = Object.keys(raw).filter((member) => member !== 'certificates' && member !== 'rootRevocations');
    if (extra.length > 0) throw new CertificatesRefused(`a member besides its two: ${extra.length}`);
    if (!Array.isArray(raw.certificates) || raw.certificates.length === 0) throw new CertificatesRefused('certificates is a list of one at least');
    if (raw.rootRevocations !== undefined && !Array.isArray(raw.rootRevocations)) throw new CertificatesRefused('rootRevocations is a list, or none');
    const read = (texts: readonly unknown[], parse: (text: unknown) => unknown, name: string): string[] => texts.map((text, index) => {
        try {
            parse(text);
        } catch {
            throw new CertificatesRefused(`${name}[${index}] is no ${name === 'certificates' ? 'gbkey/1 certificate' : 'gbkey-revocation/1 revocation'}`);
        }
        return text as string;
    });
    const certificates = read(raw.certificates, parseCertificate, 'certificates');
    const revocations = raw.rootRevocations === undefined ? undefined : read(raw.rootRevocations as readonly unknown[], parseRevocation, 'rootRevocations');
    return revocations === undefined ? { certificates } : { certificates, rootRevocations: revocations };
}

/**
 * The kids of the ingress keys the document certifies, read once when the composition is made: what the sealed routes hold an envelope's
 * `kid` to before any statement (packages/seal, readEnvelope). Throws CertificatesRefused for a document of another shape.
 */
export function servedIngressKids(document: CertificateDocument): ReadonlySet<string> {
    const { certificates } = heldToItsShape(document);
    return new Set(certificates.map((text) => parseCertificate(text).body).filter((body) => body.use === 'ingress-p256').map((body) => body.kid));
}

/** The certificates' route, getMaskerCertificates. Throws CertificatesRefused for a document of another shape. */
export function createMaskerCertificatesRoute(options: MaskerCertificatesOptions): Handler {
    const bytes = Buffer.from(canonical(heldToItsShape(options.document) as Json), 'utf8');
    const etag = `"${createHash('sha256').update(bytes).digest('base64url')}"`;
    const answer: RouteAnswer = Object.freeze({ status: 200, headers: Object.freeze({ etag }), bytes, outcome: Object.freeze({ described: true }) });
    return Object.freeze({
        bodyLimitBytes: 0,
        async handle(): Promise<RouteAnswer> {
            return answer;
        },
    });
}
