// The fetch of a client's metadata document (clientMetadata.ts), against an HTTPS server of a TEST authority on the loopback
// (testing/metadataServer.ts), each name resolved by the suite: the document fetched from an address checked, and the connection
// made to that address; refused for every class of address the probe found (one among several enough), past 5 KB, past its time,
// on a redirect, never following a URL the document holds; and the client id and the document held to their rules -- each
// refusal beside the fetch that passes.

import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createMetadataFetch, CIMD_FETCH_MS, CIMD_MAX_BYTES, clientIdProblem, type MetadataFetch } from './clientMetadata.ts';
import { clientDocument, GLOBAL_ADDRESS, HOST, metadataWorld, type MetadataWorld } from './testing/metadataServer.ts';

/** A timer the suite fires: armed by the fetch, fired when the suite says, never by a clock. */
function manualTimer() {
    const armed = new Map<number, { readonly ms: number; readonly fire: () => void }>();
    let next = 0;
    let waiting: Array<() => void> = [];
    return {
        timer: (ms: number, fire: () => void) => {
            const id = next++;
            armed.set(id, { ms, fire });
            for (const resolve of waiting.splice(0)) resolve();
            return () => { armed.delete(id); };
        },
        fire: () => { const due = [...armed.values()]; armed.clear(); for (const t of due) t.fire(); return due.map((t) => t.ms); },
        armed: () => armed.size,
        whenArmed: () => new Promise<void>((resolve) => { if (armed.size > 0) resolve(); else waiting.push(resolve); }),
    };
}

let world: MetadataWorld;
let clock: ReturnType<typeof manualTimer>;
let fetchMetadata: MetadataFetch;
before(async () => { world = await metadataWorld(); });
after(async () => { await world?.close(); });
beforeEach(() => {
    world.paths.clear();
    world.asked.length = 0;
    world.connectedTo.length = 0;
    world.resolved.length = 0;
    world.names.set(HOST, [GLOBAL_ADDRESS]);
    clock = manualTimer();
    fetchMetadata = createMetadataFetch({ resolver: world.resolver, connector: world.connector, timer: clock.timer });
});

const CLIENT_ID = `https://${HOST}/client.json`;
const REDIRECT = `https://${HOST}/callback`;

test('the document is fetched from an address checked, the connection made to that address, the name resolved once: its id, its name, its redirects', async () => {
    world.paths.set('/client.json', { document: clientDocument(CLIENT_ID, [REDIRECT, 'http://127.0.0.1/callback']) });
    assert.deepEqual(await fetchMetadata(CLIENT_ID), { ok: true, metadata: { clientId: CLIENT_ID, clientName: 'TEST host', redirectUris: [REDIRECT, 'http://127.0.0.1/callback'] } });
    assert.deepEqual([world.resolved, world.connectedTo, world.asked], [[HOST], [GLOBAL_ADDRESS], ['/client.json']]);
    assert.equal(clock.armed(), 0, 'the bound disarmed once the document is read');
});

/** The probe's classes, a sample each (addresses.test.ts, PROBE), and IPv4's private, multicast and documentation blocks. */
const REFUSED = ['0.0.0.0', '127.0.0.1', '::1', '::ffff:127.0.0.1', '::ffff:169.254.169.254', '::127.0.0.1', '64:ff9b::7f00:1', '64:ff9b:1::a9fe:a9fe',
    '2002:a9fe:a9fe::1', '2001:0:4136:e378:8000:63bf:3fff:fdd2', '100::1', '198.18.0.1', '192.0.0.170', '240.0.0.1', '255.255.255.255', '::', '169.254.169.254',
    '100.64.0.1', 'fd00::1', 'fe80::1', '10.0.0.1', '192.168.1.1', '172.16.0.1', '224.0.0.1', '192.0.2.1'];

