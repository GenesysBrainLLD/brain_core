// A client's redirect as the authorization endpoint reads it (redirects.ts): matched exactly, a loopback one on any port; held to the
// form a row holds; of the class 'https' on the client id's own origin, or 'loopback' on 127.0.0.1, [::1] or localhost, warned;
// refused otherwise -- an HTTPS redirect on another host among them --; and the hosted MCP's resource compared as MCP asks.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OAUTH_REDIRECT_URI_MAX } from '../schema/index.ts';
import { readRedirect, sameResource } from './redirects.ts';

const CLIENT = 'https://mcp-host.suite.example/client.json';

test('an HTTPS redirect on the client id\'s origin is matched exactly and of the class https; on another host, refused even when registered', () => {
    const registered = ['https://mcp-host.suite.example/callback', 'https://other-host.suite.example/callback', 'https://mcp-host.suite.example:8443/callback'];
    assert.deepEqual(readRedirect('https://mcp-host.suite.example/callback', CLIENT, registered), { ok: true, redirectClass: 'https', host: 'mcp-host.suite.example', localhost: false });
    assert.deepEqual(readRedirect('https://other-host.suite.example/callback', CLIENT, registered), { ok: false, reason: 'redirect_unsafe' }, 'another host');
    assert.deepEqual(readRedirect('https://mcp-host.suite.example:8443/callback', CLIENT, registered), { ok: false, reason: 'redirect_unsafe' }, 'another port: another origin');
    for (const unregistered of ['https://mcp-host.suite.example/callback/', 'https://mcp-host.suite.example/Callback', 'https://mcp-host.suite.example/callback?x=1', 'https://MCP-HOST.suite.example/callback']) {
        assert.deepEqual(readRedirect(unregistered, CLIENT, registered), { ok: false, reason: 'redirect_not_registered' }, unregistered);
    }
});

test('a loopback redirect is matched on any port, and nothing else of it may differ; localhost accepted and warned, [::1] accepted', () => {
    const registered = ['http://127.0.0.1/callback', 'http://[::1]:1234/callback', 'http://localhost/callback'];
    for (const port of ['', ':1', ':5678', ':65535']) {
        assert.deepEqual(readRedirect(`http://127.0.0.1${port}/callback`, CLIENT, registered), { ok: true, redirectClass: 'loopback', host: '127.0.0.1', localhost: false }, port);
    }
    assert.deepEqual(readRedirect('http://[::1]:9999/callback', CLIENT, registered), { ok: true, redirectClass: 'loopback', host: '[::1]', localhost: false });
    assert.deepEqual(readRedirect('http://localhost:4321/callback', CLIENT, registered), { ok: true, redirectClass: 'loopback', host: 'localhost', localhost: true });
    for (const other of ['http://127.0.0.1:5678/other', 'http://127.0.0.1:5678/callback?x=1', 'http://127.0.0.2:5678/callback', 'https://127.0.0.1:5678/callback', 'http://[::1]:9999/Callback']) {
        assert.equal(readRedirect(other, CLIENT, registered).ok, false, other);
    }
});

test('no other scheme and no other http redirect is of a class: refused even when registered', () => {
    const registered = ['http://mcp-host.suite.example/callback', 'com.example.app:/callback', 'http://192.168.1.2/callback'];
    for (const redirect of registered) assert.deepEqual(readRedirect(redirect, CLIENT, registered), { ok: false, reason: 'redirect_unsafe' }, redirect);
});

// @lesson -- red with the endpoint matching the string its client's document registers and classing the URL a parser reads from it,
// `HTTPS://` an https one, a space escaped and a tab dropped on a loopback one: the table holds the string, to its own form, so its
// CHECK refuses the row, 23514, and the authorization answers 500.
test('@lesson a redirect outside the form a row holds is unsafe, registered byte for byte or matched on its port: the scheme in another case, each character outside printable ASCII, past its length; beside the honest https and loopback ones', () => {
    const unsafe = (presented: string, registered = presented) => {
        assert.deepEqual(readRedirect(presented, CLIENT, [registered]), { ok: false, reason: 'redirect_unsafe' }, JSON.stringify(presented));
    };
    for (const redirect of ['HTTPS://mcp-host.suite.example/callback', 'Https://mcp-host.suite.example/callback', 'Http://127.0.0.1/callback', 'HTTP://127.0.0.1/callback']) unsafe(redirect);
    unsafe('http://127.0.0.1:5678/c b', 'http://127.0.0.1/c b');
    // Every character outside [!-~] -- the C0 controls and the space, DEL, a C1 control, past ASCII --, in an https redirect and a loopback one.
    const outside = [...Array.from({ length: 0x21 }, (_, code) => String.fromCharCode(code)), '\u007f', '\u0085', '\u00a0', '\u2028', '\u4e2d'];
    for (const character of outside) {
        unsafe(`https://mcp-host.suite.example/call${character}back`);
        unsafe(`http://127.0.0.1/call${character}back`);
    }
    const origin = 'https://mcp-host.suite.example/';
    const longest = `${origin}${'p'.repeat(OAUTH_REDIRECT_URI_MAX - origin.length)}`;
    assert.deepEqual(readRedirect(longest, CLIENT, [longest]), { ok: true, redirectClass: 'https', host: 'mcp-host.suite.example', localhost: false }, 'the control: at its length');
    unsafe(`${longest}p`);
    assert.deepEqual(readRedirect('https://mcp-host.suite.example/callback', CLIENT, ['https://mcp-host.suite.example/callback']),
        { ok: true, redirectClass: 'https', host: 'mcp-host.suite.example', localhost: false }, 'the control: the honest https one');
    assert.deepEqual(readRedirect('http://127.0.0.1:5678/callback', CLIENT, ['http://127.0.0.1/callback']),
        { ok: true, redirectClass: 'loopback', host: '127.0.0.1', localhost: false }, 'the control: the honest loopback one, on its port');
});

test("the resource: its scheme and its host compared in lower case, every other byte exactly", () => {
    const configured = 'https://edge.suite.example/mcp';
    for (const same of [configured, 'HTTPS://EDGE.SUITE.EXAMPLE/mcp', 'https://Edge.Suite.Example/mcp']) assert.equal(sameResource(same, configured), true, same);
    for (const other of ['https://edge.suite.example/MCP', 'https://edge.suite.example/mcp/', 'https://edge.suite.example:443/mcp', 'https://edge.suite.example/mcp?x', 'http://edge.suite.example/mcp', 'https://other.suite.example/mcp', 'mcp']) {
        assert.equal(sameResource(other, configured), false, other);
    }
});
