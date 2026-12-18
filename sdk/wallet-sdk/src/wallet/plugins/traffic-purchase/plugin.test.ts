// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    ConversionRate,
    TrafficPurchaser,
} from '@canton-network/core-traffic-purchase'
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    expectTypeOf,
    it,
    vi,
} from 'vitest'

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

// The setup path reads the paymaster's contracts through the ledger namespace.
const ledger = {
    acsReader: { paginated: { raw: { readJsContracts: vi.fn() } } },
}

const pluginCtx = {
    ...mock.ctx,
    namespace: { token, ledger },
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

    it('registers configured only on an SDK extended with token', () => {
        // Only type-checked, never called.
        const register = (
            plain: SDKInterface,
            withToken: SDKInterface<'token'>
        ) => {
            const Configured = TrafficPurchasePlugin.configure({})
            // @ts-expect-error the plugin pays through the token namespace
            plain.registerPlugins([Configured])
            return withToken.registerPlugins([Configured]).trafficPurchase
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

    describe('getPaymasterTerms', () => {
        const disclosure = (contractId: string) => ({
            templateId: 'template',
            contractId,
            createdEventBlob: `blob-${contractId}`,
            synchronizerId: 'synchronizer',
        })

        const servedPurchaser = {
            trafficPurchaserId: 'served-tp-cid',
            paymaster: 'pm::1',
            paymasterReceiver: 'served-receiver::1',
            disclosedContracts: [disclosure('served-tp-cid')],
        }

        const servedRate = {
            conversionRateId: 'served-cr-cid',
            instrumentId: { admin: 'dso::1', id: 'Amulet' },
            conversionRate: '1048576',
            maxTrafficPerPurchase: '10485760',
            disclosedContracts: [disclosure('served-cr-cid')],
        }

        const termsParams = {
            paymasterApiUrl: 'http://paymaster.example',
            instrumentId: 'Amulet',
            registryUrl: 'http://example.com',
        }

        const servePaymaster = (rate: object = servedRate) =>
            vi.stubGlobal(
                'fetch',
                vi.fn(async (request: Request) =>
                    Response.json(
                        request.url.includes('/traffic-purchaser')
                            ? servedPurchaser
                            : rate
                    )
                )
            )

        afterEach(() => {
            vi.unstubAllGlobals()
        })

        it('returns the served terms', async () => {
            servePaymaster()

            await expect(
                plugin.getPaymasterTerms(termsParams)
            ).resolves.toEqual({
                trafficPurchaserCid: 'served-tp-cid',
                conversionRateCid: 'served-cr-cid',
                paymasterReceiver: 'served-receiver::1',
                conversionRate: '1048576',
                expiresAt: undefined,
                maxTrafficPerPurchase: '10485760',
                disclosedContracts: [
                    disclosure('served-tp-cid'),
                    disclosure('served-cr-cid'),
                ],
            })
        })

        it('spreads into purchaseTraffic in either mode', async () => {
            servePaymaster()
            token.v1.utxos.list.mockResolvedValue([holding('holding-1', '5')])
            const terms = await plugin.getPaymasterTerms(termsParams)
            const buyer = {
                purchaser: 'buyer::1',
                instrumentId: 'Amulet',
                registryUrl: 'http://example.com',
                targetAccount: 'buyer::1',
            }

            const [command, disclosed] = await plugin.purchaseTraffic({
                ...terms,
                ...buyer,
                trafficAmount: '2097152',
            })
            await plugin.purchaseTraffic({
                ...terms,
                ...buyer,
                inputUtxos: ['holding-1'],
            })

            expect(token.v1.transfer.factory).toHaveBeenCalledWith(
                expect.objectContaining({
                    recipient: 'served-receiver::1',
                    amount: '2',
                })
            )
            expect(command.ExerciseCommand.contractId).toBe('served-tp-cid')
            expect(disclosed.map((d) => d.contractId)).toEqual([
                'served-tp-cid',
                'served-cr-cid',
            ])
        })

        it('sends credentials only to a paymaster configured with them', async () => {
            servePaymaster()
            // AuthTokenProvider only hands out tokens that decode as a JWT.
            const jwt = `${btoa('{"alg":"none"}')}.${btoa('{"sub":"buyer"}')}.`
            const configured = new (TrafficPurchasePlugin.configure({
                paymasters: [
                    {
                        apiUrl: 'http://paymaster.example',
                        auth: { method: 'static', token: jwt },
                    },
                ],
            }))(pluginCtx)
            const authorization = () =>
                vi
                    .mocked(fetch)
                    .mock.calls.map(([request, init]) =>
                        new Request(request, init).headers.get('Authorization')
                    )

            await configured.getPaymasterTerms(termsParams)
            expect(authorization()).toEqual([`Bearer ${jwt}`, `Bearer ${jwt}`])

            vi.mocked(fetch).mockClear()
            await configured.getPaymasterTerms({
                ...termsParams,
                paymasterApiUrl: 'http://other-paymaster.example',
            })
            expect(authorization()).toEqual([null, null])
        })

        it('sends no cookies, and follows no redirect with a token', async () => {
            servePaymaster()
            const configured = new (TrafficPurchasePlugin.configure({
                paymasters: [
                    {
                        apiUrl: 'http://paymaster.example',
                        auth: { getAccessToken: async () => 'api-key' },
                    },
                ],
            }))(pluginCtx)
            const requestInits = () =>
                vi.mocked(fetch).mock.calls.map(([, init]) => ({
                    credentials: init?.credentials,
                    redirect: init?.redirect,
                }))

            await configured.getPaymasterTerms(termsParams)
            expect(requestInits()).toEqual([
                { credentials: 'omit', redirect: 'error' },
                { credentials: 'omit', redirect: 'error' },
            ])

            vi.mocked(fetch).mockClear()
            await plugin.getPaymasterTerms(termsParams)
            expect(requestInits()).toEqual([
                { credentials: 'omit', redirect: 'follow' },
                { credentials: 'omit', redirect: 'follow' },
            ])
        })

        it('sends an opaque token from a configured provider', async () => {
            servePaymaster()
            const configured = new (TrafficPurchasePlugin.configure({
                paymasters: [
                    {
                        apiUrl: 'http://paymaster.example',
                        auth: { getAccessToken: async () => 'api-key' },
                    },
                ],
            }))(pluginCtx)

            await configured.getPaymasterTerms(termsParams)

            expect(
                vi
                    .mocked(fetch)
                    .mock.calls.map(([request, init]) =>
                        new Request(request, init).headers.get('Authorization')
                    )
            ).toEqual(['Bearer api-key', 'Bearer api-key'])
        })

        it.each([
            ['an empty body', {}],
            ['a null body', null],
            [
                'a rate without its conversionRate',
                {
                    conversionRateId: 'served-cr-cid',
                    instrumentId: { admin: 'dso::1', id: 'Amulet' },
                    disclosedContracts: [],
                },
            ],
        ])('reports a rate served as %s as Unexpected', async (_, rate) => {
            vi.stubGlobal(
                'fetch',
                vi.fn(async (request: Request) =>
                    Response.json(
                        request.url.includes('/traffic-purchaser')
                            ? servedPurchaser
                            : rate
                    )
                )
            )
            rejectOnError()

            await expect(plugin.getPaymasterTerms(termsParams)).rejects.toThrow(
                'rejected'
            )
            expect(mock.ctx.error.throw).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: expect.stringContaining('unexpected body'),
                    type: 'Unexpected',
                })
            )
        })

        it('rejects a served rate for another instrument', async () => {
            servePaymaster({
                ...servedRate,
                instrumentId: { admin: 'other::1', id: 'Amulet' },
            })
            rejectOnError()

            await expect(plugin.getPaymasterTerms(termsParams)).rejects.toThrow(
                'rejected'
            )
            expect(mock.ctx.error.throw).toHaveBeenCalledWith(
                expect.objectContaining({ type: 'Unexpected' })
            )
        })

        it('reports a paymaster without a rate for the instrument as NotFound', async () => {
            vi.stubGlobal(
                'fetch',
                vi.fn(async (request: Request) =>
                    request.url.includes('/traffic-purchaser')
                        ? Response.json(servedPurchaser)
                        : Response.json({}, { status: 404 })
                )
            )
            rejectOnError()

            await expect(plugin.getPaymasterTerms(termsParams)).rejects.toThrow(
                'rejected'
            )
            expect(mock.ctx.error.throw).toHaveBeenCalledWith(
                expect.objectContaining({ type: 'NotFound' })
            )
        })

        it.each([
            [401, 'Unauthenticated'],
            [403, 'Unauthorized'],
        ])('reports a paymaster %i as %s', async (status, type) => {
            vi.stubGlobal(
                'fetch',
                vi.fn(async () => Response.json({}, { status }))
            )
            rejectOnError()

            await expect(plugin.getPaymasterTerms(termsParams)).rejects.toThrow(
                'rejected'
            )
            expect(mock.ctx.error.throw).toHaveBeenCalledWith(
                expect.objectContaining({ type })
            )
        })

        it('reports a paymaster error with the response body as its cause', async () => {
            const body = { error: 'paymaster is down' }
            vi.stubGlobal(
                'fetch',
                vi.fn(async () => Response.json(body, { status: 500 }))
            )
            rejectOnError()

            await expect(plugin.getPaymasterTerms(termsParams)).rejects.toThrow(
                'rejected'
            )
            expect(mock.ctx.error.throw).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: expect.stringContaining('answered 500 for GET'),
                    type: 'Unexpected',
                    originalError: expect.objectContaining({
                        status: 500,
                        cause: body,
                    }),
                })
            )
        })
    })

    describe('setup', () => {
        const paymaster = 'paymaster::1'
        const instrumentId = { admin: 'dso::1', id: 'Amulet' }
        const purchaserContract = {
            templateId: TrafficPurchaser.templateId,
            contractId: 'tp-1',
            createArgument: { paymaster, paymasterReceiver: paymaster },
            createdEventBlob: 'blob-tp-1',
            synchronizerId: 'synchronizer',
        }
        const rateContract = {
            templateId: ConversionRate.templateId,
            contractId: 'cr-1',
            createArgument: {
                paymaster,
                instrumentId,
                conversionRate: '1048576.0000000000',
            },
            createdEventBlob: 'blob-cr-1',
            synchronizerId: 'synchronizer',
        }
        const setupParams = {
            paymaster,
            conversionRates: [{ instrumentId, conversionRate: '1048576' }],
        }

        const serveContracts = (contracts: object[]) =>
            ledger.acsReader.paginated.raw.readJsContracts.mockResolvedValue(
                contracts
            )

        it('plans the purchaser and the rate on an empty ledger', async () => {
            const read = serveContracts([])

            const plan = await plugin.setup(setupParams)

            expect(read).toHaveBeenCalledWith({
                parties: [paymaster],
                templateIds: [
                    TrafficPurchaser.templateId,
                    ConversionRate.templateId,
                ],
                filterByParty: true,
                continueUntilCompletion: true,
            })
            expect(plan.trafficPurchaser).toEqual({ status: 'created' })
            expect(plan.conversionRates).toEqual([
                { instrumentId, status: 'created' },
            ])
            expect(plan.commands).toHaveLength(2)
            expect(plan.disclosedContracts).toEqual([])
        })

        it('plans nothing, and discloses both, when the ledger already matches', async () => {
            serveContracts([purchaserContract, rateContract])

            const plan = await plugin.setup(setupParams)

            expect(plan.commands).toEqual([])
            expect(plan.disclosedContracts).toEqual([
                {
                    templateId: TrafficPurchaser.templateId,
                    contractId: 'tp-1',
                    createdEventBlob: 'blob-tp-1',
                    synchronizerId: 'synchronizer',
                },
                {
                    templateId: ConversionRate.templateId,
                    contractId: 'cr-1',
                    createdEventBlob: 'blob-cr-1',
                    synchronizerId: 'synchronizer',
                },
            ])
        })

        it('refuses params that cannot converge before reading the ledger', async () => {
            const read = serveContracts([])
            rejectOnError()

            await expect(
                plugin.setup({ paymaster, conversionRates: [] })
            ).rejects.toThrow('rejected')
            expect(mock.ctx.error.throw).toHaveBeenCalledWith(
                expect.objectContaining({ type: 'BadRequest' })
            )
            expect(read).not.toHaveBeenCalled()
        })

        it('reads the setup that is live on the ledger', async () => {
            serveContracts([purchaserContract, rateContract])

            await expect(plugin.readTrafficSetup(paymaster)).resolves.toEqual({
                trafficPurchasers: [
                    { contractId: 'tp-1', paymasterReceiver: paymaster },
                ],
                conversionRates: [
                    {
                        contractId: 'cr-1',
                        instrumentId,
                        conversionRate: '1048576.0000000000',
                    },
                ],
            })
        })

        it('reports two purchasers as they are, where setup refuses', async () => {
            const second = { ...purchaserContract, contractId: 'tp-2' }
            serveContracts([purchaserContract, second, rateContract])

            const live = await plugin.readTrafficSetup(paymaster)
            expect(
                live.trafficPurchasers.map((purchaser) => purchaser.contractId)
            ).toEqual(['tp-1', 'tp-2'])

            rejectOnError()
            await expect(plugin.setup(setupParams)).rejects.toThrow('rejected')
        })

        it('refuses a ConversionRate it cannot decode as unexpected', async () => {
            serveContracts([
                purchaserContract,
                { ...rateContract, createArgument: { paymaster } },
            ])
            rejectOnError()

            await expect(plugin.readTrafficSetup(paymaster)).rejects.toThrow(
                'rejected'
            )
            expect(mock.ctx.error.throw).toHaveBeenCalledWith(
                expect.objectContaining({ type: 'Unexpected' })
            )
        })
    })
})
