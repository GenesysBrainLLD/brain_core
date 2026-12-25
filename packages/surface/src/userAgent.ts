// Which client of the product's own sends a request, and of which release: the standard User-Agent (RFC 9110, 10.1.5), a name of the
// closed set below and the release, `gb/1.0.1`, and nothing else -- nothing of the system, of the runtime nor of the person. A client
// writes it as it sends a request, outside every proof and signature, and the core keeps it in that request's line alone
// (services/core/src/http/server.ts), so that whoever runs an installation sees with which client, of which release, each key calls. No
// answer turns on it. A module of its own, reaching no package and no other module, as a client's is.

/** The clients of the product's own, as each names itself. */
export const CLIENT_NAMES = Object.freeze(['genesysbrain-typescript', 'genesysbrain-python', 'gb'] as const);
export type ClientName = typeof CLIENT_NAMES[number];

/** A release's form, its three numbers captured, and the -dev of a tree between two releases. */
export const RELEASE_FORM = '(0|[1-9][0-9]{0,4})\\.(0|[1-9][0-9]{0,4})\\.(0|[1-9][0-9]{0,4})(-dev)?';

/** The header's name, as Node gives it and fetch takes it. */
export const USER_AGENT = 'user-agent';

/** What a client writes in it. */
export const userAgentOf = (name: ClientName, release: string): string => `${name}/${release}`;

/** A client as a request's line holds it: its name, a code of the set, and its release's numbers; `dev` for a tree between two releases. */
export type NamedClient = { readonly client: ClientName; readonly release: { readonly major: number; readonly minor: number; readonly patch: number; readonly dev?: true } };

const NAMED = new RegExp(`^(${CLIENT_NAMES.join('|')})/${RELEASE_FORM}$`);

/**
 * The client a request's User-Agent names, given each value it was sent, or null: for no header, for two, and for one that is not a
 * client's own to the last character -- another product, a person's name, a release of another form --, of which nothing is kept.
 */
export function clientNamed(sent: readonly string[] | undefined): NamedClient | null {
    const read = sent?.length === 1 ? NAMED.exec(sent[0]!) : null;
    if (read === null) return null;
    const release = { major: Number(read[2]), minor: Number(read[3]), patch: Number(read[4]), ...(read[5] === undefined ? {} : { dev: true as const }) };
    return { client: read[1] as ClientName, release };
}
