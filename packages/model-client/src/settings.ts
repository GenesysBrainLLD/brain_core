// The client's settings, from the environment, read once at the start and refused there, naming the setting, never at the first
// call. Whoever runs this repository puts in OpenAI's address and a key, and sends OpenAI nothing of ours; the same code reaches a
// gateway compatible with OpenAI's API by another address, its names for the models passing through as given, and sends it our
// headers when GENESYSBRAIN_MODEL_GATEWAY_HEADERS is on.
//
// One setting for each kind of call, and no model written here: the configuration names the model of every one, and a start that
// misses one is refused, by the setting's name. The client knows a few models by name only to refuse at the start one put on a
// surface that does not serve it; a name it does not know passes as given, its first call saying whether it is served. THE KEY never
// leaves the credential that holds it (ApiKey), and no refusal names its value. An empty value is no value: `NAME=`, as the example
// file holds every name, is a model missing, and leaves any other setting's default in place (settings.test.ts holds each rule).

/** The names of the settings, as the environment and the `.env` file hold them; the key's, the name a process hands it in under, read from a file of its own. */
export const MODEL_SETTINGS = Object.freeze({
    baseUrl: 'OPENAI_BASE_URL',
    apiKey: 'OPENAI_API_KEY',
    extraction: 'GENESYSBRAIN_MODEL_EXTRACTION',
    brief: 'GENESYSBRAIN_MODEL_BRIEF',
    schema: 'GENESYSBRAIN_MODEL_SCHEMA',
    answer: 'GENESYSBRAIN_MODEL_ANSWER',
    reason: 'GENESYSBRAIN_MODEL_REASON',
    embeddingModel: 'GENESYSBRAIN_EMBEDDING_MODEL',
    embeddingDimensions: 'GENESYSBRAIN_EMBEDDING_DIMENSIONS',
    extractionFast: 'GENESYSBRAIN_MODEL_EXTRACTION_FAST',
    briefFast: 'GENESYSBRAIN_MODEL_BRIEF_FAST',
    schemaFast: 'GENESYSBRAIN_MODEL_SCHEMA_FAST',
    answerFast: 'GENESYSBRAIN_MODEL_ANSWER_FAST',
    reasonFast: 'GENESYSBRAIN_MODEL_REASON_FAST',
    timeoutMs: 'GENESYSBRAIN_MODEL_TIMEOUT_MS',
    embeddingTimeoutMs: 'GENESYSBRAIN_EMBEDDING_TIMEOUT_MS',
    attempts: 'GENESYSBRAIN_MODEL_ATTEMPTS',
    cacheBreakpoints: 'GENESYSBRAIN_MODEL_CACHE_BREAKPOINTS',
    projectHeader: 'GENESYSBRAIN_MODEL_PROJECT_HEADER',
    purposeHeader: 'GENESYSBRAIN_MODEL_PURPOSE_HEADER',
    idempotencyHeader: 'GENESYSBRAIN_MODEL_IDEMPOTENCY_HEADER',
    deadlineHeader: 'GENESYSBRAIN_MODEL_DEADLINE_HEADER',
    gatewayHeaders: 'GENESYSBRAIN_MODEL_GATEWAY_HEADERS',
} as const);

/**
 * The purposes chat completions are sent for, each with a model of its own: the ingest by document's three, the core's stages; a search's
 * direct answer and its agent's reasoning, the masker's completion. A process reads the models of its own purposes alone.
 */
export const CHAT_PURPOSES = Object.freeze(['extraction', 'brief', 'schema', 'answer', 'reason'] as const);

export type ChatPurpose = (typeof CHAT_PURPOSES)[number];

/** The surfaces the client calls, the two a gateway compatible with OpenAI's API relays for a product. */
export type Surface = 'chat' | 'embeddings';

/**
 * The models the client knows by name, and only to refuse a known one on a surface that does not serve it: OpenAI's chat models and
 * one it names that serves neither surface (no surface: refused on both), as OpenAI names them, and the two embeddings models with the
 * widest output each gives. Nothing more is known of them here, and none is anyone's default.
 */
