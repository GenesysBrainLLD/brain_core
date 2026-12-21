// The published surface of packages/auth-server: all the application may see, and the one file importable from outside the package
// (`auth-server-single-entry`, .dependency-cruiser.cjs). The internal factory takes a transport and a clock, and neither belongs in a
// caller's hands: a clock it supplies makes every token valid forever, a transport it supplies points the root of trust elsewhere. Nothing
// here names an identity provider, so that swapping one stays a configuration change (providerAgnosticPort.test.ts). What the application
// does with a verified subject is not a token's to say: packages/kernel-authorization decides what a subject may do, on what our own tables
// hold. A token answers one question, and the provider, at the exchange alone, a second: whether the token's subject is still admitted there.
//
// Built apart, from the same configuration, so that what holds one cannot do another's: the verifier, which verifies and admits; the
// terminator, which ends a subject's sessions at the provider; and the hosted MCP's sign-in and the user's state by subject.

export {
    CONFIGURATION_ENVIRONMENT,
    TOKEN_ADMITTED_AGAIN_SECONDS_MAX,
    defineOidcVerifierConfiguration,
    defineProviderSignInEndpoints,
    oidcVerifierConfigurationFromEnvironment,
    type OidcVerifierConfiguration,
    type OidcVerifierConfigurationInput,
    type ProviderSignInEndpoints,
} from './configuration.ts';

export {
    ADMISSION_REFUSAL_REASONS,
    AdmissionRefused,
    AuthServerConfigurationError,
    SessionTerminationFailed,
    SIGN_IN_REFUSAL_REASONS,
    SignInRefused,
    TERMINATION_FAILURE_REASONS,
    TOKEN_REJECTION_REASONS,
    TokenRejected,
    USER_STATE_FAILURE_REASONS,
    UserStateUnavailable,
    type AdmissionRefusalReason,
    type SignInRefusalReason,
    type TerminationFailureReason,
    type TokenRejectionReason,
    type UserStateFailureReason,
} from './errors.ts';

export { SUPPORTED_ALGORITHMS, type SigningAlgorithm } from './signingAlgorithms.ts';

export type { VerifiedSubject } from './verifiedSubject.ts';

export type { TokenVerifier } from './oidcVerifier.ts';

export type { SessionTerminator, SessionsEnded } from './termination.ts';

export type { ProviderSignIn } from './signIn.ts';

export type { UserState, UserStateReader } from './userState.ts';

import {
    defineOidcVerifierConfiguration, defineProviderSignInEndpoints, type OidcVerifierConfiguration, type OidcVerifierConfigurationInput,
    type ProviderSignInEndpoints,
} from './configuration.ts';
import { createOidcTokenVerifier, type TokenVerifier } from './oidcVerifier.ts';
import { createHttpsProviderGet, createHttpsProviderPost } from './providerHttps.ts';
import { createSignIn, type ProviderSignIn } from './signIn.ts';
import { createTermination, type SessionTerminator } from './termination.ts';
import { createUserState, type UserStateReader } from './userState.ts';

/**
 * The verifier's only constructor: it closes over the system clock, one bounded https GET and one bounded https POST, none a parameter, which
 * this file's head says is the point and no omission. The configuration is validated here: a verifier that boots with an unvalidated issuer is
 * worse than one that does not boot.
 */
export function createTokenVerifier(configuration: OidcVerifierConfigurationInput | OidcVerifierConfiguration): TokenVerifier {
    return createOidcTokenVerifier(configuration);
}

/**
 * The terminator's only constructor, from the same configuration: the provider's token
 * and end-sessions addresses and this service's client. One bounded https POST, taken
 * when it is built, and no parameter for it, as above.
 */
export function createSessionTerminator(configuration: OidcVerifierConfigurationInput | OidcVerifierConfiguration): SessionTerminator {
    const config = defineOidcVerifierConfiguration(configuration);
    return createTermination({
        tokenUri: config.tokenUri,
        endSessionsUriTemplate: config.endSessionsUriTemplate,
        client: config.client,
        post: createHttpsProviderPost(),
    });
}

/**
 * The sign-in's only constructor, from the same configuration and the sign-in's addresses: the provider's authorization endpoint
 * and this service's callback. Its token endpoint call is one bounded https POST, and its ID token is verified by a verifier of
 * its own, built as createTokenVerifier builds one, each taken when it is built, none a parameter.
 */
export function createProviderSignIn(configuration: OidcVerifierConfigurationInput | OidcVerifierConfiguration, endpoints: ProviderSignInEndpoints): ProviderSignIn {
    const config = defineOidcVerifierConfiguration(configuration);
    const addresses = defineProviderSignInEndpoints(endpoints);
    const verifier = createOidcTokenVerifier(config);
    return createSignIn({
        issuer: config.issuer, authorizationUri: addresses.authorizationUri, redirectUri: addresses.redirectUri, tokenUri: config.tokenUri,
        client: config.client, post: createHttpsProviderPost(), verify: (token) => verifier.verify(token),
    });
}

/**
 * The user's state's only constructor, from the same configuration and the sign-in's addresses: a token for this service, then one
 * bounded https GET of the configured address, each transport taken when it is built.
 */
export function createUserStateReader(configuration: OidcVerifierConfigurationInput | OidcVerifierConfiguration, endpoints: ProviderSignInEndpoints): UserStateReader {
    const config = defineOidcVerifierConfiguration(configuration);
    const addresses = defineProviderSignInEndpoints(endpoints);
    return createUserState({
        tokenUri: config.tokenUri, userStateUriTemplate: addresses.userStateUriTemplate, client: config.client,
        post: createHttpsProviderPost(), get: createHttpsProviderGet(),
    });
}
