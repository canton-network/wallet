// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

export { canonicalize, CanonicalizeError } from './json/canonical-json.ts'
export { clearSign, clearSigner, createClearSigner } from './clear-sign.ts'
export type {
    Describer,
    DescriberRegistry,
    DescriptorBinding,
    DescriptorCheck,
} from './describers/describer.ts'
export {
    createDescriberRegistry,
    defaultDescriberRegistry,
} from './describers/registry.ts'
export {
    cantonPreparedTransactionDescriber,
    createCantonPreparedTransactionDescriber,
    type CantonPreparedTransactionDescriberOptions,
} from './describers/canton-prepared-transaction/index.ts'
export { ClearSignError } from './errors.ts'
export {
    DescriptorError,
    parseDescriptor,
    parseDescriptorText,
    SCHEMA_ID,
    type Descriptor,
} from './describers/canton-prepared-transaction/descriptor.ts'
export { parseJsonStrict, StrictJsonError } from './json/strict-json.ts'
export {
    signDescriptor,
    signingMessage,
    verifySignatures,
    type DescriptorSignature,
    type SignatureVerification,
    type TrustedKey,
} from './signature/signature.ts'
export { TRUSTED_KEYS, TrustedKeysError } from './signature/trusted-keys.ts'