export const KNOWN_MODELS: Readonly<Record<string, { readonly surface: Surface | null; readonly widest?: number }>> = Object.freeze({
    'gpt-5.6-luna': { surface: 'chat' },
    'gpt-5.6-terra': { surface: 'chat' },
    'gpt-5.6-sol': { surface: 'chat' },
    'gpt-6-astra': { surface: 'chat' },
    'gpt-6-luna': { surface: null },
    'text-embedding-3-large': { surface: 'embeddings', widest: 3072 },
    'text-embedding-3-small': { surface: 'embeddings', widest: 1536 },
});

/**
 * The defaults of what is no model: OpenAI's address, the budgets, the attempts, the provider's cache fields sent, no call in the
 * Fast tier, and the headers' names. Each model is the settings' alone.
 */
export const DEFAULTS = Object.freeze({
    baseUrl: 'https://api.openai.com/v1',
    timeoutMs: 60_000,
    embeddingTimeoutMs: 30_000,
    attempts: 2,
    cacheBreakpoints: true,
    fast: false,
    gatewayHeaders: false,
    headers: Object.freeze({
        project: 'x-genesysbrain-project', purpose: 'x-genesysbrain-purpose', idempotency: 'x-genesysbrain-idempotency-key',
        deadline: 'x-genesysbrain-timeout-ms',
    }),
});

/** Why a setting is refused: a closed list, so that a refusal says nothing a value held. */
export const SETTING_REASONS = Object.freeze([
    'missing', 'malformed', 'not_a_url', 'not_https', 'unusable_port', 'not_a_model', 'wrong_surface', 'not_the_space', 'not_the_columns', 'too_wide',
    'not_a_whole_number', 'out_of_range', 'not_on_or_off', 'not_a_header_name', 'reserved_header', 'same_header', 'not_a_name', 'not_a_policy',
] as const);
export type SettingReason = (typeof SETTING_REASONS)[number];

/** A setting missing or wrong: its name and why, never its value. */
export class SettingRefused extends Error {
    readonly setting: string;
    readonly reason: SettingReason;
    constructor(setting: string, reason: SettingReason) {
        super(`the setting ${setting} is refused: ${reason}`);
        this.name = 'SettingRefused';
        this.setting = setting;
        this.reason = reason;
    }
}

/**
 * The run of the key's characters that makes a text the key's: 12, longer than the prefix keys share (`sk-proj-` is 8 and
 * `sk-svcacct-` 11), so that the prefix alone is no key, and long enough that no model's name holds twelve of a key's
 * characters in a row by chance. A key shorter than the run is looked for whole.
 */
export const KEY_RUN = 12;

/** Whether `text` holds KEY_RUN of `value`'s characters in a row, or the whole of a shorter `value`: one rule for every value withheld. */
export function holdsRun(value: string, text: string): boolean {
    const run = Math.min(KEY_RUN, value.length);
    for (let at = 0; at + run <= text.length; at++) if (value.includes(text.slice(at, at + run))) return true;
    return false;
}

/**
 * The key, held where no encoder or inspector reaches it: a private field, read only into the header that carries it. Its
 * JSON is a placeholder, so a settings object written out by mistake writes no key.
 */
