// The shape of the clients' table: what the generator writes (tools/clients/generate.ts, which says from what) and the SDK, the CLI
// and the local MCP read, so that no operation of theirs is written by hand. One entry an operation the core serves
// (packages/surface/emitted/openapi-served.json); its inputs flattened from its path, its query, its effect headers, its JSON body
// or its sealed payload, each with the schema the declaration gives it; its responses with their secrets; its command and its tool.

/** A JSON value as the table holds one. */
export type TableJson = null | boolean | number | string | readonly TableJson[] | { readonly [key: string]: TableJson };

/** Where an input travels. */
export type InputPlace =
    /** A segment of the path, its pattern the declaration's. */
    | 'path'
    /** A query parameter. */
    | 'query'
    /** A header: an effect header, Idempotency-Key, GB-End-User or If-Match, which the request proof covers; or GB-Document-Page. */
    | 'header'
    /** A member of the JSON body. */
    | 'body'
    /** A member of the sealed payload: sealed for the masker, never on the wire in clear. */
    | 'payload'
    /** The client's key a body binds, which the SDK proves and sends as its public JWK: never the private half. */
    | 'key'
    /**
     * The reply key (gbcrep/1) the client mints for the call: in a body under the request's proof, or as a sealed search's `rpk` under
     * the envelope's; it opens the answer, its private half never out of the call. Never the caller's to give.
     */
    | 'reply'
    /** A member of the envelope's protected header: a sealed search's consent, masked unless the caller asks it clear. */
    | 'envelope';

/** One input of an operation, under the name the declaration gives it and its Python spelling. */
export type ClientInput = {
    readonly name: string;
    readonly python: string;
    readonly in: InputPlace;
    /** The header's name, for an input in a header. */
    readonly header?: string;
    readonly required: boolean;
    /** Made by the client when the caller gives none: an operation's Idempotency-Key, a memory id of a client's form. */
    readonly minted: boolean;
    /** Its schema, JSON Schema 2020-12, its references to the components of SCHEMAS. */
    readonly schema: TableJson;
};

/**
 * A body member the client computes from a key the caller hands it, never the caller: the exchange's proof, a key's proof at its
 * issue or adoption, the two proofs of a rotation of the session's key.
 */
export type ClientBinding =
    | { readonly form: 'exchange'; readonly key: string; readonly proof: string }
    | { readonly form: 'key'; readonly key: string; readonly proof: string }
    | { readonly form: 'rotation'; readonly key: string; readonly oldProof: string; readonly newProof: string };

/**
 * How an answer is encrypted for the reply key the client minted (x-gb-reply): its profile, the schema
 * its plaintext holds once opened, and where the reply key travels -- a body's member, or the envelope's `rpk`.
 */
export type ClientReply = {
    readonly profile: 'gbcrep/1';
    readonly plaintext: TableJson;
    readonly replyKey: { readonly in: 'body'; readonly property: string } | { readonly in: 'envelope'; readonly member: 'rpk' };
    /** The masker's rendering a reply asked in clear may carry beside it (gbreply/1): the SDK opens it and puts its values beside the tags. */
    readonly rendered?: 'gbreply/1';
    /** The header a call asked in clear names that rendering in, where the operation answered masked before it rendered: the SDK sends it. */
    readonly asked?: 'GB-Rendering';
};

/** A success response of an operation. */
export type ClientResponse = {
    readonly status: string;
    /** Its body's schema, or null for a response with no body: an encrypted answer's is the reply's envelope, `{ reply }`. */
    readonly schema: TableJson | null;
    /**
     * Its top-level members marked x-gb-secret, an encrypted answer's its plaintext's: the SDK hands each back in a Secret, the CLI
     * stores it and prints its projection.
     */
    readonly secrets: readonly string[];
    /** How the answer is encrypted, for an answer encrypted for a reply key alone: the SDK opens it, and validates its plaintext. */
    readonly reply?: ClientReply;
};

/** A selection of an answer's members, ?fields= or a sealed search's payload, as the operation declares it, and the component they are of. */
export type ClientFields = { readonly names: readonly string[]; readonly always: readonly string[]; readonly of: string };

