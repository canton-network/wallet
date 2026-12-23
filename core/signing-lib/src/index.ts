// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { SigningProvider } from './config/schema.ts'
import type { Methods } from './rpc-gen/index.ts'
import type { Error as RpcError, KeyAlgorithm } from './rpc-gen/typings.ts'

// Re-export SigningProvider from config schema
export { SigningProvider }

export { default as buildController, type Methods } from './rpc-gen/index.ts'
export type * from './rpc-gen/typings.ts'
export type * from './SigningDriverStore.ts'
export * from './config/schema.ts'

export const CC_COIN_TYPE = 6767

export function isRpcError<T>(value: T | RpcError): value is RpcError {
    return (value as RpcError).error_description !== undefined
}

export enum PartyMode {
    INTERNAL = 'internal',
    EXTERNAL = 'external',
}

export interface IdentityClaims {
    sub?: string
    email?: string
}

export type ClaimName = keyof IdentityClaims
export type ClaimsFor<C extends ClaimName> = Pick<Required<IdentityClaims>, C>

export interface SigningDriverInterface<C extends ClaimName = ClaimName> {
    partyMode: PartyMode
    signingProvider: SigningProvider
    /** Name of the provider to show to people, instead of its configuration id */
    label: string
    /** Signing algorithms of the keys the driver can create and sign with */
    signingAlgorithms: ReadonlyArray<KeyAlgorithm>
    requiredClaims: ReadonlyArray<C>
    controller: (claims: ClaimsFor<C>) => Methods
}

/**
 * Tells whether the driver can create keys of the signing algorithm. Drivers
 * check this before creating a key, so a key never gets an algorithm other
 * than the requested one.
 */
export function supportsSigningAlgorithm(
    driver: Pick<SigningDriverInterface, 'signingAlgorithms'>,
    signingAlgorithm: KeyAlgorithm
): boolean {
    return driver.signingAlgorithms.includes(signingAlgorithm)
}
