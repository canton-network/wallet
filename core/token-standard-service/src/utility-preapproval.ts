// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { ACSReader } from '@canton-network/core-acs-reader'
import type { LedgerCommonSchemas } from '@canton-network/core-ledger-client-types'
import type { AbstractLedgerProvider } from '@canton-network/core-provider-ledger'
import type { PartyId } from '@canton-network/core-types'

import type { ExerciseCommand } from './types.ts'

/** The transfer preapproval of a utility registry (`utility-registry-app-v0`). */
const UTILITY_TRANSFER_PREAPPROVAL_TEMPLATE_ID =
    '#utility-registry-app-v0:Utility.Registry.App.V0.Model.TransferPreapproval:TransferPreapproval'

const WITHDRAW_CHOICE = 'TransferPreapproval_Withdraw'

const OPERATOR_PATH = '/api/utilities/v0/operator'

/** How long the wallet waits for a registry's operator party. */
const OPERATOR_TIMEOUT_MS = 10_000

/** A utility `TransferPreapproval`'s payload. */
export interface UtilityTransferPreapproval {
    operator: PartyId
    receiver: PartyId
    instrumentAdmin: PartyId
    /** No allowances means every instrument of `instrumentAdmin`. */
    instrumentAllowances: { id: string }[]
}

/** The preapproval of `receiver` for one instrument, run by `operator`. */
export interface UtilityPreapprovalArgs {
    receiver: PartyId
    operator: PartyId
    instrumentAdmin: PartyId
    instrumentId: string
}

export interface UtilityPreapprovalContract {
    contractId: string
    templateId: string
    synchronizerId: string
    payload: UtilityTransferPreapproval
}

/** Whether `payload` preapproves the instrument of `args` for its receiver. */
export function matchesUtilityPreapproval(
    payload: UtilityTransferPreapproval,
    args: UtilityPreapprovalArgs
): boolean {
    return (
        payload.receiver === args.receiver &&
        payload.operator === args.operator &&
        payload.instrumentAdmin === args.instrumentAdmin &&
        (payload.instrumentAllowances.length === 0 ||
            payload.instrumentAllowances.some(
                ({ id }) => id === args.instrumentId
            ))
    )
}

/** Creates the receiver's preapproval for the one instrument. */
export function utilityPreapprovalCreateCommand({
    receiver,
    operator,
    instrumentAdmin,
    instrumentId,
}: UtilityPreapprovalArgs): {
    CreateCommand: LedgerCommonSchemas['CreateCommand']
} {
    const createArguments: UtilityTransferPreapproval = {
        operator,
        receiver,
        instrumentAdmin,
        instrumentAllowances: [{ id: instrumentId }],
    }
    return {
        CreateCommand: {
            templateId: UTILITY_TRANSFER_PREAPPROVAL_TEMPLATE_ID,
            createArguments,
        },
    }
}

/**
 * Whether `payload` also preapproves instruments other than `instrumentId`:
 * no allowances means every instrument of the admin.
 */
export function coversOtherInstruments(
    payload: UtilityTransferPreapproval,
    instrumentId: string
): boolean {
    return (
        payload.instrumentAllowances.length === 0 ||
        payload.instrumentAllowances.some(({ id }) => id !== instrumentId)
    )
}

/**
 * Withdraws `contract`, the preapproval of `instrumentId`, acting as
 * `actor`. Throws when the contract covers other instruments too, since
 * withdrawing it would turn those off as well.
 */
export function utilityPreapprovalWithdrawCommand(
    contract: UtilityPreapprovalContract,
    instrumentId: string,
    actor: PartyId
): { ExerciseCommand: ExerciseCommand } {
    if (coversOtherInstruments(contract.payload, instrumentId)) {
        throw new Error(
            'This preapproval covers other assets of the registry too, so it is not withdrawn for one asset'
        )
    }
    return {
        ExerciseCommand: {
            templateId: contract.templateId,
            contractId: contract.contractId,
            choice: WITHDRAW_CHOICE,
            choiceArgument: { actor },
        },
    }
}