export type ClientOperation = {
    readonly operationId: string;
    readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    readonly path: string;
    readonly summary: string;
    /** Its next step as the declaration writes it once (x-gb-next-step): what the CLI's help and describe say, and the Python SDK's method's. */
    readonly nextStep: string;
    readonly inputs: readonly ClientInput[];
    /** How the body travels: JSON, sealed in an envelope (application/jose), or none. */
    readonly body: 'json' | 'sealed' | null;
    /** The envelope's `op` for a sealed body (gbenv/1), read off its payload's declared name: `IngestPayload` is `ingest`. */
    readonly envelopeOp: string | null;
    /**
     * The client key the body binds and the proof that binds it, or null. Named so that no read of it is `.binding`, which the loader
     * law reads as process.binding, a native load, wherever it stands (tools/boundaries/hiddenLoads.ts).
     */
    readonly keyBinding: ClientBinding | null;
    /** The credentials the operation takes, by their scheme; none for an operation that takes no credential. */
    readonly credentials: ReadonlyArray<'session' | 'apiKey'>;
    /** The session's use it wants (x-gb-session-use), or null for an operation with no session. */
    readonly sessionUse: 'data' | 'admin' | 'any' | null;
    readonly proof: 'request' | 'envelope' | 'body-c9' | 'none';
    readonly idempotency: 'required' | 'none';
    /** Safe to send again: a GET, or a POST the declaration marks safe. */
    readonly safe: boolean;
    /** A write the declaration marks repeatable (x-gb-repeatable): asked again it writes no second effect, so it is sent again as a safe one is. */
    readonly repeatable: boolean;
    readonly fields: ClientFields | null;
    readonly responses: readonly ClientResponse[];
    /** The codes the operation answers, its own and the boundary's, sorted. */
    readonly errors: readonly string[];
    readonly cli: string | null;
    readonly mcp: string | null;
    /** The most bytes its JSON body holds (x-gb-body-most), which the client refuses past before it sends; null where the route's own bound alone holds. */
    readonly bodyMost: number | null;
};

/** A code of the problem table: its status, its action, whether a retry may answer, and its next step, which every door says of a refusal of it. */
export type ProblemEntry = { readonly status: number; readonly action: string; readonly retryable: boolean; readonly nextStep: string };

/** A code a client alone makes, never on the wire: its next step. */
export type ClientProblemEntry = { readonly nextStep: string };

/** An output of a CLI command, as the CLI's view declares it (packages/surface/emitted/cli.json). */
export type CliOutput = {
    readonly status: string;
    readonly kind: 'response' | 'projection' | 'empty' | 'decrypted';
    readonly omit?: readonly string[];
    readonly store?: { readonly kinds: readonly string[]; readonly default: string; readonly fileFlag?: string };
    /** What a projection prints, a schema of its own: the response's members but the secrets, and `stored`. */
    readonly stdout?: TableJson;
    /** For an answer encrypted for a reply key: its profile and where the key travels, the projection made of the plaintext opened. */
    readonly reply?: { readonly profile: string; readonly replyKey: { readonly in: string; readonly property?: string; readonly member?: string } };
};

/** A command of the CLI over an operation the core serves. */
export type CliCommandView = { readonly command: string; readonly operationId: string; readonly session: 'data' | 'admin' | 'any' | null; readonly outputs: readonly CliOutput[] };

/** A command of the CLI's own, calling no operation but the exchange `gb --admin` opens its session with. */
export type LocalCommandView = {
    readonly command: string;
    /** The line it reads, each flag it takes: what its help says it takes. */
    readonly usage: string;
    readonly description: string;
    /** What its user does once it ran. */
    readonly nextStep: string;
    readonly calls: string | null;
    readonly use: string | null;
    readonly stores: readonly string[];
};

/** A tool of the local MCP server, as the MCP view declares it (packages/surface/emitted/mcp.json), and what its call asks of a key. */
export type McpToolView = {
    readonly name: string;
    readonly description: string;
    readonly operationId: string;
    /** What a key's operations must hold for the core to take the tool's call; null where a live key is enough. */
    readonly keyOperation: string | null;
    readonly annotations: TableJson;
    readonly inputSchema: TableJson;
    readonly outputSchema: TableJson;
};

/** One input of an account service's operation: a segment of its path, a query parameter or a member of its JSON body. */
export type AccountInput = {
    readonly name: string;
    /** Its keyword in Python: the name, a keyword of the language with a last underscore. */
    readonly python: string;
    readonly in: 'path' | 'query' | 'body';
    readonly required: boolean;
    /** Whether it carries a secret of the caller's, which the process knows before a refusal could quote it. */
    readonly secret: boolean;
    readonly schema: TableJson;
};

/** An operation of the account service, as its own document declares it (packages/sdk/account-api.v1.json). */
export type AccountOperation = {
    /** Its group and its name, `projects.list`. */
    readonly operationId: string;
    readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    readonly path: string;
    readonly summary: string;
    readonly inputs: readonly AccountInput[];
    /** Whether it takes a JSON body. */
    readonly body: boolean;
    /** Its answer's schema, or null for an answer with no body. */
    readonly answer: TableJson | null;
    /** The answer's members the SDK hands back in a Secret. */
    readonly secrets: readonly string[];
    /** Whether it answers a page, `{ items, next }`, the next asked by `after`. */
    readonly paged: boolean;
};