test('a name that resolves to an address no fetch may reach is refused, alone or one among the global ones, IPv6 or mapped; nothing is connected to', async () => {
    world.paths.set('/client.json', { document: clientDocument(CLIENT_ID, [REDIRECT]) });
    for (const bad of REFUSED) {
        for (const addresses of [[bad], [GLOBAL_ADDRESS, bad], [bad, GLOBAL_ADDRESS]]) {
            world.names.set(HOST, addresses);
            assert.deepEqual(await fetchMetadata(CLIENT_ID), { ok: false, reason: 'cimd_address_refused' }, JSON.stringify(addresses));
        }
    }
    assert.deepEqual(world.connectedTo, [], 'no connection to any of them');
    world.names.set(HOST, [GLOBAL_ADDRESS, '2606:4700:4700::1111']);
    assert.equal((await fetchMetadata(CLIENT_ID)).ok, true, 'the control: two global addresses');
    world.names.set(HOST, []);
    assert.deepEqual(await fetchMetadata(CLIENT_ID), { ok: false, reason: 'cimd_unresolved' });
    // An address written as the client id's host is checked as a resolved one, and resolves nothing.
    world.resolved.length = 0;
    assert.deepEqual(await fetchMetadata('https://127.0.0.1/client.json'), { ok: false, reason: 'cimd_address_refused' });
    assert.deepEqual(await fetchMetadata('https://[::ffff:7f00:1]/client.json'), { ok: false, reason: 'cimd_address_refused' });
    assert.deepEqual(world.resolved, []);
});

test('no redirect is followed, and no URL the document holds: its key set, its logo, its pages are never asked', async () => {
    world.paths.set('/client.json', { answer: (response) => { response.writeHead(302, { location: '/elsewhere.json' }); response.end(); } });
    world.paths.set('/elsewhere.json', { document: clientDocument(CLIENT_ID, [REDIRECT]) });
    assert.deepEqual(await fetchMetadata(CLIENT_ID), { ok: false, reason: 'cimd_redirect' });
    assert.deepEqual(world.asked, ['/client.json'], 'the redirect not followed');
    world.asked.length = 0;
    world.paths.set('/client.json', { document: clientDocument(CLIENT_ID, [REDIRECT], {
        jwks_uri: `https://${HOST}/jwks.json`, logo_uri: `https://${HOST}/logo.png`, client_uri: `https://${HOST}/`, policy_uri: `https://${HOST}/policy`, tos_uri: `https://${HOST}/tos`,
    }) });
    assert.equal((await fetchMetadata(CLIENT_ID)).ok, true);
    assert.deepEqual(world.asked, ['/client.json'], 'no nested URL asked');
});

test('past 5 KB the document is refused, declared or streamed; at 5 KB it is read', async () => {
    const padded = (bytes: number) => {
        const document = clientDocument(CLIENT_ID, [REDIRECT], { padding: '' });
        const base = Buffer.byteLength(JSON.stringify(document));
        return { ...document, padding: 'p'.repeat(bytes - base) };
    };
    world.paths.set('/client.json', { document: padded(CIMD_MAX_BYTES) });
    assert.equal((await fetchMetadata(CLIENT_ID)).ok, true, 'the control: 5 KB exactly');
    world.paths.set('/client.json', { document: padded(CIMD_MAX_BYTES + 1) });
    assert.deepEqual(await fetchMetadata(CLIENT_ID), { ok: false, reason: 'cimd_too_large' }, 'declared past it');
    world.paths.set('/client.json', { answer: (response) => {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.write(`{"client_id":"${CLIENT_ID}","padding":"`);
        response.end(`${'p'.repeat(CIMD_MAX_BYTES)}"}`);
    } });
    assert.deepEqual(await fetchMetadata(CLIENT_ID), { ok: false, reason: 'cimd_too_large' }, 'streamed past it, no length declared');
});

