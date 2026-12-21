// The authorization server's consent page (MCP's security best practices on the confused deputy): a
// minimal page of the core's own, no content of the person's, nothing loaded -- no script, no style, no image, the boundary's
// policy forbidding each and any frame around it (services/core/src/http/server.ts, PAGE_POLICY) --, that names who asks and where
// the browser goes back to. An HTTPS client is named by what its document says, beside the host of its redirect, which the fetch
// verified; a loopback client never by its name as verified: "a program on this computer that presents itself as" it, since any
// program of the machine can receive a loopback redirect (MCP's security considerations: CIMD cannot prevent localhost
// impersonation); and a redirect to localhost is warned of, a name the machine may resolve elsewhere. The approval is a form of the
// page, its token the flow's, posted to the consent operation beside the page's own cookie.
//
// Every value the page shows is the client's, so each is written escaped, and the page's text is fixed.

import type { RedirectClass } from '../repositories/authorizationServer.ts';

/** A text in HTML, every character that could open markup or end an attribute written as its character reference. */
function escaped(text: string): string {
    return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

/** What the page shows and posts. */
export type ConsentPage = {
    readonly clientName: string;
    readonly redirectClass: RedirectClass;
    /** The redirect's host, as a URL writes it: where the browser is sent back to. */
    readonly redirectHost: string;
    /** Whether that host is localhost, which the page warns of. */
    readonly localhost: boolean;
    /** The flow's token, which the form posts. */
    readonly consentToken: string;
    /** Where the form posts: the consent operation's path. */
    readonly action: string;
};

/** The page, as its bytes. */
export function consentPage(page: ConsentPage): Buffer {
    const who = page.redirectClass === 'loopback'
        ? `A program on this computer that presents itself as <strong>${escaped(page.clientName)}</strong>`
        : `<strong>${escaped(page.clientName)}</strong>, at ${escaped(page.redirectHost)},`;
    const warning = page.localhost
        ? '<p><strong>Warning:</strong> it asks to be sent back to localhost, a name this computer may point at any program. Allow it only if you started that program yourself.</p>'
        : '';
    return Buffer.from(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Allow access to GenesysBrain?</title></head>
<body>
<h1>Allow access to GenesysBrain?</h1>
<p>${who} asks to read and write your GenesysBrain memory for you.</p>
<p>Whatever you decide, your browser goes back to <strong>${escaped(page.redirectHost)}</strong>.</p>
${warning}<form method="post" action="${escaped(page.action)}">
<input type="hidden" name="consent_token" value="${escaped(page.consentToken)}">
<button type="submit" name="decision" value="approve">Allow</button>
<button type="submit" name="decision" value="deny">Deny</button>
</form>
</body>
</html>
`, 'utf8');
}