/**
 * The receiver's active utility preapprovals. Reads the ledger once, without
 * waiting for one to appear.
 */
export async function listUtilityPreapprovals(
    provider: AbstractLedgerProvider,
    receiver: PartyId
): Promise<UtilityPreapprovalContract[]> {
    const contracts = await new ACSReader(
        provider
    ).paginated.raw.readJsContracts({
        templateIds: [UTILITY_TRANSFER_PREAPPROVAL_TEMPLATE_ID],
        parties: [receiver],
        filterByParty: true,
        continueUntilCompletion: true,
    })
    return contracts.flatMap((contract) => {
        const payload = contract.createArgument as
            | UtilityTransferPreapproval
            | undefined
        return contract.synchronizerId &&
            contract.contractId &&
            contract.templateId &&
            payload
            ? [
                  {
                      contractId: contract.contractId,
                      templateId: contract.templateId,
                      synchronizerId: contract.synchronizerId,
                      payload,
                  },
              ]
            : []
    })
}

/** The contract among `contracts` that covers the instrument, or `null`. */
export function findUtilityPreapproval(
    contracts: readonly UtilityPreapprovalContract[],
    args: UtilityPreapprovalArgs
): UtilityPreapprovalContract | null {
    return (
        contracts.find(({ payload }) =>
            matchesUtilityPreapproval(payload, args)
        ) ?? null
    )
}

/** An instrument of a utility registry. */
export interface UtilityPreapprovalRow {
    registryUrl: string
    instrumentAdmin: PartyId
    instrumentId: string
}

/**
 * The receiver's preapproval of each row, or `null` when there is none. The
 * contracts are listed once and each registry's operator is looked up once.
 * A row whose registry or the list fails is rejected on its own.
 */
export async function readUtilityPreapprovals(
    receiver: PartyId,
    rows: readonly UtilityPreapprovalRow[],
    {
        list,
        operator,
    }: {
        list: () => Promise<UtilityPreapprovalContract[]>
        operator: (registryUrl: string) => Promise<PartyId>
    }
): Promise<PromiseSettledResult<UtilityPreapprovalContract | null>[]> {
    if (rows.length === 0) return []
    // In a promise, so that a list that throws fails the rows alone.
    const contracts = Promise.resolve().then(list)
    const operators = new Map<string, Promise<PartyId>>()
    const operatorOf = (registryUrl: string) => {
        const origin = new URL(registryUrl).origin
        let known = operators.get(origin)
        if (!known) {
            known = operator(registryUrl)
            operators.set(origin, known)
        }
        return known
    }
    return Promise.allSettled(
        rows.map(async (row) => {
            const [all, rowOperator] = await Promise.all([
                contracts,
                operatorOf(row.registryUrl),
            ])
            return findUtilityPreapproval(all, {
                receiver,
                operator: rowOperator,
                instrumentAdmin: row.instrumentAdmin,
                instrumentId: row.instrumentId,
            })
        })
    )
}

/**
 * The operator party of a utility registry, from
 * `<registry origin>/api/utilities/v0/operator`. Rejects when the answer
 * isn't JSON with a `partyId`, as a registry without the utilities API may
 * answer with an HTML page.
 */
export async function fetchUtilityOperator(
    registryUrl: string
): Promise<PartyId> {
    const url = `${new URL(registryUrl).origin}${OPERATOR_PATH}`
    const response = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(OPERATOR_TIMEOUT_MS),
    })
    if (!response.ok) {
        throw new Error(
            `${url} answered with HTTP ${response.status} instead of the operator party`
        )
    }
    let partyId: unknown
    try {
        partyId = ((await response.json()) as { partyId?: unknown } | null)
            ?.partyId
    } catch {
        throw new Error(
            `${url} didn't answer with JSON, so the registry has no utilities API`
        )
    }
    if (typeof partyId !== 'string' || partyId === '') {
        throw new Error(`${url} answered without an operator party`)
    }
    return partyId
}
