// An installation of which a lesson gives the parts its subject uses, every other one a failure of the lesson that asks it: what the doors,
// the sign-ins, the clean-up and the run are held to one part at a time. The whole installation in memory is testing/world.ts.

import { Halt } from '../counting.ts';
import type { Installed } from '../doors.ts';
import type { Issuer, Person } from '../issuer.ts';

const unasked = (part: string) => (): never => { throw new Error(`the lesson gave no ${part}`); };

/** A clock a wait turns at once. */
export function turning(from = 0): { readonly at: { ms: number }; readonly clock: Installed['clock'] } {
    const at = { ms: from };
    return { at, clock: { now: () => at.ms, sleep: async (ms) => { at.ms += ms; } } };
}

export type Parts = Partial<Omit<Installed, 'issuer' | 'keychain'>> & { readonly issuer?: Partial<Issuer>; readonly keychain?: Partial<Installed['keychain']> };

export const bare = (parts: Parts): Installed => ({
    gb: unasked('CLI'), mcp: unasked('local MCP'), python: unasked('Python door'), client: unasked('SDK client'), https: unasked('HTTPS'), audits: unasked('audit reader'), clock: turning().clock,
    ...parts,
    issuer: {
        found: unasked('person found'), make: unasked('person made'), renewed: unasked('password renewed'), remove: unasked('person removed'), signedIn: unasked('sign-in'), idToken: unasked('ID token'), ...parts.issuer,
    },
    keychain: { made: unasked('keychain made'), session: unasked('keychain read'), gone: unasked('keychain deleted'), ...parts.keychain },
});

export const person = (label: string, folder = '/TEST'): Person => ({ label, username: `rehearsal-TEST-${label}`, subject: `TEST-${label}`, file: `${folder}/${label}.person.json` });

/** A project, and a sign-in of the CLI's, each printed as its command declares it. */
export const projectOf = (projectId: string) => ({
    projectId, name: 'TEST', role: 'owner', status: 'active', ownerId: 'TEST-owner', administrators: [], recordExtraction: true, masking: { version: 1, off: [] }, createdAt: '2026-12-17T10:00:00.000Z',
});
export const signedInAt = (location: string, over: object = {}) => ({ expiresAt: '2026-12-17T22:00:00.000Z', use: 'data', stored: { kind: 'file-0600', location }, ...over });

/** A halt already stopped, for what must do nothing under one. */
export function halted(why = 'TEST stopped'): Halt {
    const halt = new Halt();
    halt.stop(why);
    return halt;
}