export class ApiKey {
    readonly #value: string;
    constructor(value: string) {
        this.#value = value;
    }
    /** The value of the `authorization` header. */
    authorization(): string {
        return `Bearer ${this.#value}`;
    }
    /**
     * Whether `text` holds KEY_RUN of the key's characters in a row, or a shorter key whole: an answer can echo the credential into any
     * text the client keeps -- an error's code, type and parameter, a finish reason, a model -- or the start writes. Such a member is
     * dropped but for a code the client reads, kept as read; such a line of the start's is withheld whole. Fewer is no key's, and kept.
     */
    appearsIn(text: string): boolean {
        return holdsRun(this.#value, text);
    }

    /**
     * Whether `text`, a number or the wait an answer says, holds KEY_RUN of the key's characters in a row: what a number can echo of a
     * key is digits, twelve in a row of a key that holds them. A key shorter than the run is never looked for there: its whole -- a
     * digit, a letter of a date -- is in ordinary counts and waits, and dropping them would change what the client reads of an answer.
     */
    runIn(text: string): boolean {
        return this.#value.length >= KEY_RUN && this.appearsIn(text);
    }
    toJSON(): string {
        return '[the key]';
    }
}

export type HeaderNames = { readonly project: string; readonly purpose: string; readonly idempotency: string; readonly deadline: string };

/** A chat model's settings, a process's that calls chat models alone: those of every process that calls a model, but the embeddings'. */
export type ChatSettings = {
    /** The base address, every surface's path under it. */
    readonly baseUrl: string;
    readonly apiKey: ApiKey;
    /** The model of each chat purpose the process calls, those alone. */
    readonly models: Readonly<Partial<Record<ChatPurpose, string>>>;
    /** Of those purposes, the ones sent in the Fast tier: the same model, served faster at a dearer rate. */
    readonly fast: readonly ChatPurpose[];
    /** One attempt's budget, a chat's. */
    readonly timeoutMs: number;
    /** The attempts a call makes, the first among them. */
    readonly attempts: number;
    /**
     * Whether the address takes the provider's cache fields -- a message's parts with their breakpoints, the cache's explicit mode, a
     * project's key --: off, every prompt goes as one text with none of them, as to an address that refuses them.
     */
    readonly cacheBreakpoints: boolean;
    /**
     * Whether the address is a gateway of ours, which reads the headers of ours -- the call's project, its purpose, its
     * idempotency key, its attempt's budget --: off by default, and then a call sends `authorization`, `content-type` and
     * `accept` alone. Our deployment turns it on, as it changes the address.
     */
    readonly gatewayHeaders: boolean;
    readonly headers: HeaderNames;
};

/** The settings of a process that calls the embeddings' model too: its model and width, and an embeddings request's budget. */
export type ModelSettings = ChatSettings & { readonly embedding: { readonly model: string; readonly dimensions: number }; readonly embeddingTimeoutMs: number };

/** A model's name as a setting may give it: a model id's alphabet, 1 to 128 characters. */
const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9._:@+/-]{0,127}$/;

/** A header's name as a setting may give it: lowercase, a letter first, letters, digits and hyphens. */
const HEADER_NAME = /^[a-z][a-z0-9-]{0,63}$/;

/**
 * The header names no setting may give, each one some party reads or writes as its own: the client's own three; those fetch refuses or
 * owns -- the connection's and the body's framing, a hop's, a cookie --, which would fail every call at its first request, as a retry,
 * rather than the start; and the two credential headers other APIs read beside `authorization`, which a multi-provider gateway may read.
 */
const RESERVED_HEADERS: ReadonlySet<string> = new Set([
    'authorization', 'content-type', 'accept',
    'host', 'connection', 'content-length', 'transfer-encoding', 'keep-alive', 'upgrade', 'expect', 'te', 'trailer', 'cookie',
    'x-api-key', 'x-goog-api-key',
]);

/**
 * The prefixes of whole families no setting may enter: `proxy-` and `sec-`, which fetch keeps for itself; and `openai-`, whose
 * names OpenAI reads as the request's organisation and project.
 */
const RESERVED_PREFIXES: readonly string[] = ['proxy-', 'sec-', 'openai-'];

/** The longest budget a timer holds. */
const LONGEST_TIMER_MS = 2_147_483_647;

/**
 * The model a known table entry names: the name itself, or what follows the provider in `provider/model`. The table's own
 * names alone, never a name every object answers (`constructor`, `toString`), which a model may be named all the same.
 */
export function knownModel(name: string): { readonly surface: Surface | null; readonly widest?: number } | undefined {
    for (const candidate of [name, name.slice(name.lastIndexOf('/') + 1)]) if (Object.hasOwn(KNOWN_MODELS, candidate)) return KNOWN_MODELS[candidate];
    return undefined;
}

/** What a process reads of the settings: the models of its chat purposes, and the embeddings' where `dimensions` is their columns' width. */
export type ModelSettingsOf = { readonly purposes: readonly ChatPurpose[]; readonly dimensions: number | null };

/**
 * The names a process of `of` reads, its key's aside: the address, the budgets, the attempts, the cache's switch and the headers, every
 * process's; the model and the Fast tier of each of its purposes; the embeddings' model, width and budget where it embeds. No other.
 */
