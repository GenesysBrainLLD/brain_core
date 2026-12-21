// A client's redirect, as the authorization endpoint matches it and classes it (OAuth 2.1, 2.3.1 and 8.4.2; RFC 8252, 7.3 and 8.3;
// MCP's authorization, its security considerations). THE MATCH IS EXACT, the string the request names against one of the document's
// redirect_uris, but for the port of a loopback one, which a native client takes when it starts and OAuth has the server accept on
// any port. THE FORM A ROW HOLDS comes before the class: a row holds the redirect as a string, to the schema's form and length, where
// the class is read off the URL a parser makes of it, which reads `HTTPS://` as https, escapes a space and drops a tab; a redirect the
// document registers byte for byte outside that form is unsafe, a row the table's CHECK would refuse, a 500. Within it, the literal
// scheme is the parsed one, so the class follows the table's rule. THE CLASS, which the family keeps for good (REDIRECT_CLASSES):
// 'https', on the client_id's own origin; or 'loopback', http on 127.0.0.1, [::1] or localhost, on any port, which any program of the
// machine may receive. An HTTPS redirect on another host, which MCP allows, is of no class and refused, and so is any other scheme or
// address. `localhost` is taken, and the consent page warns of it: OAuth calls it NOT RECOMMENDED, a name the resolver may send elsewhere.

import type { RedirectClass } from '../repositories/authorizationServer.ts';
import { OAUTH_REDIRECT_URI_FORM, OAUTH_REDIRECT_URI_MAX } from '../schema/index.ts';

/** The loopback hosts a native client's redirect may name, as a URL writes them. */
const LOOPBACK_HOSTS = new Set(['127.0.0.1', '[::1]', 'localhost']);

/** The schema's form of a redirect a row holds, read by JavaScript as Postgres reads it: case kept, one code unit a character of ASCII. */
const ROW_FORM = new RegExp(OAUTH_REDIRECT_URI_FORM);

/** A redirect URI parsed, or null for one that is no URL. */
function parsed(uri: string): URL | null {
    try {
        return new URL(uri);
    } catch {
        return null;
    }
}

/** A loopback redirect: http, on a loopback host, no user, no fragment. */
function isLoopback(url: URL): boolean {
    return url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname) && url.username === '' && url.password === '' && url.hash === '';
}

/** Whether `presented` is the `registered` redirect: the same string, or, for a loopback one, the same string but its port. */
function matches(presented: string, registered: string): boolean {
    if (presented === registered) return true;
    const p = parsed(presented);
    const r = parsed(registered);
    if (p === null || r === null || !isLoopback(p) || !isLoopback(r)) return false;
    // The same URL on another port: compared as written, the port taken out of each, so that nothing else may differ.
    const unported = (url: URL, text: string) => text.replace(`//${url.host}`, `//${url.hostname}`);
    return p.hostname === r.hostname && unported(p, presented) === unported(r, registered);
}

/** What a redirect came to: its class, the loopback's hostname for the consent page to warn of, or why it is refused. */
export type RedirectRead =
    | { readonly ok: true; readonly redirectClass: RedirectClass; readonly host: string; readonly localhost: boolean }
    | { readonly ok: false; readonly reason: 'redirect_not_registered' | 'redirect_unsafe' };

/**
 * The redirect `presented` for the client `clientId`, whose document registers `registered`: matched, and of a class; or refused,
 * unregistered, outside the form a row holds, or of no class this server takes. `host` is what the consent page names: the
 * redirect's host.
 */
export function readRedirect(presented: string, clientId: string, registered: readonly string[]): RedirectRead {
    if (!registered.some((r) => matches(presented, r))) return { ok: false, reason: 'redirect_not_registered' };
    if (presented.length > OAUTH_REDIRECT_URI_MAX || !ROW_FORM.test(presented)) return { ok: false, reason: 'redirect_unsafe' };
    const url = parsed(presented);
    if (url === null) return { ok: false, reason: 'redirect_unsafe' };
    if (isLoopback(url)) return { ok: true, redirectClass: 'loopback', host: url.hostname, localhost: url.hostname === 'localhost' };
    const client = new URL(clientId);
    if (url.protocol === 'https:' && url.origin === client.origin && url.username === '' && url.password === '' && url.hash === '') {
        return { ok: true, redirectClass: 'https', host: url.host, localhost: false };
    }
    return { ok: false, reason: 'redirect_unsafe' };
}

/** The hosted MCP's resource as a request names it, compared as MCP asks: the scheme and the host in lower case, every other byte exactly. */
export function sameResource(presented: string, configured: string): boolean {
    const lowered = (text: string): string | null => {
        const at = /^([A-Za-z][A-Za-z0-9+.-]*):\/\/([^/?#]*)(.*)$/s.exec(text);
        return at === null ? null : `${(at[1] as string).toLowerCase()}://${(at[2] as string).toLowerCase()}${at[3] as string}`;
    };
    const p = lowered(presented);
    return p !== null && p === lowered(configured);
}
