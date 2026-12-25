// The surface as this process serves it, made once, at its first listener: the declaration (packages/surface) in its JSON
// form, projected on the units built -- the routes each listener compiles (services/core/src/http/server.ts) -- and the
// core's public document emitted from it, its bytes and their ETag, which GET /v1/openapi.json answers
// (services/core/src/http/surfaceRoute.ts). Never per request. The emission committed in packages/surface/emitted/ is
// the same bytes, where no account service is told of: ./tools/check-surface holds the committed file to the emitter (G0), and
// services/core/src/http/listeners.test.ts holds the served bytes to the committed file.

import { createHash } from 'node:crypto';
import { canonical, describe, emit, projectDocument, SURFACE, type DeclarationDocument, type Json } from '../../../../packages/surface/src/index.ts';

let declaration: DeclarationDocument | null = null;
let description: { readonly bytes: Uint8Array; readonly etag: string } | null = null;

/** The declaration's JSON form projected on the units built: the operations each listener serves. */
export function servedDeclaration(): DeclarationDocument {
    declaration ??= projectDocument(describe(SURFACE));
    return declaration;
}

/** A document's bytes, and an ETag that is their SHA-256. */
function described(document: Json): { readonly bytes: Uint8Array; readonly etag: string } {
    const bytes = Buffer.from(canonical(document), 'utf8');
    return Object.freeze({ bytes, etag: `"${createHash('sha256').update(bytes).digest('base64url')}"` });
}

/**
 * The core's public document as it is served, and its ETag. The committed emission, where the installation tells its clients of no
 * account service; with one, the same document and one member more on its root, `x-gb-accounts`, `{ url }`: the address that service's
 * own API answers people at, an installation's fact, which no declaration can hold.
 */
export function servedDescription(accountsPublicUrl: string | null): { readonly bytes: Uint8Array; readonly etag: string } {
    const emitted = () => emit(describe(SURFACE))['openapi-served.json'];
    if (accountsPublicUrl !== null) return described({ ...emitted(), 'x-gb-accounts': { url: accountsPublicUrl } });
    description ??= described(emitted());
    return description;
}
