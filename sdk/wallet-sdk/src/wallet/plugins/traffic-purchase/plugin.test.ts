// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest'

import * as mock from '../../__tests__/mocks.ts'
import type { SDKInterface } from '../../index.ts'
import type { SDKPluginContext } from '../../init/plugin.ts'
import { TrafficPurchasePlugin } from './plugin.ts'
import type { PurchaseTrafficParams } from './types.ts'

// A token namespace that answers just enough for the purchase path: it hands
// back a holding to spend and settles the payment as a one-step transfer.
const token = {
    find: vi.fn(),
    v1: {
        transfer: { factory: vi.fn() },
        utxos: { list: vi.fn() },
    },
}

const pluginCtx = {
    ...mock.ctx,
    namespace: { token },
} as unknown as SDKPluginContext<'token'>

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
        token.v1.transfer.factory.mockResolvedValue({
            factoryId: 'factory-1',
            transferKind: 'direct',
            transfer: { inputHoldingCids: ['holding-1'] },
            context: { values: { k: 'v' } },
            disclosedContracts: [],
        })
        token.find.mockResolvedValue({ id: 'Amulet', admin: 'dso::1' })
        plugin = new TrafficPurchasePlugin(pluginCtx)
    })

    it('registers only on an SDK extended with token', () => {
        // Only type-checked, never called.
        const register = (
            plain: SDKInterface,
            withToken: SDKInterface<'token'>
        ) => {
            // @ts-expect-error the plugin pays through the token namespace
            plain.registerPlugins([TrafficPurchasePlugin])
            return withToken.registerPlugins([TrafficPurchasePlugin])
                .trafficPurchase
        }

        expectTypeOf(register).returns.toEqualTypeOf<TrafficPurchasePlugin>()
    })

    it('builds the PurchaseCredits exercise command', async () => {
        const [command, disclosed] = await plugin.purchaseTraffic(params)

        expect(token.v1.transfer.factory).toHaveBeenCalledWith(
            expect.objectContaining({
                sender: 'buyer::1',
                recipient: 'pm::1',
                amount: '1',
                instrumentId: 'Amulet',
            })
        )
        expect(command.ExerciseCommand.choice).toBe(
            'TrafficPurchaser_PurchaseCredits'
        )
        expect(command.ExerciseCommand.contractId).toBe('tp-cid')
        expect(command.ExerciseCommand.choiceArgument).toEqual(
            expect.objectContaining({
                purchaser: 'buyer::1',
                requestedTrafficAmount: '1048576',
                transferFactoryCid: 'factory-1',
                holdingCids: ['holding-1'],
                transferExtraArgs: {
                    context: { values: { k: 'v' } },
                    meta: { values: {} },
                },
            })
        )
        expect(Array.isArray(disclosed)).toBe(true)
    })

    it('rejects a registry that would settle as an offer', async () => {
        token.v1.transfer.factory.mockResolvedValueOnce({
            factoryId: 'factory-1',
            transferKind: 'offer',
            transfer: { inputHoldingCids: [] },
            context: { values: {} },
            disclosedContracts: [],
        })
        rejectOnError()

        await expect(plugin.purchaseTraffic(params)).rejects.toThrow('rejected')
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

    const holding = (
        contractId: string,
        amount: string,
        { owner = 'buyer::1', admin = 'dso::1' } = {}
    ) => ({
        contractId,
        interfaceViewValue: {
            owner,
            amount,
            instrumentId: { id: 'Amulet', admin },
        },
    })

    it('spends the named holdings in full when no trafficAmount is given', async () => {
        token.v1.utxos.list.mockResolvedValue([
            holding('holding-1', '5'),
            holding('holding-2', '7'),
        ])

        const [command] = await plugin.purchaseTraffic(spendAllParams)

        expect(token.find).toHaveBeenCalledWith('Amulet', 'http://example.com')
        expect(token.v1.transfer.factory).toHaveBeenCalledWith(
            expect.objectContaining({ amount: '5', inputUtxos: ['holding-1'] })
        )
        expect(command.ExerciseCommand.choiceArgument).toEqual(
            expect.objectContaining({
                // null tells the choice to spend the holdings in full.
                requestedTrafficAmount: null,
            })
        )
    })

    it('leaves out named holdings of another registry or owner when spending in full', async () => {
        token.v1.utxos.list.mockResolvedValue([
            holding('holding-1', '5'),
            holding('holding-2', '7', { admin: 'other-registry::1' }),
            holding('holding-3', '11', { owner: 'someone-else::1' }),
        ])

        await plugin.purchaseTraffic({
            ...spendAllParams,
            inputUtxos: ['holding-1', 'holding-2', 'holding-3'],
        })

        expect(token.v1.transfer.factory).toHaveBeenCalledWith(
            expect.objectContaining({ amount: '5', inputUtxos: ['holding-1'] })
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