export function modelSettingNames(of: ModelSettingsOf): readonly string[] {
    const purposes = CHAT_PURPOSES.filter((purpose) => of.purposes.includes(purpose));
    const embeddings = [MODEL_SETTINGS.embeddingModel, MODEL_SETTINGS.embeddingDimensions, MODEL_SETTINGS.embeddingTimeoutMs] as string[];
    return Object.freeze(Object.entries(MODEL_SETTINGS).filter(([member, name]) => member !== 'apiKey'
        && (!(CHAT_PURPOSES as readonly string[]).includes(member.replace(/Fast$/u, '')) || purposes.some((purpose) => member === purpose || member === `${purpose}Fast`))
        && (of.dimensions !== null || !embeddings.includes(name))).map(([, name]) => name));
}

/**
 * The settings of `environment` a process reads, every value checked, or SettingRefused naming the first one missing or wrong: the models
 * of its `purposes` alone and, where it calls the embeddings' model, theirs, `dimensions` the width the caller's columns hold.
 */
export function readModelSettings(environment: Readonly<Record<string, string | undefined>>, options: ModelSettingsOf & { readonly dimensions: number }): ModelSettings;
export function readModelSettings(environment: Readonly<Record<string, string | undefined>>, options: ModelSettingsOf & { readonly dimensions: null }): ChatSettings;
export function readModelSettings(environment: Readonly<Record<string, string | undefined>>, options: ModelSettingsOf): ChatSettings | ModelSettings;
export function readModelSettings(environment: Readonly<Record<string, string | undefined>>, options: ModelSettingsOf): ChatSettings | ModelSettings {
    const given = (name: string): string | null => {
        const value = environment[name];
        return typeof value === 'string' && value !== '' ? value : null;
    };
    const model = (name: string, surface: Surface): string => {
        const value = given(name);
        if (value === null) throw new SettingRefused(name, 'missing');
        if (!MODEL_NAME.test(value)) throw new SettingRefused(name, 'not_a_model');
        const known = knownModel(value);
        if (known !== undefined && known.surface !== surface) throw new SettingRefused(name, 'wrong_surface');
        return value;
    };
    const whole = (name: string, fallback: number, least: number, most: number): number => {
        const value = given(name);
        if (value === null) return fallback;
        if (!/^[0-9]{1,10}$/.test(value)) throw new SettingRefused(name, 'not_a_whole_number');
        const number = Number(value);
        if (number < least || number > most) throw new SettingRefused(name, 'out_of_range');
        return number;
    };
    const onOrOff = (name: string, fallback: boolean): boolean => {
        const value = given(name);
        if (value === null) return fallback;
        if (value !== 'on' && value !== 'off') throw new SettingRefused(name, 'not_on_or_off');
        return value === 'on';
    };
    const header = (name: string, fallback: string): string => {
        const value = given(name) ?? fallback;
        if (!HEADER_NAME.test(value)) throw new SettingRefused(name, 'not_a_header_name');
        if (RESERVED_HEADERS.has(value) || RESERVED_PREFIXES.some((prefix) => value.startsWith(prefix))) throw new SettingRefused(name, 'reserved_header');
        return value;
    };

    const baseUrl = baseUrlOf(given(MODEL_SETTINGS.baseUrl) ?? DEFAULTS.baseUrl);
    const key = given(MODEL_SETTINGS.apiKey);
    if (key === null) throw new SettingRefused(MODEL_SETTINGS.apiKey, 'missing');
    // The key goes into a header as it is: no blank, no control character, nothing outside visible ASCII.
    if (!/^[\x21-\x7e]{1,1024}$/.test(key)) throw new SettingRefused(MODEL_SETTINGS.apiKey, 'malformed');
    const purposes = CHAT_PURPOSES.filter((purpose) => options.purposes.includes(purpose));
    const models = Object.freeze(Object.fromEntries(purposes.map((purpose) => [purpose, model(MODEL_SETTINGS[purpose], 'chat')]))) as Partial<Record<ChatPurpose, string>>;
    const fast = Object.freeze(purposes.filter((purpose) => onOrOff(MODEL_SETTINGS[`${purpose}Fast`], DEFAULTS.fast)));
    const embedding = (columns: number) => {
        const embeddingModel = model(MODEL_SETTINGS.embeddingModel, 'embeddings');
        const dimensions = whole(MODEL_SETTINGS.embeddingDimensions, columns, 1, 65_536);
        if (dimensions !== columns) throw new SettingRefused(MODEL_SETTINGS.embeddingDimensions, 'not_the_columns');
        const widest = knownModel(embeddingModel)?.widest;
        if (widest !== undefined && dimensions > widest) throw new SettingRefused(MODEL_SETTINGS.embeddingModel, 'too_wide');
        return Object.freeze({ model: embeddingModel, dimensions });
    };
    const embedded = options.dimensions === null ? null : embedding(options.dimensions);
    const headers = Object.freeze({
        project: header(MODEL_SETTINGS.projectHeader, DEFAULTS.headers.project),
        purpose: header(MODEL_SETTINGS.purposeHeader, DEFAULTS.headers.purpose),
        idempotency: header(MODEL_SETTINGS.idempotencyHeader, DEFAULTS.headers.idempotency),
        deadline: header(MODEL_SETTINGS.deadlineHeader, DEFAULTS.headers.deadline),
    });
    const seen = new Set<string>();
    for (const [setting, name] of [[MODEL_SETTINGS.projectHeader, headers.project], [MODEL_SETTINGS.purposeHeader, headers.purpose],
        [MODEL_SETTINGS.idempotencyHeader, headers.idempotency], [MODEL_SETTINGS.deadlineHeader, headers.deadline]] as const) {
        if (seen.has(name)) throw new SettingRefused(setting, 'same_header');
        seen.add(name);
    }
    const chat: ChatSettings = {
        baseUrl,
        apiKey: new ApiKey(key),
        models,
        fast,
        timeoutMs: whole(MODEL_SETTINGS.timeoutMs, DEFAULTS.timeoutMs, 1_000, LONGEST_TIMER_MS),
        attempts: whole(MODEL_SETTINGS.attempts, DEFAULTS.attempts, 1, 5),
        cacheBreakpoints: onOrOff(MODEL_SETTINGS.cacheBreakpoints, DEFAULTS.cacheBreakpoints),
        gatewayHeaders: onOrOff(MODEL_SETTINGS.gatewayHeaders, DEFAULTS.gatewayHeaders),
        headers,
    };
    if (embedded === null) return Object.freeze(chat);
    return Object.freeze({ ...chat, embedding: embedded, embeddingTimeoutMs: whole(MODEL_SETTINGS.embeddingTimeoutMs, DEFAULTS.embeddingTimeoutMs, 1_000, LONGEST_TIMER_MS) });
}

