// `./tools/server-check up <folder>` and its opposite, `away`: what `make` made, applied to the cluster of a host of the check's own, and
// taken from it at the end with the installation that was checked. `up` ends only once what it brought answers by its names: the issuer's, the
// models' and the MCP host's, over https from the host, each in the cluster's DNS too. Run again it goes on from what stands.
// Both know what is their own check's by its id: the value of the label on the cluster, the end of a line in the one file they write on the
// host, its names (/etc/hosts). What is another check's, or somebody's, stops `up` before it applies anything; `away` leaves it, saying so.

import { copyFileSync, existsSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { Stopped, heldBy, kubectl, objectOf } from './cluster.ts';
import { CLIENT_ADDRESS, DNS_CONFIG, HOST_ADDRESS, ID, INSTALLATION, LABEL, NAMES, NAMESPACE, PRIORITY, partsOf } from './names.ts';
import { whyNot } from './outside.ts';

/**
 * What a command asks beside the cluster's API: an https address, as any client of the host's, and whether one answers, on a connection of its
 * own; a name, of one DNS server; the host's file of names; and a wait, over at once where it is told so.
 */
export type Host = {
    get(url: string): Promise<{ readonly status: number; readonly body: unknown }>;
    ask(url: string): Promise<string | null>;
    resolve(server: string, name: string): Promise<readonly string[]>;
    readonly names: string;
    pause(ms: number, told?: AbortSignal): Promise<void>;
};
type Say = (line: string) => void;

/** What of a check says on the cluster whose it is: the namespace of the installation it checks and its priority class, the check's own namespace, and its names in the cluster's DNS. */
const MARKED = Object.freeze({
    installation: { what: `the namespace ${INSTALLATION}`, kind: 'namespace', name: INSTALLATION, namespace: undefined },
    priority: { what: `the priority class ${PRIORITY}`, kind: 'priorityclass', name: PRIORITY, namespace: undefined },
    check: { what: `the namespace ${NAMESPACE}`, kind: 'namespace', name: NAMESPACE, namespace: undefined },
    dns: { what: `the ConfigMap ${DNS_CONFIG} of the cluster's DNS`, kind: 'configmap', name: DNS_CONFIG, namespace: 'kube-system' },
});
/** The lines of the host's file of names, each with its own end; how one of a check's ends; and the check a line is of, null where it is somebody's. */
const linesOf = (text: string): string[] => text.split(/(?<=\n)/);
const mark = (id: string): string => `# server-check ${id}`;
const checkOf = (line: string): string | null => / # server-check (\w+)\n?$/.exec(line)?.[1] ?? null;
const ofWhom = (check: string | null): string => (check === null ? 'somebody\'s' : `another check's, ${check}`);
/** What whoever knows a check by its id alone does to end it. */
const FOLDER_GONE = `where its folder is gone, see what stands, by kubectl get namespaces,configmaps,priorityclasses --all-namespaces --selector ${LABEL} --label-columns ${LABEL}, and once you know that nobody needs it name its id, the last column, in the folder's place`;
/** How many times, a second apart, `up` asks a name before it stops, since a DNS just started again answers at once or after some seconds, and
 * `away` looks for a volume that is going before it says that it is left. */
const TRIES = 60;

/** The host's file of names with the check's lines those of `addresses` and every other line as it was; one that has no end is given it where a line comes after. */
export function named(text: string, id: string, addresses: Readonly<Record<string, string>>): string {
    const others = linesOf(text).filter((line) => checkOf(line) !== id).join('');
    const own = Object.entries(addresses).map(([name, address]) => `${address} ${name} ${mark(id)}\n`).join('');
    return `${others}${own === '' || others === '' || others.endsWith('\n') ? '' : '\n'}${own}`;
}

/** Which of the check's names lines give that are not its own, by the check each line is of. */
function givenByOthers(text: string, id: string): Map<string | null, string[]> {
    const given = new Map<string | null, string[]>();
    for (const line of linesOf(text)) {
        const check = checkOf(line);
        const names = line.replace(/#.*/, '').toLowerCase().split(/\s+/).slice(1).filter((name) => (Object.values(NAMES) as string[]).includes(name));
        if (check !== id && names.length > 0) given.set(check, [...given.get(check) ?? [], ...names]);
    }
    return given;
}

/** The host's file of names, a character for each byte, by which it is written too: what is somebody's in it need not be UTF-8. */
const readNames = (file: string): string => readFileSync(file, 'latin1');
/**
 * That file written where that changes it: whether it did. What it is to hold is written beside it, in a copy that has its mode, and takes its
 * place in one step: whatever stops this, and whenever, the file holds all it held or all it is to hold. A copy that a stop had left goes.
 */
function writeNames(file: string, id: string, addresses: Readonly<Record<string, string>>): boolean {
    const before = readNames(file);
    const after = named(before, id, addresses);
    const whole = realpathSync(file);
    const copy = `${whole}.server-check-${id}`;
    try {
        rmSync(copy, { force: true });
        if (after === before) return false;
        copyFileSync(whole, copy);
        writeFileSync(copy, after, 'latin1');
        renameSync(copy, whole);
        return true;
    } catch (error) {
        throw new Stopped(`${file} cannot be written: ${(error as Error).message}`, 'run this as root, on the host of the cluster, with room on its disk');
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

/** The id of a folder's check, which `make` drew. */
function idOf(folder: string): string {
    const { id } = partsOf(folder);
    const held = existsSync(id) ? readFileSync(id, 'utf8').trim() : '';
    if (!ID.test(held)) throw new Stopped(`${id} has no check's id: ${folder} is no folder that \`make\` was given`, `name that one; ${FOLDER_GONE}`);
    return held;
}

/** What to do where the cluster's DNS does not start, or does not say what it must: `typed` is the command that asked it. */
const readDns = (typed: string): string => `read why: kubectl -n kube-system logs deployment/coredns; then ./tools/server-check ${typed} again`;
/** CoreDNS started again, so that it reads the check's names, or no longer does. */
function dnsAgain(next: string): void {
    kubectl(['--namespace', 'kube-system', 'rollout', 'restart', 'deployment/coredns'], next);
    kubectl(['--namespace', 'kube-system', 'rollout', 'status', 'deployment/coredns', '--timeout=300s'], next);
}

export async function up(folder: string, host: Host, say: Say): Promise<void> {
    const { cluster, settings } = partsOf(folder);
    if (!existsSync(cluster)) throw new Stopped(`${cluster} is not there`, `make it: ./tools/server-check make ${folder}`);
    const id = idOf(folder);
    const endThatOne = `end that check first, by ./tools/server-check away <its folder>; ${FOLDER_GONE}; then ./tools/server-check up ${folder} again`;
    for (const { what, kind, name, namespace } of Object.values(MARKED)) {
        const held = heldBy(kind, name, namespace);
        if (held !== null && held.check !== id) throw new Stopped(`${what} stands on this cluster already, and is ${ofWhom(held.check)}`, held.check === null ? 'take a host that is the check\'s alone' : endThatOne);
    }
    const [others] = givenByOthers(readNames(host.names), id);
    if (others !== undefined) {
        const [check, names] = others;
        throw new Stopped(`${host.names} gives ${names.join(', ')} already, in lines that are ${ofWhom(check)}`, check === null ? `take those names out of it, where nothing needs them; then ./tools/server-check up ${folder} again` : endThatOne);
    }

    kubectl(['apply', '--kustomize', cluster], `read what it refuses; ./tools/server-check up ${folder} again goes on from there`);
    say('applied: the stand-in for the models, the issuer, and their names in the cluster\'s DNS; the first start fetches their images');
    dnsAgain(readDns(`up ${folder}`));
    for (const workload of ['deployment/provider', 'statefulset/issuer-database', 'deployment/issuer']) {
        kubectl(['--namespace', NAMESPACE, 'rollout', 'status', workload, '--timeout=600s'], `read why: kubectl -n ${NAMESPACE} describe pods; kubectl -n ${NAMESPACE} logs ${workload}; then ./tools/server-check up ${folder} again`);
        say(`ready: ${workload}`);
    }

    const node = (JSON.parse(kubectl(['get', 'nodes', '--output=json'], 'see that kubectl reaches the cluster: kubectl get nodes')) as { items: Array<{ status: { addresses: Array<{ type: string; address: string }> } }> })
        .items[0]!.status.addresses.find(({ type }) => type === 'InternalIP')!.address;
    const [issuer, models] = [addressOf('issuer', NAMESPACE), addressOf('models', NAMESPACE)];
    writeNames(host.names, id, { [NAMES.core]: node, [NAMES.mcp]: node, [NAMES.issuer]: issuer, [NAMES.models]: models, [NAMES.host]: HOST_ADDRESS });

    const onHost = `see the lines of ${host.names} that end in "${mark(id)}", and kubectl -n ${NAMESPACE} get pods,services; then ./tools/server-check up ${folder} again`;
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
            host, readDns(`up ${folder}`));
    }
    say(`up: ${NAMES.issuer}, ${NAMES.models} and ${NAMES.host} answer from the host, and the cluster's DNS has each`);
    say(`next: . ${settings}; then the guide's sections 3 and 4 with the values of docs/architecture/releases.md; then its realm (section 1), typed in this clone; then ./tools/server-check client ${folder}`);
}

/** What a check brought and the installation it checked, taken off the cluster and the host: `given` its folder, or its id where the folder is gone. */
export async function away(given: string, host: Host, say: Say): Promise<void> {
    const folder = ID.test(given) ? null : given;
    const id = folder === null ? given : idOf(folder);
    const thenAgain = `then ./tools/server-check away ${given} again`;
    const refused = `read what it refuses; ${thenAgain}`;
    const [left, theirs]: [string[], string[]] = [[], []];
    /** Whether it is the check's, to be taken away; what is another's is left, and told. */
    const isIts = ({ what, kind, name, namespace }: (typeof MARKED)[keyof typeof MARKED]): boolean => {
        const held = heldBy(kind, name, namespace);
        if (held === null || held.check === id) return held !== null;
        left.push(`${what}, ${ofWhom(held.check)}`);
        theirs.push(name);
        return false;
    };
    const takeNamespace = (name: string): void => {
        kubectl(['delete', 'namespace', name, '--ignore-not-found', '--timeout=600s'], `see what holds it: kubectl get all --all-namespaces; ${thenAgain}`);
        say(`taken away: the namespace ${name}, its volumes with it`);
    };

    if (isIts(MARKED.installation)) takeNamespace(INSTALLATION);
    if (isIts(MARKED.priority)) {
        kubectl(['delete', 'priorityclass', PRIORITY, '--ignore-not-found'], refused);
        say(`taken away: the priority class ${PRIORITY}`);
    }
    // The names go before what they lead to: the MCP host's address is somebody's as soon as the stand-in's pod is gone (cluster/provider.yaml).
    if (writeNames(host.names, id, {})) say(`taken away: the check's lines of ${host.names}`);
    for (const [check, names] of givenByOthers(readNames(host.names), id)) left.push(`${names.join(', ')} in ${host.names}, in lines that are ${ofWhom(check)}`);
    if (isIts(MARKED.dns)) {
        // Emptied, read so by the DNS, and only then deleted: while it is there, this typed again starts the DNS again.
        kubectl(['--namespace', 'kube-system', 'patch', 'configmap', DNS_CONFIG, '--type=merge', '--patch={"data":null}'], refused);
        dnsAgain(readDns(`away ${given}`));
        kubectl(['--namespace', 'kube-system', 'delete', 'configmap', DNS_CONFIG], refused);
        say('taken away: the check\'s names in the cluster\'s DNS');
    }
    if (isIts(MARKED.check)) takeNamespace(NAMESPACE);

    /** What stands in no namespace, has no id and may be the check's: an installation's other priority classes, by how they are called, and the volumes that a claim held. */
    const beside = (): string[] => (JSON.parse(kubectl(['get', 'priorityclasses,persistentvolumes', '--output=json'], refused)) as { items: Array<{ kind: string; metadata: { name: string }; spec?: { claimRef?: { namespace?: string } } }> }).items
        .filter(({ kind, metadata, spec }) => {
            const of = kind === 'PriorityClass' ? (metadata.name.startsWith(`${INSTALLATION}-`) && metadata.name !== PRIORITY ? INSTALLATION : null) : [INSTALLATION, NAMESPACE].find((name) => name === spec?.claimRef?.namespace) ?? null;
            return of !== null && !theirs.includes(of);
        })
        .map(({ kind, metadata }) => `${kind}/${metadata.name}`);
    let held = beside();
    // A volume goes some seconds after its claim, once the cluster has emptied it.
    for (let tried = 0; tried < TRIES && held.some((what) => what.startsWith('PersistentVolume/')); tried += 1) {
        await host.pause(1000);
        held = beside();
    }
    left.push(...held);
    for (const what of left) say(`left: ${what}`);
    const look = left.length === 0 ? '' : `look at what is left${held.length === 0 ? '' : `, and once you know that nobody needs it: kubectl delete ${held.join(' ')}`}; `;
    say(`next: ${look}${folder === null ? '' : `keep elsewhere what you want of ${folder}, such as the rehearsal's report; then rm -rf ${folder}: the installation's secrets, the clones and all that the check kept go with it; `}the cluster, the image builder and the images' layers stay for another check`);
}
