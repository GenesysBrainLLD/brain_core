// What a process the CLI starts for a purpose of its own is handed of the CLI's environment. The browser `gb auth login` and `gb --admin`
// open on the provider's page outlives the command, and so does whatever it runs -- its extensions, the program a $BROWSER wraps --; a
// keychain's tool runs as the user's too. Each could read its environment, and a CI or an agent's host hands the CLI its credentials
// there. So such a child gets the CLI's environment without the variables of any credential the CLI reads: the API key and its client key
// (GB_API_KEY, GB_CLIENT_KEY), the credentials file's path (GB_CREDENTIALS), and what a CI that sources such a file holds of it besides,
// the session's bearer (GB_SESSION) and the local secret (GB_LOCAL_SECRET); and the account token (GB_ACCOUNT_TOKEN). The rest is handed as it is: a browser and a tool need the
// user's PATH, HOME and display, and the suites' browser its TEST settings. ITS LIMIT: it removes those names; a credential an
// environment holds under a name of its own, which the CLI does not read, is handed with the rest (tools/clients/children.test.ts holds
// every variable the CLI reads to a credential removed or one named as none).

/** The variables of the environment that hold a credential the CLI reads, or name the file that holds one: never handed to a child. */
export const CREDENTIAL_VARIABLES: readonly string[] = Object.freeze(['GB_API_KEY', 'GB_CLIENT_KEY', 'GB_CREDENTIALS', 'GB_SESSION', 'GB_LOCAL_SECRET', 'GB_ACCOUNT_TOKEN']);

/** The environment a child the CLI starts is handed: `env` without a credential, a copy, `env` itself untouched. */
export function childEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
    const handed: NodeJS.ProcessEnv = {};
    for (const [name, value] of Object.entries(env)) {
        if (value !== undefined && !CREDENTIAL_VARIABLES.includes(name)) handed[name] = value;
    }
    return handed;
}