test('past its time the fetch is refused: the server holds its answer, the suite fires the bound, 5 s, and the fetch ends with nothing read', async () => {
    let held!: () => void;
    const reached = new Promise<void>((resolve) => { held = resolve; });
    world.paths.set('/client.json', { answer: () => { held(); } });
    const pending = fetchMetadata(CLIENT_ID);
    await reached;
    assert.deepEqual(clock.fire(), [CIMD_FETCH_MS]);
    assert.deepEqual(await pending, { ok: false, reason: 'cimd_timeout' });
    // The bound covers the resolution as well: a resolver that never answers is refused the same way.
    const stuck = createMetadataFetch({ resolver: () => new Promise(() => {}), connector: world.connector, timer: clock.timer });
    const waiting = stuck(CLIENT_ID);
    await clock.whenArmed();
    clock.fire();
    assert.deepEqual(await waiting, { ok: false, reason: 'cimd_timeout' });
});

test('the answer must be a 200 of JSON whose client_id is the one fetched, with a name and redirects, of a public client; the name with no control character, C0 or C1', async () => {
    const cases: Array<[string, Parameters<MetadataWorld['paths']['set']>[1], string]> = [
        ['a 404', { answer: (r) => { r.writeHead(404, { 'content-type': 'application/json' }); r.end('{}'); } }, 'cimd_status'],
        ['HTML', { answer: (r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end('<html></html>'); } }, 'cimd_media_type'],
        ['no JSON', { answer: (r) => { r.writeHead(200, { 'content-type': 'application/json' }); r.end('{not json'); } }, 'cimd_malformed'],
        ['an array', { document: [CLIENT_ID] }, 'cimd_malformed'],
        ['another client id', { document: clientDocument(`${CLIENT_ID}?x`, [REDIRECT]) }, 'cimd_client_id_mismatch'],
        ['the client id in capitals', { document: clientDocument(CLIENT_ID.toUpperCase(), [REDIRECT]) }, 'cimd_client_id_mismatch'],
        ['no redirect', { document: clientDocument(CLIENT_ID, []) }, 'cimd_document_invalid'],
        ['no name', { document: { client_id: CLIENT_ID, redirect_uris: [REDIRECT] } }, 'cimd_document_invalid'],
        ['a C0 control in the name', { document: clientDocument(CLIENT_ID, [REDIRECT], { client_name: 'TEST\u0007host' }) }, 'cimd_document_invalid'],
        ['a C1 control in the name', { document: clientDocument(CLIENT_ID, [REDIRECT], { client_name: 'TEST\u0085host' }) }, 'cimd_document_invalid'],
        ['a secret', { document: clientDocument(CLIENT_ID, [REDIRECT], { client_secret: 'TEST-secret' }) }, 'cimd_document_invalid'],
        ['a confidential method', { document: clientDocument(CLIENT_ID, [REDIRECT], { token_endpoint_auth_method: 'client_secret_basic' }) }, 'cimd_document_invalid'],
    ];
    for (const [name, served, reason] of cases) {
        world.paths.set('/client.json', served);
        assert.deepEqual(await fetchMetadata(CLIENT_ID), { ok: false, reason }, name);
    }
    world.paths.set('/client.json', { document: clientDocument(CLIENT_ID, [REDIRECT]) });
    assert.equal((await fetchMetadata(CLIENT_ID)).ok, true, 'the control');
});

test('a client id is an https URL as the draft has one, written as a URL writes it: refused otherwise, before any name is resolved', async () => {
    for (const wrong of [`http://${HOST}/client.json`, `https://user@${HOST}/client.json`, `https://${HOST}/client.json#f`, `https://${HOST}/client.json?q=1`,
        `https://${HOST}`, `https://${HOST}/`, `https://${HOST.toUpperCase()}/client.json`, `https://${HOST}:443/client.json`, `https://${HOST}/a/../client.json`,
        `https://${HOST}/%2e/client.json`, `https://${HOST}/client json`, `https://${HOST}/${'x'.repeat(2048)}`]) {
        assert.notEqual(clientIdProblem(wrong), null, wrong);
        assert.deepEqual(await fetchMetadata(wrong), { ok: false, reason: 'cimd_client_id_invalid' }, wrong);
    }
    assert.deepEqual(world.resolved, []);
    assert.equal(clientIdProblem(`https://${HOST}:8443/clients/one.json`), null, 'the control: a port and a path');
});