/**
 * The release's settings (the selective clear), names of its own and no default: the destination's name, which the process that releases
 * holds to the grammar the audit gives it, its address, its model, its cache's policy and the days it may keep what it is sent; its key a
 * process reads of a file. None given, no destination; one given, every one, or the start is refused by the name missing.
 */
export const RELEASE_SETTINGS = Object.freeze({
    destination: 'GENESYSBRAIN_RELEASE_DESTINATION',
    baseUrl: 'GENESYSBRAIN_RELEASE_BASE_URL',
    model: 'GENESYSBRAIN_RELEASE_MODEL',
    cache: 'GENESYSBRAIN_RELEASE_CACHE',
    retentionDays: 'GENESYSBRAIN_RELEASE_RETENTION_DAYS',
} as const);

/**
 * What a destination does with the prefix of a prompt, as its administrator declares it, no default: the control sent in the request
 * (`in_request`), turned off for the project at the provider (`off_for_project`), none, a server with no cache (`none_declared`), or kept
 * by the provider's terms (`kept_by_terms`). The masker sends the control for the first alone, and never a cache key or a breakpoint.
 */
export const RELEASE_CACHE_POLICIES = Object.freeze(['in_request', 'off_for_project', 'none_declared', 'kept_by_terms'] as const);
export type ReleaseCachePolicy = (typeof RELEASE_CACHE_POLICIES)[number];

/** The release's destination, as its settings declare it. */
export type ReleaseSettings = {
    readonly destination: string;
    readonly baseUrl: string;
    readonly apiKey: ApiKey;
    readonly model: string;
    readonly cache: ReleaseCachePolicy;
    readonly retentionDays: number;
};

/** The most days a destination is declared to keep what it is sent: a century, a whole number a timestamp's interval holds. */
const RETENTION_DAYS_MOST = 36_500;

/**
 * The release's settings of `environment`, its key the text a process read of its own file, or null where none is given; SettingRefused
 * naming the first one missing or wrong, the key's by `keySetting`, the address and the key checked as every model's are, the name as given.
 */
