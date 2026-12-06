// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { AbstractLedgerProvider } from '@canton-network/core-provider-ledger'
import {
    fetchUtilityOperator,
    findUtilityPreapproval,
    utilityPreapprovalCreateCommand,
    utilityPreapprovalWithdrawCommand,
} from '@canton-network/core-token-standard-service'
import type { PartyId } from '@canton-network/core-types'
import {
    preapprovalKey,
    preapprovalKind,
    preapprovalRows,
    type AmuletClient,
    type PreapprovalParams,
    type PreapprovalPending,
    type PreapprovalStatus,
    type RegistryInstrument,
    type RegistryInstrumentsByAdmin,
} from '@canton-network/core-wallet-ui-components/react/token'
import * as dappSdk from '@canton-network/dapp-sdk'
import type { PreparedCommand } from '@canton-network/wallet-sdk'
import { submitViaProvider } from '@lib/submit'

import type { ReadyWalletSdk } from '../hooks/useWalletSdk.ts'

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
    // A registry's operator party doesn't change.
    const operators = new Map<string, PartyId>()

    const operatorOf = async (registryUrl: string) => {
        const known = operators.get(registryUrl)
        if (known) return known
        const operator = await fetchUtilityOperator(registryUrl)
        operators.set(registryUrl, operator)
        return operator
    }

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

    const utilityPreapproval = async (
        partyId: PartyId,
        instrument: RegistryInstrument
    ) => {
        const args = {
            receiver: partyId,
            operator: await operatorOf(instrument.registryUrl),
            instrumentAdmin: instrument.admin,
            instrumentId: instrument.id,
        }
        return { args, contract: await findUtilityPreapproval(ledger(), args) }
    }

    const instrumentOf = ({
        registryPartyId,
        instrumentId,
    }: PreapprovalParams) => {
        const instrument = instruments
            .get(registryPartyId)
            ?.find(({ id }) => id === instrumentId)
        if (!instrument) {
            throw new Error(
                `Instrument ${instrumentId} of ${registryPartyId} is not in the configured registries`
            )
        }
        return instrument
    }

    const toggle =
        (enabled: boolean) =>
        async (params: PreapprovalParams): Promise<void> => {
            const submit = async (
                command: PreparedCommand | null,
                partyId: PartyId
            ) => {
                if (!command) return
                await submitViaProvider(command, partyId)
                await pending.record(
                    partyId,
                    preapprovalKey(params.registryPartyId, params.instrumentId),
                    enabled
                )
            }
            const { partyId } = params
            const instrument = instrumentOf(params)
            if (preapprovalKind(instrument, amuletRegistryUrl) === 'amulet') {
                const current = await amuletPreapproval(partyId)
                if (enabled) {
                    if (current) return
                    const create = await sdk.amulet.preapproval.command.create({
                        parties: { receiver: partyId },
                    })
                    return submit([create, []], partyId)
                }
                if (!current) return
                const [cancel, disclosedContracts] =
                    await sdk.amulet.preapproval.command.cancel({
                        parties: { receiver: partyId },
                    })
                return submit(
                    cancel ? [cancel, [...disclosedContracts]] : null,
                    partyId
                )
            }
            const { args, contract } = await utilityPreapproval(
                partyId,
                instrument
            )
            if (enabled) {
                return submit(
                    contract
                        ? null
                        : [utilityPreapprovalCreateCommand(args), []],
                    partyId
                )
            }
            return submit(
                contract
                    ? [utilityPreapprovalWithdrawCommand(contract, partyId), []]
                    : null,
                partyId
            )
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
                async status(partyId) {
                    // One Amulet preapproval covers the party.
                    let amuletEnabled: Promise<boolean> | undefined
                    const statuses = await Promise.all(
                        preapprovalRows(instruments, amuletRegistryUrl).map(
                            async (row): Promise<PreapprovalStatus> => {
                                const status = {
                                    key: row.key,
                                    kind: row.kind,
                                    registryPartyId: row.registryPartyId,
                                    instrumentId: row.instrument.id,
                                }
                                try {
                                    const enabled =
                                        row.kind === 'amulet'
                                            ? await (amuletEnabled ??=
                                                  amuletPreapproval(
                                                      partyId
                                                  ).then((p) => p !== null))
                                            : (
                                                  await utilityPreapproval(
                                                      partyId,
                                                      row.instrument
                                                  )
                                              ).contract !== null
                                    return { ...status, enabled }
                                } catch (cause) {
                                    return {
                                        ...status,
                                        error:
                                            cause instanceof Error
                                                ? cause.message
                                                : String(cause),
                                    }
                                }
                            }
                        )
                    )
                    return pending.annotate(partyId, statuses)
                },
                enable: toggle(true),
                disable: toggle(false),
            },
        },
    }
}
