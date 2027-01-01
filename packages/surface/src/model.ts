// The shape of the surface's declaration: an OpenAPI 3.1.2 Operation Object for each operation, its method and its path
// beside it, its `x-gb-*` extensions the contract the gate reads, and a zod/v4 schema wherever OpenAPI holds a Schema
// Object. The declaration is written in these types; `describe` (describe.ts) turns it into its JSON form, the one the
// emissions come from and the gate's rules read, where each schema is JSON Schema 2020-12.
//
// The types say what a declaration may hold, not that it is right: an operation that types clean can still break the
// contract -- a secret below a property, a bound credential with no proof, a job that exposes its body --, and the gate
// is what refuses it (tools/surface/gate.ts), on the declaration and on every emission.

import type { z } from './zod.ts';

/** The three planes: the core's public listener, the edge in the masker, and the core's internal listener. */
export const PLANES = ['core', 'edge', 'internal'] as const;
export type Plane = typeof PLANES[number];

/**
 * The units that build the surface, a closed set: `today`, the routes before every other unit, and each unit that adds an operation
 * or a requirement to one. An operation names the unit that builds it (x-gb-unit), and a requirement that comes later names its
 * own (x-gb-since).
 */
export const UNITS = [
    'today', '4-bis/0', '4-bis/0b', 'H3', '4-bis/1', '4-bis/2', 'H4', '4-bis/3', 'H5', 'H6', '4-bis/4', 'H8', '4-bis/5', 'IR-2', 'IR-3', 'IR-4', 'people', 'mcp',
    'classes', 'erasure', 'end-user', 'policy', 'deletions', 'closing', 'feed', 'types',
] as const;
export type Unit = typeof UNITS[number];

export const STABILITIES = ['internal', 'preview', 'stable', 'planned'] as const;
export type Stability = typeof STABILITIES[number];

/**
 * none: no credential. bound: a bound credential of the core, a session or a key. bound-session: an administrator's
 * bound session, the one that writes the administration. unbound: the edge's token. session: a session, on the internal
 * listener. service: the masker's service identity, its certificate on the internal channel (mTLS).
 */
export type Credential = 'none' | 'bound' | 'bound-session' | 'unbound' | 'session' | 'service';

/** request: GB-Request-Proof. envelope: the sealed body and GB-Envelope-Proof. body-c9: the rotation's two proofs in its body. */
export type Proof = 'request' | 'envelope' | 'body-c9' | 'none';

/** The session an operation works under: the data plane's, the administrator's, or either. */
export type SessionUse = 'data' | 'admin' | 'any';

export type HttpMethod = 'get' | 'post' | 'put' | 'patch' | 'delete';

/** A pointer into the declaration's components: `#/components/<kind>/<name>`. */
export type Reference = { readonly $ref: string };

export type Parameter = {
    readonly name: string;
    readonly in: 'path' | 'query' | 'header';
    readonly required: boolean;
    readonly description?: string;
    readonly schema: z.ZodType;
};

export type Header = { readonly description?: string; readonly schema: z.ZodType };
/** The headers of an answer, by their names: each written there, or the components' by its pointer. */
export type Headers = Readonly<Record<string, Header | Reference>>;

export type MediaType = { readonly schema: z.ZodType };

/**
 * The core's encrypted reply (gbcrep/1): its plaintext, and where its reply key comes from; and, where a request asked in clear is
 * rendered, the masker's rendering beside it, sealed for the same key (gbreply/1).
 */
export type Reply = {
    readonly profile: 'gbcrep/1';
    readonly plaintext: z.ZodType;
    readonly replyKey: { readonly in: 'body'; readonly property: string } | { readonly in: 'envelope'; readonly member: 'rpk' };
    readonly rendered?: 'gbreply/1';
    readonly description?: string;
};

export type Response = {
    readonly description: string;
    readonly headers?: Headers;
    readonly content?: Readonly<Record<string, MediaType>>;
    readonly 'x-gb-reply'?: Reply;
};

/**
 * The common response of the core's boundary (components.responses.BoundaryProblem): a problem, and the codes the
 * boundary answers on any of its operations, by name (x-gb-errors), made from the problem table's BOUNDARY_CODES.
 */
export type BoundaryResponse = Response & { readonly 'x-gb-errors': readonly string[] };

export type RequestBody = {
    readonly required?: boolean;
    readonly description?: string;
    readonly content: Readonly<Record<string, MediaType>>;
};

/** Where the CLI puts a secret it does not print: the system's keychain, or a 0600 file at an explicit destination. */
export type CliStore = { readonly kinds: readonly string[]; readonly default: string; readonly fileFlag?: string };

/** The CLI's view of a response that carries a secret: its metadata, the secret omitted, and where it went. */
export type CliProjection = { readonly kind: 'projection'; readonly omit: readonly string[]; readonly store: CliStore };

/** What an operation gains when a unit not built yet lands: dropped from the document served before it (served.ts). */
export type Since = {
    /** Security schemes, by name. */
    readonly security?: readonly string[];
    /** Parameters, by name. */
    readonly parameters?: readonly string[];
    /** Error codes, out of x-gb-errors. */
    readonly errors?: readonly string[];
    /** The session's use (x-gb-session-use), which the administrator's session brings. */
    readonly sessionUse?: true;
    /** The proof (x-gb-proof): before the unit, the operation takes none. */
    readonly proof?: true;
    /** Top-level properties of the JSON request body. */
    readonly requestBody?: readonly string[];
    /** Top-level properties of a response's JSON body, by status. */
    readonly responses?: Readonly<Record<string, readonly string[]>>;
};