export function readReleaseSettings(environment: Readonly<Record<string, string | undefined>>, key: string | null, keySetting: string): ReleaseSettings | null {
    const given = (name: string): string | null => {
        const value = environment[name];
        return typeof value === 'string' && value !== '' ? value : null;
    };
    const names = Object.values(RELEASE_SETTINGS);
    if (key === null && names.every((name) => given(name) === null)) return null;
    const required = (name: string): string => {
        const value = given(name);
        if (value === null) throw new SettingRefused(name, 'missing');
        return value;
    };
    const destination = required(RELEASE_SETTINGS.destination);
    const baseUrl = baseUrlOf(required(RELEASE_SETTINGS.baseUrl), RELEASE_SETTINGS.baseUrl);
    const model = required(RELEASE_SETTINGS.model);
    if (!MODEL_NAME.test(model)) throw new SettingRefused(RELEASE_SETTINGS.model, 'not_a_model');
    if (knownModel(model) !== undefined && knownModel(model)!.surface !== 'chat') throw new SettingRefused(RELEASE_SETTINGS.model, 'wrong_surface');
    const cache = required(RELEASE_SETTINGS.cache);
    if (!(RELEASE_CACHE_POLICIES as readonly string[]).includes(cache)) throw new SettingRefused(RELEASE_SETTINGS.cache, 'not_a_policy');
    const days = required(RELEASE_SETTINGS.retentionDays);
    if (!/^[0-9]{1,10}$/.test(days)) throw new SettingRefused(RELEASE_SETTINGS.retentionDays, 'not_a_whole_number');
    if (Number(days) > RETENTION_DAYS_MOST) throw new SettingRefused(RELEASE_SETTINGS.retentionDays, 'out_of_range');
    if (key === null) throw new SettingRefused(keySetting, 'missing');
    if (!/^[\x21-\x7e]{1,1024}$/.test(key)) throw new SettingRefused(keySetting, 'malformed');
    return Object.freeze({ destination, baseUrl, apiKey: new ApiKey(key), model, cache: cache as ReleaseCachePolicy, retentionDays: Number(days) });
}

/**
 * The ports no call reaches, whatever the scheme and host: those Node 24's fetch refuses before it sends (`bad port`), the Fetch
 * standard's list, read back port by port by the settings' lesson so that a Node whose list moves fails it; and 0, which fetch hands
 * on and no connection reaches. On one, every call would fail as a dropped connection, retried; the start refuses it by the setting's name.
 */
const UNUSABLE_PORTS: ReadonlySet<string> = new Set([
    '0', '1', '7', '9', '11', '13', '15', '17', '19', '20', '21', '22', '23', '25', '37', '42', '43', '53', '69', '77', '79', '87', '95',
    '101', '102', '103', '104', '109', '110', '111', '113', '115', '117', '119', '123', '135', '137', '139', '143', '161', '179', '389',
    '427', '465', '512', '513', '514', '515', '526', '530', '531', '532', '540', '548', '554', '556', '563', '587', '601', '636', '989',
    '990', '993', '995', '1719', '1720', '1723', '2049', '3659', '4045', '4190', '5060', '5061', '6000', '6566', '6665', '6666', '6667',
    '6668', '6669', '6679', '6697', '10080',
]);

/**
 * The base address as given, held to what may carry a key and what fetch can send to: https, or plain http to this machine's loopback
 * alone -- a test's double, a proxy beside the process --; no credentials, which fetch refuses in any form, a user's name alone among
 * them; no query and no fragment, which no surface's path keeps; and none of the ports no call can reach (UNUSABLE_PORTS).
 */
export function baseUrlOf(value: string, setting: string = MODEL_SETTINGS.baseUrl): string {
    let url: URL;
    try {
        url = new URL(value);
    } catch {
        throw new SettingRefused(setting, 'not_a_url');
    }
    if (url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== '') throw new SettingRefused(setting, 'not_a_url');
    if (UNUSABLE_PORTS.has(url.port)) throw new SettingRefused(setting, 'unusable_port');
    const loopback = url.hostname === '127.0.0.1' || url.hostname === '[::1]' || url.hostname === 'localhost';
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) throw new SettingRefused(setting, 'not_https');
    return url.href;
}
