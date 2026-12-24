// The published surface of packages/kernel-authorization. One copy of every rule that
// decides who may do what to a memory, and nothing importable behind it
// (`kernel-authorization-single-entry`).
//
// Every predicate here is a pure function of facts read from our own tables. None of them
// takes a token, a claims set or a request: the identity provider proves who a subject is,
// and what that subject may do is decided here.

export {
    SPACE_WRITE_REFUSALS,
    administersProject,
    decideSpaceWrite,
    type SpaceWriteDecision,
    type SpaceWriteFacts,
    type SpaceWriteRefusal,
    type SpaceWriteRequest,
} from './spaceWrite.ts';

export {
    APP_ID_FORMAT,
    END_USER_FORMAT,
    MEMORY_READ_REFUSALS,
    NAMESPACE_KINDS,
    clearsPublished,
    decideMemoryRead,
    delegatedNamespace,
    ownSpacesOf,
    ownedBy,
    publishedSpacesOf,
    readInClear,
    readerNamespace,
    spacePublicationOf,
    type DelegatedNamespace,
    type KeyCones,
    type MemoryReadDecision,
    type MemoryReader,
    type MemoryReadRefusal,
    type MemoryReadScope,
    type Namespace,
    type NamespaceKind,
    type ReadConeLevel,
    type SpacePublication,
    type StoredMemoryReadFacts,
} from './memoryRead.ts';

export {
    KEY_OPERATIONS,
    KEY_OPERATION_OF,
    MAX_READ_SCOPE_SPACES,
    ReadFactsOfAnotherRequest,
    SPACE_READ_REFUSALS,
    decideRequestRead,
    keyCallerOf,
    keyMayCall,
    keyMayDo,
    keyReadOperation,
    normalizeReadScope,
    type ApiKeyCaller,
    type KeyCall,
    type KeyOperation,
    type ReadScope,
    type SpaceReadCaller,
    type SpaceReadDecision,
    type SpaceReadFacts,
    type SpaceReadRefusal,
    type SpaceReadRequest,
    type SpaceReadSpaceFacts,
} from './spaceRead.ts';

export { isReservedFieldName } from './groundingBody.ts';
