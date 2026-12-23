// The block of the server's guide that keeps Kubernetes's node ports from the outside (deploy/README.md, section 2): its rules read against
// what comes to such a port, a first packet or an answer; and the block run as it stands on hosts of the lesson's, whose `iptables` keeps a
// list of rules and whose `systemctl` holds the service as systemd does: its file as it was last loaded, and nothing done to start one that
// is active. What the real ones do of it is seen on a server alone.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

/** The rules of 1.0.0's guide, and its block, which stops nothing before it writes the service's file. */
const olderRule = (protocol: string, op = '-I'): string => `/usr/sbin/iptables -t raw ${op} PREROUTING -i $IF -p ${protocol} --dport 30000:32767 -j DROP`;
const OLDER = `IF=$(ip route show default | awk '{print $5; exit}')
cat > /etc/systemd/system/genesysbrain-node-ports.service <<UNIT
[Service]
${['tcp', 'udp'].map((protocol) => `ExecStart=${olderRule(protocol)}`).join('\n')}
${['tcp', 'udp'].map((protocol) => `ExecStop=${olderRule(protocol, '-D')}`).join('\n')}
UNIT
systemctl daemon-reload && systemctl enable --now genesysbrain-node-ports.service
`;

/** A host with no rule and no service: a block typed on it, its default route on `interface`, and the rules it has then, the last made first. */
function host(t: TestContext): (block: string, interfaceName: string) => readonly string[] {
    const dir = mkdtempSync(join(tmpdir(), 'node-ports-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    mkdirSync(join(dir, 'units'));
    writeFileSync(join(dir, 'rules'), '');
    const program = (name: string, text: string) => writeFileSync(join(dir, name), `#!/bin/sh\ncd "$LESSON_DIR" || exit 1\n${text}`, { mode: 0o755 });
    program('ip', 'echo "default via 192.0.2.1 dev $LESSON_INTERFACE proto dhcp metric 100"\n');
    program('iptables', `op=$3; rule="/usr/sbin/iptables -t $2 -I"; shift 3; rule="$rule $*"
case $op in
-I) { echo "$rule"; cat rules; } > next ;;
-D) awk -v rule="$rule" '!gone && $0 == rule { gone = 1; next } { print } END { exit !gone }' rules > next || { echo 'iptables: Bad rule' >&2; exit 1; } ;;
esac
mv next rules
`);
    // One command of a service that fails ends its start, or its stop; the service is active no more either way.
    program('systemctl', `each() { sed -n "s@^$1=/usr/sbin/iptables @@p" loaded > lines; while read -r line; do iptables $line || return 1; done < lines; }
case "$*" in
'stop genesysbrain-node-ports.service') [ ! -e active ] || { rm active; each ExecStop; } ;;
daemon-reload) cp units/genesysbrain-node-ports.service loaded ;;
'enable --now genesysbrain-node-ports.service') [ -e active ] || { each ExecStart && : > active; } ;;
*) echo "not of the lesson's: systemctl $*" >&2; exit 1 ;;
esac
`);
    return (block, interfaceName) => {
        const run = spawnSync('sh', ['-c', block.replaceAll('/etc/systemd/system/', '"$LESSON_DIR"/units/')], {
            encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env['PATH'] ?? ''}`, LESSON_DIR: dir, LESSON_INTERFACE: interfaceName },
        });
        assert.deepEqual([run.status, run.stderr], [0, '']);
        return readFileSync(join(dir, 'rules'), 'utf8').split('\n').slice(0, -1);
    };
}

// @lesson -- red with a service started where it is active already, which does nothing, or stopped once its file is another, whose stop no
// longer names the rules it made: the host keeps the older rules, and loses the answers they drop.
test('@lesson typed on a host that has the service, 1.0.0\'s or its own, the block leaves its own rules there, each once, and no other', (t) => {
    const on = (rules: readonly string[], interfaceName: string): readonly string[] => rules.map((rule) => rule.replace('$IF', interfaceName)).reverse();
    const own = rulesOf('ExecStart').map((rule) => `/usr/sbin/iptables ${rule}`);
    const older = host(t);
    assert.deepEqual(older(OLDER, 'ens5'), on([olderRule('tcp'), olderRule('udp')], 'ens5'), 'the control: 1.0.0\'s rules are there');
    assert.deepEqual(older(BLOCK, 'ens5'), on(own, 'ens5'));
    assert.deepEqual(older(BLOCK, 'ens5'), on(own, 'ens5'));
    const fresh = host(t);
    assert.deepEqual(fresh(BLOCK, 'ens5'), on(own, 'ens5'));
    assert.deepEqual(fresh(BLOCK, 'ens6'), on(own, 'ens6'), 'the default route on another interface since');
});
