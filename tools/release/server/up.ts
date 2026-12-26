// `./tools/server-check up <folder>` and its opposite, `away`: what `make` made, applied to the cluster of a host of the check's own, and
// taken from it at the end with the installation that was checked. `up` ends only once what it brought answers by its names: the issuer's, the
// models' and the MCP host's, over https from the host, each in the cluster's DNS too. Run again it goes on from what stands.
// Neither touches what is somebody's: an installation, a namespace or names in the cluster's DNS that have not the check's label stop `up`
// before it applies anything, and `away` leaves them, saying so. On the host itself they write one file, its names (/etc/hosts), and there
// the lines that end in the check's mark alone.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Stopped, kubectl, objectOf, whose } from './cluster.ts';
import { CLIENT_ADDRESS, DNS_CONFIG, HOST_ADDRESS, INSTALLATION, LABEL, NAMES, NAMESPACE, partsOf } from './names.ts';
import { whyNot } from './outside.ts';

/**
 * What a command asks beside the cluster's API: an https address, as any client of the host's, and whether one answers, on a connection of its
 * own; a name, of one DNS server; the host's file of names; and a wait.
 */
export type Host = {
    get(url: string): Promise<{ readonly status: number; readonly body: unknown }>;
    ask(url: string): Promise<string | null>;
    resolve(server: string, name: string): Promise<readonly string[]>;
    readonly names: string;
    pause(ms: number): Promise<void>;
};
type Say = (line: string) => void;

/** How a line of the check's in the host's file of names ends. */
const MARK = '# server-check';
/** How many times, a second apart, `up` asks a name before it stops, since a DNS just started again answers at once or after some seconds, and
 * `away` looks for a volume that is going before it says that it is left. */
const TRIES = 60;

/** The host's file of names with the check's lines those of `addresses` and every other line as it was. */
export function named(text: string, addresses: Readonly<Record<string, string>>): string {
    const others = text.split('\n').filter((line) => !line.endsWith(MARK)).join('\n');
    return `${others}${others === '' || others.endsWith('\n') ? '' : '\n'}${Object.entries(addresses).map(([name, address]) => `${address} ${name} ${MARK}\n`).join('')}`;
}

/** The file of names written where that changes it: whether it did. */
function writeNames(file: string, addresses: Readonly<Record<string, string>>): boolean {
    const before = readFileSync(file, 'utf8');
    const after = named(before, addresses);
    if (after === before) return false;
    try {
        writeFileSync(file, after);
        return true;
    } catch (error) {
        throw new Stopped(`${file} cannot be written: ${(error as Error).message}`, 'run this as root, on the host of the cluster');
    }
}

/** Asked until it says nothing is wrong; what is still wrong at the end stops the command. */
async function until(what: string, wrong: () => Promise<string | null>, host: Host, next: string): Promise<void> {
    let last: string | null = null;
    for (let tried = 0; tried < TRIES; tried += 1) {
        last = await wrong().catch(whyNot);
        if (last === null) return;
        await host.pause(1000);
    }
    throw new Stopped(`${what}: ${last}`, next);
}

/** The address of a Service of the cluster's. */
const addressOf = (name: string, namespace: string): string => String(objectOf('service', name, namespace)?.spec?.clusterIP);

/** CoreDNS started again, so that it reads the check's names, or no longer does. */
function dnsAgain(): void {
    const next = 'read why: kubectl -n kube-system logs deployment/coredns';
    kubectl(['--namespace', 'kube-system', 'rollout', 'restart', 'deployment/coredns'], next);
    kubectl(['--namespace', 'kube-system', 'rollout', 'status', 'deployment/coredns', '--timeout=300s'], next);
}

