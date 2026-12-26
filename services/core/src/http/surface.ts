// The surface as this process serves it, made once, at its first listener: the declaration (packages/surface) in its JSON
// form, projected on the units built -- the routes each listener compiles (services/core/src/http/server.ts) -- and the
// core's public document emitted from it, its bytes and their ETag, which GET /v1/openapi.json answers
// (services/core/src/http/surfaceRoute.ts). Never per request. The emission committed in packages/surface/emitted/ is
// the same bytes: ./tools/check-surface holds the committed file to the emitter (G0), and
// services/core/src/http/listeners.test.ts holds the served bytes to the committed file.

import { createHash } from 'node:crypto';
import { canonical, describe, emit, projectDocument, SURFACE, type DeclarationDocument } from '../../../../packages/surface/src/index.ts';

let declaration: DeclarationDocument | null = null;
let description: { readonly bytes: Uint8Array; readonly etag: string } | null = null;

/** The declaration's JSON form projected on the units built: the operations each listener serves. */
export function servedDeclaration(): DeclarationDocument {
    declaration ??= projectDocument(describe(SURFACE));
    return declaration;
}

/** The core's public document as it is served: its bytes, and an ETag that is their SHA-256. */
export function servedDescription(): { readonly bytes: Uint8Array; readonly etag: string } {
    if (description === null) {
        const bytes = Buffer.from(canonical(emit(describe(SURFACE))['openapi-served.json']), 'utf8');
        description = Object.freeze({ bytes, etag: `"${createHash('sha256').update(bytes).digest('base64url')}"` });
    }
    return description;
}