export type IdempotencyWindow = { readonly basis: 'job_finished' | 'row_lifetime'; readonly seconds: number };

export type Operation = {
    readonly method: HttpMethod;
    readonly path: string;
    readonly operationId: string;
    readonly tags: readonly string[];
    readonly summary: string;
    readonly description?: string;
    readonly deprecated?: boolean;
    readonly security: readonly Readonly<Record<string, readonly string[]>>[];
    readonly parameters?: readonly (Reference | Parameter)[];
    readonly requestBody?: RequestBody;
    /** By status; and at `default`, on an operation of the core's planes, the boundary's common response alone (operations/shared.ts). */
    readonly responses: Readonly<Record<string, Response | Reference>>;
    readonly 'x-gb-plane': Plane;
    readonly 'x-gb-unit': Unit;
    readonly 'x-gb-stability': Stability;
    readonly 'x-gb-credential': Credential;
    readonly 'x-gb-sealed': boolean;
    readonly 'x-gb-sealed-payload'?: string;
    readonly 'x-gb-proof': Proof;
    readonly 'x-gb-idempotency': 'required' | 'none';
    readonly 'x-gb-idempotency-window'?: IdempotencyWindow;
    readonly 'x-gb-safe'?: boolean;
    /** A write that asked again writes no second effect: a client sends it again, with no Idempotency-Key, on a retryable answer or on none. */
    readonly 'x-gb-repeatable'?: boolean;
    /** A route that takes content already masked, which the gate holds to the internal plane. */
    readonly 'x-gb-masked-input'?: boolean;
    readonly 'x-gb-fields'?: readonly string[];
    /** The most bytes its JSON body holds, a transport's choice: past it 413 body_too_large, which every client refuses before it sends. */
    readonly 'x-gb-body-most'?: number;
    readonly 'x-gb-fields-always'?: readonly string[];
    /** The fields answered only where `?fields=` names them, never by an answer that nobody asked them of: a client refuses a member it does not know. */
    readonly 'x-gb-fields-asked'?: readonly string[];
    readonly 'x-gb-fields-of'?: string;
    readonly 'x-gb-never-fields'?: readonly string[];
    readonly 'x-gb-cli': string | false;
    readonly 'x-gb-cli-output'?: Readonly<Record<string, CliProjection>>;
    readonly 'x-gb-mcp': string | false;
    readonly 'x-gb-round-trips': string;
    /**
     * What its caller does where the operation gives no more, one sentence that names operations by their operationId: what its help says at
     * every door -- its command's, `gb describe`, its MCP tool's description, an SDK's table --; a refusal says its cause's (problems.ts).
     */
    readonly 'x-gb-next-step': string;
    readonly 'x-gb-errors'?: readonly string[];
    readonly 'x-gb-session-use'?: SessionUse;
    readonly 'x-gb-since'?: Readonly<Partial<Record<Unit, Since>>>;
};

export type SecurityScheme =
    | { readonly type: 'http'; readonly scheme: 'bearer'; readonly bearerFormat: string }
    | { readonly type: 'mutualTLS'; readonly description: string };

export type PlaneSpec = {
    readonly document: string;
    readonly public: boolean;
    readonly securitySchemes: readonly string[];
    readonly server: { readonly url: string; readonly description: string; readonly variables?: Readonly<Record<string, { readonly default: string }>> };
    readonly description: string;
};

export type LocalCommand = {
    readonly command: string;
    /** The line it reads, each flag it takes with its value, the optional ones in brackets: what its help says it takes. */
    readonly usage: string;
    readonly description: string;
    /** What its user does once it ran, one sentence, as an operation's x-gb-next-step. */
    readonly nextStep: string;
    readonly calls?: string;
    readonly use?: SessionUse;
    readonly store?: { readonly kinds: readonly string[]; readonly default: string };
};

export type McpTool = {
    readonly description: string;
    readonly consent?: readonly ('masked' | 'clear')[];
    /** The members of its operations' payloads a tool does not take: the ids its server mints, and what the CLI and the SDKs alone send. */
    readonly withheld?: readonly string[];
};

export type Declaration = {
    readonly format: 'gb-surface/1';
    readonly openapi: '3.1.2';
    readonly jsonSchemaDialect: 'https://json-schema.org/draft/2020-12/schema';
    readonly info: { readonly title: string; readonly version: string; readonly summary: string; readonly description: string };
    /** The units built: what the served document describes, and what the boundary serves. */
    readonly built: readonly Unit[];
    readonly planes: Readonly<Record<Plane, PlaneSpec>>;
    readonly 'x-gb-conventions': Readonly<Record<string, string>>;
    readonly tags: readonly { readonly name: string }[];
    readonly components: {
        readonly securitySchemes: Readonly<Record<string, SecurityScheme>>;
        readonly parameters: Readonly<Record<string, Parameter>>;
        readonly headers: Readonly<Record<string, Header>>;
        readonly responses: Readonly<Record<string, Response | BoundaryResponse>>;
        readonly schemas: Readonly<Record<string, z.ZodType>>;
    };
    readonly operations: readonly Operation[];
    readonly cli: {
        readonly description: string;
        readonly stores: Readonly<Record<string, string>>;
        readonly localCommands: readonly LocalCommand[];
    };
    readonly mcp: {
        /** The revisions both servers speak, the newest first. */
        readonly protocolVersion: readonly string[];
        readonly servers: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
        readonly tools: Readonly<Record<string, McpTool>>;
    };
};
