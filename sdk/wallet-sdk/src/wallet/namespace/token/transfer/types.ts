// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type {
    ChoiceContext,
    Metadata,
    Transfer,
} from '@canton-network/core-token-standard'
import type { DisclosedContract } from '@canton-network/core-token-standard-service'
import type { Account } from '@canton-network/core-token-standard-v2'
import type { PartyId } from '@canton-network/core-types'

import type { URLInput } from '../../utils/url.ts'
import { toBasicAccount } from '../utils.ts'

export type AccountRef = PartyId | Account

interface TransferParamsBase {
    amount: string
    instrumentId: string
    registryUrl: URLInput
    inputUtxos?: string[]
    expirationDate?: Date
    meta?: Metadata
    memo?: string
}

export interface TransferParamsV1 extends TransferParamsBase {
    sender: PartyId
    recipient: PartyId
}

export interface TransferParamsV2 extends TransferParamsBase {
    sender: AccountRef
    recipient: AccountRef
    actors?: PartyId[]
}

/**
 * A registry's transfer factory, priced for one transfer, for a contract that
 * exercises `TransferFactory_Transfer` itself.
 */
export type TransferFactoryV1 = {
    /** Contract id of the registry's `TransferFactory`. */
    factoryId: string
    /** How the registry settles the transfer: `offer` needs the receiver to accept. */
    transferKind: 'self' | 'direct' | 'offer'
    /** The transfer the registry priced. Exercise it unchanged. */
    transfer: Transfer
    /** The `extraArgs.context` to exercise `TransferFactory_Transfer` with. */
    context: ChoiceContext
    disclosedContracts: DisclosedContract[]
}

export type TransferAllocationChoiceParams = {
    transferInstructionCid: string
    registryUrl: URLInput
}

/** @deprecated use TransferParamsV1 **/
export type TransferParams = TransferParamsV1

export const toAccount = (ref: AccountRef): Account =>
    typeof ref === 'string' ? toBasicAccount(ref) : ref
