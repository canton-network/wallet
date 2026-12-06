// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { AbstractLedgerProvider } from '@canton-network/core-provider-ledger'
import {
    fetchUtilityOperator,
    listUtilityPreapprovals,
} from '@canton-network/core-token-standard-service'
import type { PartyId } from '@canton-network/core-types'
import {
    findRowInstrument,
    preapprovalCommand,
    preapprovalKey,
    preapprovalKind,
    preapprovalRows,
    readAmuletPreapproval,
    readPreapprovalStatuses,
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

/** Whether the wallet says the user declined the transaction. */
const isUserRejection = (cause: unknown) =>
    (cause as { code?: unknown } | null)?.code ===
    dappSdk.errorCodes.provider.userRejectedRequest

/**
 * The shared Amulet hooks' client: the wallet SDK for Amulet and the
 * utility preapproval functions for the registries, with the transactions
 * sent to the wallet through the dApp provider. `pending` keeps each
 * toggle from before it is submitted until the status shows it, and
 * outlives the client.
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

    const utilityReads = (partyId: PartyId) => ({
        operator: fetchUtilityOperator,
        list: () => listUtilityPreapprovals(ledger(), partyId),
    })

    const toggle =
        (enabled: boolean) =>
        async (params: PreapprovalParams): Promise<void> => {
            const { partyId } = params
            const instrument = findRowInstrument(
                instruments.get(params.registryPartyId) ?? [],
                params
            )
            const key = preapprovalKey(
                instrument.registryUrl,
                instrument.admin,
                instrument.id
            )
            // Before the write, so that a read meanwhile waits for it. A
            // failed save stops the write before anything is submitted.
            await pending.record(partyId, key, enabled)
            const forget = () => pending.forget(partyId, key).catch(() => {})
            let command: PreparedCommand | null
            try {
                command = await preapprovalCommand({
                    kind: preapprovalKind(instrument, amuletRegistryUrl),
                    enabled,
                    partyId,
                    instrument,
                    amuletSdk: async () => sdk,
                    utility: utilityReads(partyId),
                })
            } catch (cause) {
                await forget()
                throw cause
            }
            if (!command) return forget()
            try {
                await submitViaProvider(command, partyId)
            } catch (cause) {
                // The user declining means nothing was submitted. Any other
                // error leaves the outcome unknown, so the toggle waits.
                if (isUserRejection(cause)) await forget()
                throw cause
            }
        }

    async function status(partyId: PartyId): Promise<PreapprovalStatus[]> {
        const statuses = await readPreapprovalStatuses({
            partyId,
            rows: preapprovalRows(instruments, amuletRegistryUrl),
            amulet: async () =>
                (await readAmuletPreapproval(sdk, partyId)) !== null,
            ...utilityReads(partyId),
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
