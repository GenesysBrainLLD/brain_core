// What the check of a release on a server is called by (docs/architecture/releases.md, "The check of an upgrade on a server"): the names the
// installation, its issuer, its models and its MCP host answer at, under .test, which no one can own; what the check brings to the cluster,
// each object with one label or in a namespace that has it, the label's value the check's own id, so that its end finds it and nothing else,
// another check's among the rest; and the document of its MCP host. The manifests write the same names (cluster/, trust/), and a lesson holds
// the two together (manifests.test.ts).

import { APP_REDIRECT_URI } from '../../idp/keycloak.ts';

const DOMAIN = 'server-check.test';

/** The core's name and the hosted MCP's; the people's issuer's; the model provider's stand-in's; and its MCP host's, whose client document the stand-in serves. */
export const NAMES = Object.freeze({ core: `core.${DOMAIN}`, mcp: `mcp.${DOMAIN}`, issuer: `id.${DOMAIN}`, models: `models.${DOMAIN}`, host: `host.${DOMAIN}` });

/**
 * The address of the MCP host: one the core takes, public by every rule it holds an address to (services/core/src/oauth/addresses.ts), and so
 * somebody's, now or one day: the cluster's node turns it to the stand-in while that stands, and nothing asks by its name before or after.
 */
export const HOST_ADDRESS = '192.0.1.1';

/** The namespace of what the check brings; the label of each of its objects that no such namespace holds, that namespace among them; and the ConfigMap k3s's CoreDNS reads. */
export const NAMESPACE = 'server-check';
export const LABEL = 'genesysbrain/server-check';
export const DNS_CONFIG = 'coredns-custom';
/**
 * The form of a check's id, which `make` draws, a letter first, so that no reader of YAML takes it for a number; and what the manifests have in
 * its place until `make` writes it in its copies of them. No label may hold that: a cluster refuses them as they stand here.
 */
export const ID = /^c[0-9a-f]{8}$/;
export const NO_ID_YET = '<id>';

/** The namespace of the installation, as its manifests name it (deploy/kubernetes); its priority classes, which with it are all that they make in no namespace; and the realm of its people, as the guide has it made. */
export const INSTALLATION = 'genesysbrain';
export const CLASSES: readonly string[] = ['genesysbrain-data'];
export const REALM = 'genesysbrain';

/** Where the MCP host's client document is, and the document, as the guide has an operator serve one (deploy/README.md, section 8). */
export const CLIENT_ADDRESS = `https://${NAMES.host}/client.json`;
export const clientDocument = (address: string): string => `${JSON.stringify({ client_id: address, client_name: 'GenesysBrain rehearsal', redirect_uris: [APP_REDIRECT_URI] })}\n`;

/** The rehearsal's client in the realm, by which its people are made and removed; and the name of Keycloak's own administrator. */
export const REHEARSAL_CLIENT = 'genesysbrain-rehearsal';
export const ADMINISTRATOR = 'admin';

/** Where what `make` made is, in the folder the person names. */
export const partsOf = (folder: string) => Object.freeze({
    server: `${folder}/server`, id: `${folder}/server/id`, authority: `${folder}/server/authority/ca.pem`, cluster: `${folder}/server/cluster`, administrator: `${folder}/server/cluster/secrets/admin-password`,
    rehearsalSecret: `${folder}/server/rehearsal-client-secret`, settings: `${folder}/server/program.env`, installation: `${folder}/installation`,
});
