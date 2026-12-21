// The provider's addresses and this service's client, for a suite whose provider never answers a POST: a verifier's
// suites build their configuration with these, and the suites of the POSTs themselves (admission.test.ts,
// termination.test.ts) script the provider at the same addresses. TEST values: no provider issued this secret.

export const PROVIDER_FIELDS = {
    introspectionUri: 'https://identity.example/oidc/introspect',
    tokenUri: 'https://identity.example/oidc/token',
    endSessionsUriTemplate: 'https://identity.example/admin/users/{subject}/logout',
    clientId: 'genesysbrain-core',
    clientSecret: 'TEST-client-secret',
} as const;