export async function up(folder: string, host: Host, say: Say): Promise<void> {
    const { cluster, settings } = partsOf(folder);
    if (!existsSync(cluster)) throw new Stopped(`${cluster} is not there`, `make it: ./tools/server-check make ${folder}`);
    if (whose('namespace', INSTALLATION) === 'somebody') throw new Stopped(`an installation stands on this cluster, in ${INSTALLATION}, and is not the check's`, 'take a host that is the check\'s alone: the installation under check has the same namespace');
    if (whose('namespace', NAMESPACE) === 'somebody') throw new Stopped(`a namespace ${NAMESPACE} stands on this cluster, and is not the check's`, 'take a host that is the check\'s alone');
    if (whose('configmap', DNS_CONFIG, 'kube-system') === 'somebody') throw new Stopped(`the cluster's DNS has names of somebody's in ${DNS_CONFIG}, which the check's would take the place of`, 'take a host that is the check\'s alone');

    kubectl(['apply', '--kustomize', cluster], `read what it refuses; ./tools/server-check up ${folder} again goes on from there`);
    say('applied: the stand-in for the models, the issuer, and their names in the cluster\'s DNS; the first start fetches their images');
    dnsAgain();
    for (const workload of ['deployment/provider', 'statefulset/issuer-database', 'deployment/issuer']) {
        kubectl(['--namespace', NAMESPACE, 'rollout', 'status', workload, '--timeout=600s'], `read why: kubectl -n ${NAMESPACE} describe pods; kubectl -n ${NAMESPACE} logs ${workload}; then ./tools/server-check up ${folder} again`);
        say(`ready: ${workload}`);
    }

    const node = (JSON.parse(kubectl(['get', 'nodes', '--output=json'], 'see that kubectl reaches the cluster: kubectl get nodes')) as { items: Array<{ status: { addresses: Array<{ type: string; address: string }> } }> })
        .items[0]!.status.addresses.find(({ type }) => type === 'InternalIP')!.address;
    const [issuer, models] = [addressOf('issuer', NAMESPACE), addressOf('models', NAMESPACE)];
    writeNames(host.names, { [NAMES.core]: node, [NAMES.mcp]: node, [NAMES.issuer]: issuer, [NAMES.models]: models, [NAMES.host]: HOST_ADDRESS });

    const onHost = `see the lines of ${host.names} that end in "${MARK}", and kubectl -n ${NAMESPACE} get pods,services; then ./tools/server-check up ${folder} again`;
    const answers = (url: string, member: string, value: unknown) => async (): Promise<string | null> => {
        const { status, body } = await host.get(url);
        const held = (body as Record<string, unknown> | null)?.[member];
        return status === 200 && held === value ? null : `it answers ${status}, its ${member} ${JSON.stringify(held)}`;
    };
    await until(`https://${NAMES.issuer} from the host`, answers(`https://${NAMES.issuer}/realms/master/.well-known/openid-configuration`, 'issuer', `https://${NAMES.issuer}/realms/master`), host, onHost);
    for (const name of [NAMES.models, NAMES.host]) await until(`https://${name} from the host`, answers(`https://${name}/client.json`, 'client_id', CLIENT_ADDRESS), host, onHost);
    const dns = addressOf('kube-dns', 'kube-system');
    for (const [name, address] of [[NAMES.issuer, issuer], [NAMES.models, models], [NAMES.host, HOST_ADDRESS]] as const) {
        await until(`${name} in the cluster's DNS`, async () => { const held = await host.resolve(dns, name); return held.join() === address ? null : `it says ${held.join() || 'nothing'}, not ${address}`; },
            host, `read why: kubectl -n kube-system logs deployment/coredns; then ./tools/server-check up ${folder} again`);
    }
    say(`up: ${NAMES.issuer}, ${NAMES.models} and ${NAMES.host} answer from the host, and the cluster's DNS has each`);
    say(`next: . ${settings}; then the guide's sections 3 and 4 with the values of docs/architecture/releases.md, and its realm (section 1); then ./tools/server-check client ${folder}`);
}

export async function away(folder: string, host: Host, say: Say): Promise<void> {
    const { installation, settings } = partsOf(folder);
    if (!existsSync(settings)) {
        throw new Stopped(`${settings} is not there: ${folder} is no folder that \`make\` was given`,
            'name that one; where its files are gone, make them again in an empty folder, by ./tools/server-check make, and name it: the cluster knows what is the check\'s by its label');
    }
    const again = `see what holds it: kubectl get all --all-namespaces; then ./tools/server-check away ${folder} again`;
    const [left, ours]: [string[], string[]] = [[], []];
    for (const namespace of [INSTALLATION, NAMESPACE]) {
        const of = whose('namespace', namespace);
        if (of === 'somebody') left.push(`the namespace ${namespace}, which is not the check's: it has no label ${LABEL}`);
        else ours.push(namespace);
        if (of !== 'the check') continue;
        // The installation's own folder names what of it no namespace holds.
        if (namespace === INSTALLATION && existsSync(join(installation, 'kustomization.yaml'))) kubectl(['delete', '--kustomize', installation, '--ignore-not-found', '--timeout=600s'], again);
        kubectl(['delete', 'namespace', namespace, '--ignore-not-found', '--timeout=600s'], again);
        say(`taken away: the namespace ${namespace}, its volumes with it`);
    }
    const dns = whose('configmap', DNS_CONFIG, 'kube-system');
    if (dns === 'somebody') left.push(`${DNS_CONFIG}, which is not the check's`);
    if (dns === 'the check') {
        kubectl(['--namespace', 'kube-system', 'delete', 'configmap', DNS_CONFIG], again);
        dnsAgain();
        say('taken away: the check\'s names in the cluster\'s DNS');
    }
    if (writeNames(host.names, {})) say(`taken away: the check's lines of ${host.names}`);
    /** What of the check's stands in no namespace: the installation's priorities, and the volumes that a claim held. */
    const beside = (): string[] => (JSON.parse(kubectl(['get', 'priorityclasses,persistentvolumes', '--output=json'], again)) as { items: Array<{ kind: string; metadata: { name: string }; spec?: { claimRef?: { namespace?: string } } }> }).items
        .filter(({ kind, metadata, spec }) => (kind === 'PriorityClass' ? ours.includes(INSTALLATION) && metadata.name.startsWith(`${INSTALLATION}-`) : ours.includes(String(spec?.claimRef?.namespace))))
        .map(({ kind, metadata }) => `${kind}/${metadata.name}`);
    let held = beside();
    // A volume goes some seconds after its claim, once the cluster has emptied it.
    for (let tried = 0; tried < TRIES && held.some((what) => what.startsWith('PersistentVolume/')); tried += 1) {
        await host.pause(1000);
        held = beside();
    }
    left.push(...held);
    for (const what of left) say(`left: ${what}`);
    say(`next: ${left.length === 0 ? '' : 'look at what is left; '}keep elsewhere what you want of ${folder}, such as the rehearsal's report; then rm -rf ${folder}: the installation's secrets, the clones and all that the check kept go with it. The cluster, the image builder and the images' layers stay for another check`);
}
