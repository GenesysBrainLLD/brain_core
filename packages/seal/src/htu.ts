// `htu`, the URL a proof of a client's key names, in the one form the two sides compare: the scheme and the host in lowercase,
// the host with no trailing dot, the port left out when it is the default (443), the path and the query as the client sends
// them, never normalized, never the fragment. It imports nothing, so the client's package, on WebCrypto, builds its `htu` with
// this one copy. THE ORIGINS ARE THE DEPLOYMENT'S, a list held to the canonical form when the service is composed: a configured
// origin in another spelling can never compare equal to what an honest client signs, so it fails at construction and never at
// a request. The comparison is byte for byte, one of the origins followed by the request's target as received: never `Host`
// nor `X-Forwarded-*`, which whoever forwards a request chooses, and an origin no list names is another origin, an alias
// included. A form that is not canonical compares equal to nothing, and so is refused, never corrected. HTTPS ALONE: only HTTPS
// is spoken, so a configured origin of another scheme is refused too, and a TEST of an `http://` listener still signs an
// `https://` origin; a prefix a deploy adds goes in the configured origin, so an origin may hold a path, with no trailing slash.

/** A configured origin refused when the service is composed: a misconfiguration, never a refused request. */
export class OriginConfigurationError extends TypeError {
    constructor(message: string) {
        super(message);
        this.name = 'OriginConfigurationError';
    }
}

/** Why `origin` is no canonical origin, or null: https, a host in lowercase with no trailing dot, no default port, no userinfo, query or fragment. */
export function originProblem(origin: unknown): string | null {
    if (typeof origin !== 'string' || origin === '') return 'an origin is a text';
    let url: URL;
    try {
        url = new URL(origin);
    } catch {
        return 'it does not parse as a URL';
    }
    if (url.protocol !== 'https:') return 'its scheme is not https';
    if (url.username !== '' || url.password !== '') return 'it holds a userinfo';
    if (url.search !== '' || origin.includes('?')) return 'it holds a query';
    if (url.hash !== '' || origin.includes('#')) return 'it holds a fragment';
    if (url.hostname.endsWith('.')) return 'its host ends in a dot';
    if (url.pathname !== '/' && url.pathname.endsWith('/')) return 'its path ends in a slash';
    const canonical = `${url.origin}${url.pathname === '/' ? '' : url.pathname}`;
    if (canonical !== origin) return 'it is not written as its canonical form: the scheme and the host in lowercase, no default port, no trailing slash';
    return null;
}

/** The configured origins, each held to the canonical form, at least one: throws OriginConfigurationError otherwise. */
export function configuredOrigins(origins: readonly string[]): readonly string[] {
    if (!Array.isArray(origins) || origins.length === 0) throw new OriginConfigurationError('the configured origins are a list of one at least');
    for (const origin of origins) {
        const problem = originProblem(origin);
        if (problem !== null) throw new OriginConfigurationError(`the configured origin ${JSON.stringify(origin)} is refused: ${problem}`);
    }
    return Object.freeze([...origins]);
}

/** The `htu` of a request to `target` at `origin`, as a client signs it: `target` the path and the query as it sends them. */
export function htuOf(origin: string, target: string): string {
    const problem = originProblem(origin);
    if (problem !== null) throw new OriginConfigurationError(`the endpoint ${JSON.stringify(origin)} is refused: ${problem}`);
    if (!target.startsWith('/') || target.startsWith('//') || target.includes('#')) throw new TypeError('a target is an absolute path and its query, never a fragment');
    return `${origin}${target}`;
}

/** Whether `htu` is, byte for byte, one of the origins followed by the target as received. Never the fragment: a target that holds one names nothing. */
export function htuNames(htu: unknown, origins: readonly string[], target: string): boolean {
    return typeof htu === 'string' && !target.includes('#') && origins.some((origin) => htu === `${origin}${target}`);
}

/**
 * The same comparison on a route that declares no query: the envelope's proof, the exchange's and the rotation's. A query
 * in the request that names a parameter does not reach such a route, the boundary refuses it (services/core/src/http/
 * server.ts); one that names none, a bare `?` or `?&`, does, and is refused here with the query in `htu`.
 */
export function htuNamesWithNoQuery(htu: unknown, origins: readonly string[], target: string): boolean {
    return !target.includes('?') && htuNames(htu, origins, target);
}
