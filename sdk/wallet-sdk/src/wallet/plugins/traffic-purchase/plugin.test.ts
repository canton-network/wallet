// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { beforeEach, describe, expect, it, vi } from 'vitest'

import * as mock from '../../__tests__/mocks.ts'
import { SDK } from '../../index.ts'
import type { SDKPluginContext } from '../../init/plugin.ts'
import { TrafficPurchasePlugin, trafficPurchasePlugin } from './plugin.ts'
import type { PurchaseTrafficParams, TrafficPurchaseConfig } from './types.ts'

// A registry stub that answers just enough for the purchase path: it lists one
// asset, hands back a holding to spend, and settles the payment as a one-step
// transfer.
const tokenStandardService = vi.hoisted(() => ({
    registriesToAssets: vi.fn(),
    listContractsByInterface: vi.fn(),
    core: { getInputHoldingsCids: vi.fn() },
    transfer: { fetchTransferFactoryChoiceContext: vi.fn() },
}))

vi.mock('@canton-network/core-token-standard-service', async (original) => ({
    ...(await original()),
    TokenStandardService: class {
        static isHoldingLocked = () => false
        constructor() {
            return tokenStandardService
        }
    },
}))

const config: TrafficPurchaseConfig = {
    auth: mock.tokenProviderConfig,
    registries: ['http://example.com'],
}

const pluginCtx: SDKPluginContext = { ...mock.ctx, namespace: {} as never }

const baseParams = {
    purchaser: 'buyer::1',
    trafficPurchaserCid: 'tp-cid',
    conversionRateCid: 'cr-cid',
    paymasterReceiver: 'pm::1',
    instrumentId: 'Amulet',
    registryUrl: 'http://example.com',
    targetAccount: 'buyer::1',
}

const params: PurchaseTrafficParams = {
    ...baseParams,
    trafficAmount: '1048576',
    conversionRate: '1048576',
}

// Without trafficAmount/conversionRate, i.e. "spend the holdings in full".
const spendAllParams: PurchaseTrafficParams = {
    ...baseParams,
    inputUtxos: ['holding-1'],
}

// The shared error handler mock only records calls; make the next one throw
// so a rejected call stops where production code would.
const rejectOnError = () =>
    vi.mocked(mock.ctx.error.throw).mockImplementationOnce(() => {
        throw new Error('rejected')
    })

describe('TrafficPurchasePlugin', () => {
    let plugin: TrafficPurchasePlugin

    beforeEach(() => {
        vi.clearAllMocks()
        tokenStandardService.registriesToAssets.mockResolvedValue([
            {
                id: 'Amulet',
                admin: 'dso::1',
                registryUrl: 'http://example.com',
            },
        ])
        tokenStandardService.core.getInputHoldingsCids.mockResolvedValue([
            'holding-1',
        ])
        tokenStandardService.transfer.fetchTransferFactoryChoiceContext.mockResolvedValue(
            {
                factoryId: 'factory-1',
                transferKind: 'transfer',
                choiceContext: {
                    choiceContextData: { values: { k: 'v' } },
                    disclosedContracts: [],
                },
            }
        )
        plugin = new TrafficPurchasePlugin(pluginCtx, config)
    })

    it('registers as sdk.trafficPurchase', async () => {
        mock.ledgerProvider.request.mockResolvedValueOnce({
            user: { id: 'test-user-id' },
        })
        const sdk = await SDK.create({
            ledgerProvider: mock.ledgerProvider as never,
        })

        const extended = sdk.registerPlugins([trafficPurchasePlugin(config)])

        expect(extended.trafficPurchase).toBeInstanceOf(TrafficPurchasePlugin)
    })

    it('builds the PurchaseCredits exercise command', async () => {
        const [command, disclosed] = await plugin.purchaseTraffic(params)

        expect(command.ExerciseCommand.choice).toBe(
            'TrafficPurchaser_PurchaseCredits'
        )
        expect(command.ExerciseCommand.contractId).toBe('tp-cid')
        expect(command.ExerciseCommand.choiceArgument).toEqual(
            expect.objectContaining({
                purchaser: 'buyer::1',
                requestedTrafficAmount: '1048576',
                transferFactoryCid: 'factory-1',
            })
        )
        expect(Array.isArray(disclosed)).toBe(true)
    })

    it('looks up the registries once', async () => {
        await plugin.purchaseTraffic(params)
        await plugin.purchaseTraffic(params)

        expect(tokenStandardService.registriesToAssets).toHaveBeenCalledOnce()
    })

    it.each(['0', '-5', '1.5', '007', '1e6'])(
        'rejects trafficAmount %s',
        async (trafficAmount) => {
            rejectOnError()

            await expect(
                plugin.purchaseTraffic({ ...params, trafficAmount })
            ).rejects.toThrow('rejected')
            expect(mock.ctx.error.throw).toHaveBeenCalledWith(
                expect.objectContaining({ type: 'BadRequest' })
            )
        }
    )

    it('spends the offered holdings in full when no trafficAmount is given', async () => {
        tokenStandardService.listContractsByInterface.mockResolvedValue([
            {
                contractId: 'holding-1',
                interfaceViewValue: {
                    amount: '5',
                    instrumentId: { id: 'Amulet', admin: 'dso::1' },
                },
            },
        ])

        const [command] = await plugin.purchaseTraffic(spendAllParams)

        expect(command.ExerciseCommand.choiceArgument).toEqual(
            expect.objectContaining({
                // null tells the choice to spend the holdings in full.
                requestedTrafficAmount: null,
                holdingCids: ['holding-1'],
            })
        )
    })

    it('refuses to spend in full without named holdings', async () => {
        rejectOnError()

        await expect(
            plugin.purchaseTraffic({ ...spendAllParams, inputUtxos: [] })
        ).rejects.toThrow('rejected')

        expect(mock.ctx.error.throw).toHaveBeenCalledWith(
            expect.objectContaining({ type: 'BadRequest' })
        )
    })
})
