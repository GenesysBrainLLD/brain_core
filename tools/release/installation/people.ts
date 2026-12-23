// Who asks: the people of the program at the installation's issuer, each signed in as a program signs a person in, her ID token committed to
// the session's client key; the keys it made, from their files; the end user of an app, on that app's key; and the MCP host, on the grant
// a person gave it. A session is made when it is first needed and lives as long as the run: a person signs in again at the next. One is kept
// beside them from one command to the next, as a program that stays signed in keeps its own.

import { APP_REDIRECT_URI } from '../../idp/keycloak.ts';
import { asJson, type Json } from '../../rehearsal/contracts.ts';
import { Halt } from '../../rehearsal/counting.ts';
import { HostedMcpDoor, Reached, type HostToken, type Installed } from '../../rehearsal/doors.ts';
import type { RehearsalSettings } from '../../rehearsal/environment.ts';
import type { Issuer, Person } from '../../rehearsal/issuer.ts';
import { hostAuthorized, hostRenewed } from '../../rehearsal/signIns.ts';
import { Clients, taken, type Called, type Held } from './clients.ts';
import type { Kept } from './kept.ts';
import { inItsTurn } from './readings.ts';

/** What carries the program beside its clients: plain HTTPS requests, as an MCP host makes them; the people's issuer; the time; and the operator's reader of the audits, where one is given. */
export type Carried = Pick<Installed, 'https' | 'issuer' | 'clock'> & { readonly audits: ((projectId: string) => Promise<string>) | null };

/** Where the MCP host signs a person in: the core's and the edge's origins, and its own client document's address. */
export type HostPlace = Pick<RehearsalSettings, 'core' | 'edge' | 'mcpClient'>;

/** The people of the program: the owner, who administers; the deputy, an administrator beside her; a member; and one whose account is erased. */
export const PEOPLE = ['owner', 'deputy', 'member', 'leaver'] as const;
export type Label = typeof PEOPLE[number];

/** A session or a grant within so long of its end is made again before it is used: past the longest call. */
const RENEWED_BEFORE_MS = 180_000;

export class Askers {
    readonly clients: Clients;
    readonly kept: Kept;
    readonly #carried: Carried;
    readonly #host: HostPlace;
    readonly #sessions = new Map<string, ReturnType<Askers['signIn']>>();
    readonly #halt = new Halt();
    #renewing: Promise<void> = Promise.resolve();

    constructor(clients: Clients, kept: Kept, carried: Carried, host: HostPlace) { [this.clients, this.kept, this.#carried, this.#host] = [clients, kept, carried, host]; }

    get issuer(): Issuer { return this.#carried.issuer; }
    get clock(): Carried['clock'] { return this.#carried.clock; }

    /** A person of the program's, made at the issuer under a name of this writing's own, or found there by the file that signs her in. */
    async person(label: string, username: string, subject?: string): Promise<Person> {
        return subject === undefined ? this.issuer.make(label, username, this.kept.personFile(label)) : { label, username, subject, file: this.kept.personFile(label) };
    }

    /** A new session of a person's, for `use`, and when it ends; with `closing`, every earlier one of hers ended, as one who fears a theft asks. */
    async signIn(person: Person, use: 'data' | 'admin', closing = false): Promise<Held & { readonly until: number }> {
        const { sdk } = this.clients;
        const clientKey = await sdk.generateClientKey({ extractable: true });
        const nonceSalt = sdk.newNonceSalt();
        // Asked again while it is refused for the moment alone, as while the front has not yet found the core's new pods: each time on a token of its own.
        const created = taken(await inItsTurn(this, async () => this.clients.call(null, 'createSession', {
            providerToken: await this.issuer.idToken(person, await sdk.nonceCommitment(clientKey.thumbprint, nonceSalt)), clientKey, nonceSalt, use, ...(closing ? { closeCompromise: true } : {}),
        })), `${person.label} signing in`);
        return { kind: 'session', bearer: (created.bearer as { reveal(): string }).reveal(), clientKey: await sdk.exportClientKey(clientKey), use, until: Date.parse(String(created.expiresAt)) };
    }

    /** A person's session, made at its first use, and again before it ends. */
    async session(person: Person, use: 'data' | 'admin'): Promise<Held> {
        const name = `${person.label} ${use}`;
        const known = this.#sessions.get(name);
        if (known !== undefined && (await known).until - this.clock.now() > RENEWED_BEFORE_MS) return known;
        const made = this.#sessions.get(name) === known ? this.signIn(person, use) : this.#sessions.get(name)!;
        this.#sessions.set(name, made);
        return made;
    }

    /** A new session of a person's kept for the next commands, and whether the one kept is still within its hour, with a call's time to spare. */
    async keepSession(person: Person): Promise<void> { this.kept.keepSession(await this.signIn(person, 'data')); }
    get sessionHolds(): boolean { return this.kept.session.until - this.clock.now() > RENEWED_BEFORE_MS; }

    /** What the grant functions of the rehearsal take of an installation: its requests, its issuer and its clock. */
    get #installed(): Installed { return this.#carried as unknown as Installed; }
    get #settings(): RehearsalSettings { return this.#host as unknown as RehearsalSettings; }

    /** The MCP host's sign-in: a person's approval at the authorization server, the grant kept. */
    async hostSignsIn(person: Person): Promise<void> {
        this.kept.keepGrant(await hostAuthorized(this.#installed, this.#halt, this.#settings, person, new Reached()));
    }

    /** The host's grant, renewed where it ends soon: by one call at a time, since a refresh token sent twice closes the sign-in. */
    async #granted(): Promise<HostToken> {
        await this.#renewing;
        const held = this.kept.grant<HostToken>();
        if (held.endsAt - this.clock.now() > RENEWED_BEFORE_MS) return held;
        await this.#renew();
        return this.kept.grant<HostToken>();
    }

    /** The grant's next refresh token kept before its bearer is used: the one before opens nothing more. */
    #renew(): Promise<void> {
        const before = this.#renewing;
        this.#renewing = before.then(async () => { this.kept.keepGrant(await hostRenewed(this.#installed, this.#halt, this.#settings, this.kept.grant<HostToken>())); });
        const renewed = this.#renewing;
        this.#renewing = renewed.catch(() => {});
        return renewed;
    }

    /** The host's sign-in renewed now, whatever is left of its bearer: what shows that it still holds, or the endpoint's refusal. */
    async renewed(): Promise<Called> {
        try {
            await this.#renew();
            return { value: { renewed: true }, refused: null };
        } catch (error) {
            return { value: null, refused: { code: (error as Error).message } };
        }
    }

    /** A tool of the hosted MCP's, on the host's grant. */
    tool(name: string, args: Json): Promise<Called> { return new HostedMcpDoor(this.#installed, this.#halt, new Reached(), () => this.#granted()).tool(name, args) as Promise<Called>; }

    /** Whether the operator's reader of the audits is given, and a project's audits as it prints them, a JSON object a line. */
    get audited(): boolean { return this.#carried.audits !== null; }
    async audits(projectId: string): Promise<readonly Json[]> {
        const printed = (await this.#carried.audits?.(projectId)) ?? '';
        return printed.split('\n').filter((line) => line.trim() !== '').map((line) => asJson(JSON.parse(line)));
    }
}

/** The client document an MCP host of the program's serves, its id the address it is served at. */
export const clientDocument = (address: string): Json => ({ client_id: address, client_name: 'GenesysBrain rehearsal', redirect_uris: [APP_REDIRECT_URI] });
