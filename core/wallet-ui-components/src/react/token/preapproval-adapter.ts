// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    coversOtherInstruments,
    findUtilityPreapproval,
    readUtilityPreapprovals,
    utilityPreapprovalCreateCommand,
    utilityPreapprovalWithdrawCommand,
    type UtilityPreapprovalContract,
} from '@canton-network/core-token-standard-service'
import type { PartyId } from '@canton-network/core-types'

import type {
    PreapprovalKind,
    PreapprovalParams,
    PreapprovalStatus,
} from './amulet-client.ts'
import type { PreapprovalRow } from './preapproval-rows.ts'
import { normalizeRegistryUrl } from './registry-url.ts'

type Receiver = { parties: { receiver: PartyId } }

/** The part of the wallet SDK's Amulet namespace that reads a preapproval. */
export interface AmuletPreapprovalReader<T> {
    amulet: {
        preapproval: {
            fetchQuick(partyId: PartyId): Promise<T | null | undefined>
        }
    }
}

/** The part of the wallet SDK's Amulet namespace that toggles a preapproval. */
export interface AmuletPreapprovalSdk<Create, Cancel, Disclosed> {
    amulet: {
        preapproval: {
            fetchQuick(partyId: PartyId): Promise<unknown>
            command: {
                create(args: Receiver): Promise<Create>
                cancel(
                    args: Receiver
                ): Promise<readonly [Cancel | null, readonly Disclosed[]]>
            }
        }
    }
}

/** The reads of a utility registry's preapprovals. */
export interface UtilityPreapprovalReads {
    /** The registry's operator party. */
    operator(registryUrl: string): Promise<PartyId>
    /** The receiver's utility preapprovals. */
    list(): Promise<UtilityPreapprovalContract[]>
}

type UtilityCommand =
    | ReturnType<typeof utilityPreapprovalCreateCommand>
    | ReturnType<typeof utilityPreapprovalWithdrawCommand>

/** A row's read error as text. The ledger rejects with `{ code, cause }`. */
function messageOf(cause: unknown): string {
    if (cause instanceof Error) return cause.message
    if (typeof cause === 'string' && cause !== '') return cause
    const { code, cause: reason } = (cause ?? {}) as {
        code?: unknown
        cause?: unknown
    }
    if (typeof reason === 'string' && reason !== '') {
        return typeof code === 'string' ? `${code}: ${reason}` : reason
    }
    return "Couldn't read the preapproval"
}

/** `null` when scan has none; rejects when scan can't say. */
export async function readAmuletPreapproval<T>(
    sdk: AmuletPreapprovalReader<T>,
    partyId: PartyId
): Promise<T | null> {
    const preapproval = await sdk.amulet.preapproval.fetchQuick(partyId)
    // The SDK swallows scan's other errors as `undefined`.
    if (preapproval === undefined) {
        throw new Error("Couldn't read the Amulet preapproval from scan")
    }
    return preapproval
}

/**
 * The instrument the row shows among `candidates`: listed by the registry
 * at `registryUrl`, and by it only once.
 */
export function findRowInstrument<
    T extends { admin: string; id: string; registryUrl: string },
>(
    candidates: Iterable<T>,
    {
        registryPartyId,
        instrumentId,
        registryUrl,
    }: Pick<
        PreapprovalParams,
        'registryPartyId' | 'instrumentId' | 'registryUrl'
    >
): T {
    const wanted = normalizeRegistryUrl(registryUrl)
    const matches = Array.from(candidates).filter(
        (instrument) =>
            instrument.admin === registryPartyId &&
            instrument.id === instrumentId &&
            normalizeRegistryUrl(instrument.registryUrl) === wanted
    )
    if (matches.length === 0) {
        throw new Error(
            `Instrument ${instrumentId} of ${registryPartyId} is not in the network's registries at ${wanted}`
        )
    }
    if (matches.length > 1) {
        throw new Error(
            `${wanted} lists instrument ${instrumentId} of ${registryPartyId} more than once`
        )
    }
    return matches[0]!
}

/**
 * The command that moves the row to `enabled`, with its disclosed
 * contracts, or `null` when it is there. The Amulet SDK is only obtained
 * for an Amulet row.
 */
export async function preapprovalCommand<Create, Cancel, Disclosed>({
    kind,
    enabled,
    partyId,
    instrument,
    amuletSdk,
    utility,
}: {
    kind: PreapprovalKind
    enabled: boolean
    partyId: PartyId
    instrument: { admin: PartyId; id: string; registryUrl: string }
    amuletSdk: () => Promise<AmuletPreapprovalSdk<Create, Cancel, Disclosed>>
    utility: UtilityPreapprovalReads
}): Promise<[Create | Cancel | UtilityCommand, Disclosed[]] | null> {
    if (kind === 'amulet') {
        const sdk = await amuletSdk()
        const current = await readAmuletPreapproval(sdk, partyId)
        const parties = { receiver: partyId }
        if (enabled) {
            return current
                ? null
                : [await sdk.amulet.preapproval.command.create({ parties }), []]
        }
        if (!current) return null
        const [cancel, disclosed] = await sdk.amulet.preapproval.command.cancel(
            { parties }
        )
        return cancel ? [cancel, [...disclosed]] : null
    }
    const args = {
        receiver: partyId,
        // Asked afresh: the registry is the one the row shows.
        operator: await utility.operator(instrument.registryUrl),
        instrumentAdmin: instrument.admin,
        instrumentId: instrument.id,
    }
    const contract = findUtilityPreapproval(await utility.list(), args)
    if (enabled) {
        return contract ? null : [utilityPreapprovalCreateCommand(args), []]
    }
    return contract
        ? [
              utilityPreapprovalWithdrawCommand(
                  contract,
                  instrument.id,
                  partyId
              ),
              [],
          ]
        : null
}

/**
 * Each row's status for `partyId`. Amulet is read once, and only for an
 * Amulet row; a failed read fails its rows alone.
 */
export async function readPreapprovalStatuses({
    partyId,
    rows,
    amulet,
    ...utility
}: {
    partyId: PartyId
    rows: readonly PreapprovalRow[]
    /** Whether the party has an Amulet preapproval. */
    amulet: () => Promise<boolean>
} & UtilityPreapprovalReads): Promise<PreapprovalStatus[]> {
    const utilityRows = rows.filter(({ kind }) => kind === 'utility')
    const [amuletEnabled, utilityReads] = await Promise.all([
        rows.some(({ kind }) => kind === 'amulet')
            ? Promise.resolve()
                  .then(amulet)
                  .then(
                      (enabled) => ({ enabled }),
                      (cause: unknown) => ({ error: messageOf(cause) })
                  )
            : undefined,
        readUtilityPreapprovals(
            partyId,
            utilityRows.map((row) => ({
                registryUrl: row.registryUrl,
                instrumentAdmin: row.registryPartyId,
                instrumentId: row.instrument.id,
            })),
            utility
        ),
    ])
    return rows.map((row): PreapprovalStatus => {
        const status = {
            key: row.key,
            kind: row.kind,
            registryPartyId: row.registryPartyId,
            instrumentId: row.instrument.id,
        }
        if (row.kind === 'amulet') return { ...status, ...amuletEnabled! }
        const read = utilityReads[utilityRows.indexOf(row)]!
        if (read.status === 'rejected') {
            return { ...status, error: messageOf(read.reason) }
        }
        const contract = read.value
        return {
            ...status,
            enabled: contract !== null,
            ...(contract &&
                coversOtherInstruments(contract.payload, row.instrument.id) && {
                    coversOtherInstruments: true,
                }),
        }
    })
}
