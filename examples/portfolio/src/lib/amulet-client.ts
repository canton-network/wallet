// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { AbstractLedgerProvider } from '@canton-network/core-provider-ledger'
import {
    coversOtherInstruments,
    fetchUtilityOperator,
    findUtilityPreapproval,
    listUtilityPreapprovals,
    readUtilityPreapprovals,
    utilityPreapprovalCreateCommand,
    utilityPreapprovalWithdrawCommand,
} from '@canton-network/core-token-standard-service'
import type { PartyId } from '@canton-network/core-types'
import {
    normalizeRegistryUrl,
    preapprovalKey,
    preapprovalKind,
    preapprovalRows,
    type AmuletClient,
    type PreapprovalParams,
    type PreapprovalPending,
    type PreapprovalStatus,
    type RegistryInstrumentsByAdmin,
} from '@canton-network/core-wallet-ui-components/react/token'
import * as dappSdk from '@canton-network/dapp-sdk'
import type { PreparedCommand } from '@canton-network/wallet-sdk'
import { submitViaProvider } from '@lib/submit'

import type { ReadyWalletSdk } from '../hooks/useWalletSdk.ts'

const messageOf = (cause: unknown) =>
    cause instanceof Error ? cause.message : String(cause)

/**
 * The shared Amulet hooks' client: the wallet SDK for Amulet and the
 * utility preapproval functions for the registries, with the transactions
 * sent to the wallet through the dApp provider. `pending` keeps the
 * toggles that executed until the status shows them, and outlives the
 * client.
 */
export function createPortfolioAmuletClient({
    sdk,
    amuletRegistryUrl,
    instruments,
    pending,
}: {
    sdk: ReadyWalletSdk
    amuletRegistryUrl: string
    instruments: RegistryInstrumentsByAdmin
    pending: PreapprovalPending
}): AmuletClient {
    const ledger = () => {
        const provider = dappSdk.getConnectedProvider()
        if (!provider) throw new Error('Dapp provider is not available')
        return provider as unknown as AbstractLedgerProvider
    }

    /** `null` when scan has none; rejects when scan can't say. */
    const amuletPreapproval = async (partyId: PartyId) => {
        const preapproval = await sdk.amulet.preapproval.fetchQuick(partyId)
        // The SDK swallows scan's other errors as `undefined`.
        if (preapproval === undefined) {
            throw new Error("Couldn't read the Amulet preapproval from scan")
        }
        return preapproval
    }

    /** The instrument the row shows, listed once by its registry. */
    const instrumentOf = ({
        registryPartyId,
        instrumentId,
        registryUrl,
    }: PreapprovalParams) => {
        const wanted = normalizeRegistryUrl(registryUrl)
        const matches = (instruments.get(registryPartyId) ?? []).filter(
            (instrument) =>
                instrument.id === instrumentId &&
                normalizeRegistryUrl(instrument.registryUrl) === wanted
        )
        if (matches.length !== 1) {
            throw new Error(
                matches.length === 0
                    ? `Instrument ${instrumentId} of ${registryPartyId} is not in the configured registry ${wanted}`
                    : `${wanted} lists instrument ${instrumentId} of ${registryPartyId} more than once`
            )
        }
        return matches[0]!
    }

    /** The command that moves the row to `enabled`, or `null` if it is there. */
    const commandFor = async (
        params: PreapprovalParams,
        enabled: boolean
    ): Promise<PreparedCommand | null> => {
        const { partyId } = params
        const instrument = instrumentOf(params)
        if (preapprovalKind(instrument, amuletRegistryUrl) === 'amulet') {
            const current = await amuletPreapproval(partyId)
            if (enabled) {
                if (current) return null
                const create = await sdk.amulet.preapproval.command.create({
                    parties: { receiver: partyId },
                })
                return [create, []]
            }
            if (!current) return null
            const [cancel, disclosed] =
                await sdk.amulet.preapproval.command.cancel({
                    parties: { receiver: partyId },
                })
            return cancel ? [cancel, [...disclosed]] : null
        }
        const args = {
            receiver: partyId,
            operator: await fetchUtilityOperator(instrument.registryUrl),
            instrumentAdmin: instrument.admin,
            instrumentId: instrument.id,
        }
        const contract = findUtilityPreapproval(
            await listUtilityPreapprovals(ledger(), partyId),
            args
        )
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

    const toggle =
        (enabled: boolean) =>
        async (params: PreapprovalParams): Promise<void> => {
            const command = await commandFor(params, enabled)
            if (!command) return
            await submitViaProvider(command, params.partyId)
            await pending.record(
                params.partyId,
                preapprovalKey(
                    params.registryUrl,
                    params.registryPartyId,
                    params.instrumentId
                ),
                enabled
            )
        }

    async function status(partyId: PartyId): Promise<PreapprovalStatus[]> {
        const rows = preapprovalRows(instruments, amuletRegistryUrl)
        const utilityRows = rows.filter(({ kind }) => kind === 'utility')
        const [amuletEnabled, utilityReads] = await Promise.all([
            rows.some(({ kind }) => kind === 'amulet')
                ? amuletPreapproval(partyId).then(
                      (preapproval) => ({ enabled: preapproval !== null }),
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
                {
                    list: () => listUtilityPreapprovals(ledger(), partyId),
                    operator: fetchUtilityOperator,
                }
            ),
        ])
        const statuses = rows.map((row): PreapprovalStatus => {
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
                    coversOtherInstruments(
                        contract.payload,
                        row.instrument.id
                    ) && { coversOtherInstruments: true }),
            }
        })
        return pending.annotate(partyId, statuses)
    }

    return {
        amulet: {
            registryUrl: async () => amuletRegistryUrl,
            isDevNet: () => sdk.amulet.isDevNet(),
            async tap({ partyId, amount }) {
                await submitViaProvider(
                    await sdk.amulet.tap(partyId, amount),
                    partyId
                )
            },
            preapproval: {
                status,
                enable: toggle(true),
                disable: toggle(false),
            },
        },
    }
}
