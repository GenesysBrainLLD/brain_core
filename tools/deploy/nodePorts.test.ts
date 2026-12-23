// The block of the server's guide that keeps Kubernetes's node ports from the outside (deploy/README.md, section 2): its rules read against
// what comes to such a port, a first packet or an answer; and its lines read one after another on hosts of the lesson's, as a shell, systemd
// and iptables take them: a service is stopped by its file as it was last loaded, and one that is active is not started again. No program is
// run: what the real ones do of it is seen on a server alone.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guideBlock } from './testing/guide.ts';

const BLOCK = guideBlock('genesysbrain-node-ports.service');
const rulesOf = (kind: 'ExecStart' | 'ExecStop'): readonly string[] => [...BLOCK.matchAll(new RegExp(`^${kind}=/usr/sbin/iptables (.+)$`, 'gm'))].map(([, rule]) => rule!);

/** What comes in on the external interface for a port of the host's, as a rule may ask of it. */
type Packet = { readonly protocol: 'tcp' | 'udp'; readonly port: number; readonly syn: boolean; readonly state: 'NEW' | 'ESTABLISHED' };

/** Whether a rule drops a packet; one that asks what the lesson does not read fails it. */
function drops(rule: string, packet: Packet): boolean {
    const [, table, asks] = /^-t (\w+) -I PREROUTING -i \$IF (.+) -j DROP$/.exec(rule) ?? assert.fail(`a rule of another form: ${rule}`);
    assert.ok(table === 'raw' || table === 'mangle', `read once Kubernetes has taken the port, in its nat table: ${rule}`);
    const words = asks!.split(' ');
    let all = true;
    while (words.length > 0) {
        const [name, value = ''] = words.splice(0, words[0] === '--syn' ? 1 : 2);
        const [from = NaN, to = from] = value.split(':').map(Number);
        if (name === '-p') all &&= value === packet.protocol;
        else if (name === '--dport') all &&= packet.port >= from && packet.port <= to;
        // The connection a packet belongs to is looked for after the raw table, and before the mangle one.
        else if (name === '--ctstate') all &&= table === 'mangle' && value.split(',').includes(packet.state);
        else if (name === '--syn') all &&= packet.syn;
        else assert.equal(`${name} ${value}`, '-m conntrack', `a match the lesson does not read: ${rule}`);
    }
    return all;
}

// @lesson -- red with a rule that drops whatever comes to a node port, or to one over UDP: the host sends what the pods ask of the outside
// from such ports too, and the answers are lost.
test('@lesson the rules drop what opens something on a node port from outside, over TCP and over UDP, and nothing that answers a pod; and the service takes away those it made', () => {
    const [starts, stops] = [rulesOf('ExecStart'), rulesOf('ExecStop')];
    assert.deepEqual(stops, starts.map((rule) => rule.replace(' -I ', ' -D ')));
    const dropped = (packet: Packet): boolean => starts.some((rule) => drops(rule, packet));
    for (const protocol of ['tcp', 'udp'] as const) {
        for (const port of [30_000, 32_767]) {
            assert.equal(dropped({ protocol, port, syn: protocol === 'tcp', state: 'NEW' }), true, `${protocol} ${port}: a first packet`);
            assert.equal(dropped({ protocol, port, syn: false, state: 'ESTABLISHED' }), false, `${protocol} ${port}: an answer`);
        }
    }
});

/** A host: its rules, the last made first; and the service, its file on the disk, that file as systemd last loaded it, and whether it is active. */
type Host = { readonly rules: string[]; file: string | null; loaded: string; active: boolean };

/** The service's commands of one kind, in their order; the first that fails, a rule taken away that is not there, is the last. */
function run({ rules, loaded }: Host, kind: 'ExecStart' | 'ExecStop'): void {
    for (const [, table, op, rule] of loaded.matchAll(new RegExp(`^${kind}=/usr/sbin/iptables (-t \\w+) -([ID]) (.+)$`, 'gm'))) {
        if (op === 'I') { rules.unshift(`${table} ${rule}`); continue; }
        const at = rules.indexOf(`${table} ${rule}`);
        if (at < 0) return;
        rules.splice(at, 1);
    }
}
const stopped = (host: Host): void => { if (host.active) { host.active = false; run(host, 'ExecStop'); } };
const reloadedAndStarted = (host: Host): void => { host.loaded = host.file ?? ''; if (!host.active) { run(host, 'ExecStart'); host.active = true; } };

const FILE = '/etc/systemd/system/genesysbrain-node-ports.service';
/** The block typed on a host whose default route is on `on`: the rules it has then. A line of a form the lesson does not read fails it. */
function typed(host: Host, on: string): readonly string[] {
    const lines = BLOCK.trimEnd().split('\n');
    while (lines.length > 0) {
        const line = lines.shift()!;
        if (line === "IF=$(ip route show default | awk '{print $5; exit}')") continue;
        if (line === `cat > ${FILE} <<UNIT`) host.file = lines.splice(0, lines.indexOf('UNIT') + 1).slice(0, -1).join('\n').replaceAll('$IF', on);
        else if (/^\[ ! -e (\S+) \] \|\| \w+ stop genesysbrain-node-ports\.service$/.exec(line)?.[1] === FILE) { if (host.file !== null) stopped(host); }
        else if (/^\w+ daemon-reload && \w+ enable --now genesysbrain-node-ports\.service$/.test(line)) reloadedAndStarted(host);
        else assert.fail(`a line the lesson does not read: ${line}`);
    }
    return host.rules;
}

/** The service's file that 1.0.0's guide writes: rules that drop whatever comes to a node port. */
const olderRule = (protocol: string, op = '-I'): string => `/usr/sbin/iptables -t raw ${op} PREROUTING -i ens5 -p ${protocol} --dport 30000:32767 -j DROP`;
const OLDER = ['tcp', 'udp'].flatMap((protocol) => [`ExecStart=${olderRule(protocol)}`, `ExecStop=${olderRule(protocol, '-D')}`]).join('\n');

// @lesson -- red with a service started where it is active already, which does nothing, or stopped once its file is another, whose stop no
// longer names the rules it made: the host keeps the older rules, and loses the answers they drop.
test('@lesson typed on a host that has the service, 1.0.0\'s or its own, the block leaves its own rules there, each once, and no other', () => {
    const own = (on: string): readonly string[] => rulesOf('ExecStart').map((rule) => rule.replace(' -I ', ' ').replace('$IF', on)).reverse();
    const older: Host = { rules: [], file: OLDER, loaded: '', active: false };
    reloadedAndStarted(older);
    assert.deepEqual(older.rules, ['udp', 'tcp'].map((protocol) => `-t raw PREROUTING -i ens5 -p ${protocol} --dport 30000:32767 -j DROP`), 'the control: 1.0.0\'s rules are there');
    assert.deepEqual(typed(older, 'ens5'), own('ens5'));
    assert.deepEqual(typed(older, 'ens5'), own('ens5'));
    const fresh: Host = { rules: [], file: null, loaded: '', active: false };
    assert.deepEqual(typed(fresh, 'ens5'), own('ens5'));
    assert.deepEqual(typed(fresh, 'ens6'), own('ens6'), 'the default route on another interface since');
});
