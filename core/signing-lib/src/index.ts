// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { SigningProvider } from './config/schema.ts'
import type { Methods } from './rpc-gen/index.ts'
import type { Error as RpcError } from './rpc-gen/typings.ts'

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
    iss?: string
    email?: string
}

export type ClaimName = keyof IdentityClaims
export type ClaimsFor<C extends ClaimName> = Pick<Required<IdentityClaims>, C>

/** Whether the user's account is linked to the signing provider, and where to link it if not */
export type LinkStatus =
    /** The message is for the user, for example which account was linked */
    | { status: 'linked'; message?: string }
    | { status: 'not-linked'; linkUrl: string; acceptsCode: boolean }

export interface SigningDriverInterface<C extends ClaimName = ClaimName> {
    partyMode: PartyMode
    signingProvider: SigningProvider
    /** Name of the provider to show to people, instead of its configuration id */
    label: string
    requiredClaims: ReadonlyArray<C>
    controller: (claims: ClaimsFor<C>) => Methods
    /** Only for providers where users link their own account */
    status?: (claims: ClaimsFor<C>) => Promise<LinkStatus | RpcError>
    /** Links the account with a code from the provider. A wrong code gives `invalid_code` */
    connect?: (
        claims: ClaimsFor<C>,
        code: string
    ) => Promise<LinkStatus | RpcError>
}
