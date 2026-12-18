// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    errorCodes,
    JsonRpcError,
    rpcErrors,
} from '@canton-network/core-rpc-errors'
import {
    CallbackTransport,
    jsonRpcResponse,
} from '@canton-network/core-rpc-transport'
import type {
    EventListener,
    Provider,
} from '@canton-network/core-splice-provider'
import { WalletEvent } from '@canton-network/core-types'
import type {
    AccountsChangedEvent,
    ConnectResult,
    LedgerApiResult,
    ListAccountsResult,
    MessageSignatureEvent,
    PrepareExecuteAndWaitResult,
    PrepareExecuteParams,
    RpcTypes as DappRpcTypes,
    SignMessageParams,
    SignMessageResult,
    StatusEvent,
    TxChangedEvent,
} from '@canton-network/core-wallet-dapp-rpc-client'
import type { ProviderAdapter } from '@canton-network/core-wallet-discovery'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
    makeMockProvider as makeBaseMockProvider,
    type MockProvider,
} from './__tests__/test-utils.ts'
import { ExtensionAdapter } from './adapter/extension-adapter.ts'
import defaultGatewayList from './gateways.json'
import {
    DappSDK,
    connect,
    disconnect,
    getConnectedProvider,
    init,
    isConnected,
    ledgerApi,
    listAccounts,
    onAccountsChanged,
    onConnected,
    onMessageSignature,
    onStatusChanged,
    onTxChanged,
    open,
    prepareExecute,
    prepareExecuteAndWait,
    removeOnAccountsChanged,
    removeOnConnected,
    removeOnMessageSignature,
    removeOnStatusChanged,
    removeOnTxChanged,
    sdk,
    status,
} from './sdk.ts'
import * as storage from './storage.ts'

const {
    mockRequestAnnouncedProviders,
    mockNotifyWalletPickerConnected,
    mockNotifyWalletPickerError,
    mockWaitForWalletPickerRetrySelection,
    mockIsWalletPickerOpen,
    mockClearAllLocalState,
    remoteAdapterInstances,
    RemoteAdapterMock,
    setRemoteProviderFactory,
} = vi.hoisted(() => {
    const remoteAdapterInstances: Array<{
        providerId: string
        rpcUrl: string
        name: string
        provider: ReturnType<typeof vi.fn>
    }> = []

    let createRemoteProvider: (() => unknown) | undefined

    const setRemoteProviderFactory = (factory: () => unknown) => {
        createRemoteProvider = factory
    }

    class RemoteAdapterMock {
        readonly providerId: string
        readonly name: string
        readonly type = 'remote' as const
        readonly rpcUrl: string
        readonly icon: string | undefined
        readonly provider: ReturnType<typeof vi.fn>
        readonly detect: ReturnType<typeof vi.fn>
        readonly teardown: ReturnType<typeof vi.fn>

        constructor(config: {
            providerId?: string | undefined
            rpcUrl: string
            name: string
            icon?: string | undefined
        }) {
            this.providerId = config.providerId ?? `remote:${config.rpcUrl}`
            this.name = config.name
            this.rpcUrl = config.rpcUrl
            this.icon = config.icon
            this.provider = vi.fn(() => {
                if (!createRemoteProvider) {
                    throw new Error('Remote provider factory not configured')
                }
                return createRemoteProvider()
            })
            this.detect = vi.fn().mockResolvedValue(true)
            this.teardown = vi.fn()
            remoteAdapterInstances.push({
                providerId: this.providerId,
                rpcUrl: this.rpcUrl,
                name: this.name,
                provider: this.provider,
            })
        }

        getInfo() {
            return {
                providerId: this.providerId,
                name: this.name,
                type: this.type,
                url: this.rpcUrl,
                reuseGlobalWalletPopup: true,
            }
        }
    }

    return {
        mockRequestAnnouncedProviders: vi.fn(),
        mockNotifyWalletPickerConnected: vi.fn(),
        mockNotifyWalletPickerError: vi.fn(),
        mockWaitForWalletPickerRetrySelection: vi.fn(),
        mockIsWalletPickerOpen: vi.fn(),
        mockClearAllLocalState: vi.fn(),
        remoteAdapterInstances,
        RemoteAdapterMock,
        setRemoteProviderFactory,
    }
})

vi.mock('./announce-discovery.ts', () => ({
    requestAnnouncedProviders: mockRequestAnnouncedProviders,
}))

vi.mock('./util.ts', () => ({
    clearAllLocalState: mockClearAllLocalState,
}))

vi.mock('./adapter/remote-adapter.ts', () => ({
    RemoteAdapter: RemoteAdapterMock,
}))

vi.mock('@canton-network/core-wallet-ui-components', async (importOriginal) => {
    const actual =
        await importOriginal<
            typeof import('@canton-network/core-wallet-ui-components')
        >()
    return {
        ...actual,
        notifyWalletPickerConnected: mockNotifyWalletPickerConnected,
        notifyWalletPickerError: mockNotifyWalletPickerError,
        waitForWalletPickerRetrySelection:
            mockWaitForWalletPickerRetrySelection,
        isWalletPickerOpen: mockIsWalletPickerOpen,
    }
})

const prepareExecuteParams: PrepareExecuteParams = { commands: [] }
const signMessageParams: SignMessageParams = { message: 'hello' }
const ledgerApiParams = {
    requestMethod: 'get',
    resource: '/v2/version',
} as const

const connectedStatus = (
    overrides: Partial<StatusEvent> = {}
): StatusEvent => ({
    provider: {
        id: 'remote:test',
        providerType: 'remote',
        url: 'https://gateway.test',
        userUrl: 'https://gateway.test/user',
    },
    connection: {
        isConnected: true,
        isNetworkConnected: true,
        reason: 'OK',
        networkReason: 'OK',
    },
    ...overrides,
})

const connectedResult = (): ConnectResult => connectedStatus().connection

const makeMockProvider = (
    overrides: Partial<MockProvider> = {}
): MockProvider => {
    const provider: MockProvider = Object.assign(
        makeBaseMockProvider(),
        overrides
    )

    provider.request.mockImplementation(async ({ method }) => {
        switch (method) {
            case 'connect':
                return connectedResult()
            case 'status':
                return connectedStatus()
            case 'isConnected':
                return connectedResult()
            case 'disconnect':
                return null
            case 'listAccounts':
                return [] satisfies ListAccountsResult
            case 'prepareExecute':
                return null
            case 'prepareExecuteAndWait':
                return {
                    tx: {
                        commandId: 'cmd-1',
                        status: 'executed',
                        payload: { updateId: '1', completionOffset: 1 },
                    },
                } satisfies PrepareExecuteAndWaitResult
            case 'signMessage':
                return { signature: 'signed' } satisfies SignMessageResult
            case 'ledgerApi':
                return { ok: true } satisfies LedgerApiResult
            default:
                throw new Error(`unexpected method ${String(method)}`)
        }
    })

    return provider
}

const asProvider = (mock: MockProvider): Provider<DappRpcTypes> =>
    mock as unknown as Provider<DappRpcTypes>

type MockAdapterOptions = {
    providerId?: string
    name?: string
    type?: 'remote' | 'browser'
    url?: string
    provider?: MockProvider
    detect?: boolean
}

const makeMockAdapter = (options: MockAdapterOptions = {}): ProviderAdapter => {
    const providerId = options.providerId ?? 'remote:test'
    const name = options.name ?? 'Test Wallet'
    const type = options.type ?? 'remote'
    const url = options.url ?? 'https://gateway.test'
    const mockProvider = options.provider ?? makeMockProvider()

    return {
        providerId,
        name,
        type,
        getInfo: () => ({
            providerId,
            name,
            type,
            url,
            reuseGlobalWalletPopup: false,
        }),
        detect: vi
            .fn<ProviderAdapter['detect']>()
            .mockResolvedValue(options.detect ?? true),
        provider: vi
            .fn<ProviderAdapter['provider']>()
            .mockReturnValue(asProvider(mockProvider)),
        teardown: vi.fn(),
    }
}

const makeListener = <T>(): EventListener<T> =>
    vi.fn<EventListener<T>>() as EventListener<T>

const getDiscovery = (sdk: DappSDK) =>
    (sdk as unknown as { discovery: { listAdapters(): ProviderAdapter[] } })
        .discovery

describe('DappSDK', () => {
    beforeEach(() => {
        localStorage.clear()
        remoteAdapterInstances.length = 0
        setRemoteProviderFactory(() => asProvider(makeMockProvider()))
        mockRequestAnnouncedProviders.mockResolvedValue([])
        mockWaitForWalletPickerRetrySelection.mockReset()
        mockIsWalletPickerOpen.mockReset().mockReturnValue(true)
        mockNotifyWalletPickerConnected.mockReset()
        mockNotifyWalletPickerError.mockReset()
        mockClearAllLocalState.mockReset()
    })

    afterEach(() => {
        vi.restoreAllMocks()
    })

    describe('disconnected state', () => {
        it('reports disconnected state when no client is active', async () => {
            const sdk = new DappSDK()

            await expect(sdk.isConnected()).resolves.toEqual({
                isConnected: false,
                isNetworkConnected: false,
                reason: 'Unauthenticated',
                networkReason: 'Unauthenticated',
            })
        })

        it('disconnects cleanly when not connected', async () => {
            const sdk = new DappSDK()

            await expect(sdk.disconnect()).resolves.toBeNull()
        })

        it('returns null when no provider session exists', () => {
            const sdk = new DappSDK()

            expect(sdk.getConnectedProvider()).toBeNull()
        })

        it('requires an active client for RPC helpers', async () => {
            const sdk = new DappSDK()

            for (const call of [
                () => sdk.status(),
                () => sdk.listAccounts(),
                () => sdk.prepareExecute(prepareExecuteParams),
                () => sdk.prepareExecuteAndWait(prepareExecuteParams),
                () => sdk.signMessage(signMessageParams),
                () => sdk.ledgerApi(ledgerApiParams),
                () => sdk.open(),
            ]) {
                const pending = call()
                await expect(pending).rejects.toBeInstanceOf(JsonRpcError)
                await expect(pending).rejects.toMatchObject({
                    code: errorCodes.provider.unauthorized,
                    message: 'Not connected — call connect() first',
                })
            }
        })

        it('ignores removeListener calls when no client is active', async () => {
            const sdk = new DappSDK()
            const statusListener = makeListener<StatusEvent>()
            const accountsListener = makeListener<AccountsChangedEvent>()
            const txListener = makeListener<TxChangedEvent>()
            const signatureListener = makeListener<MessageSignatureEvent>()

            await sdk.removeOnStatusChanged(statusListener)
            await sdk.removeOnAccountsChanged(accountsListener)
            await sdk.removeOnConnected(statusListener)
            await sdk.removeOnTxChanged(txListener)
            await sdk.removeOnMessageSignature(signatureListener)
        })
    })

    describe('init', () => {
        it('registers configured adapters and queries announced providers', async () => {
            const adapter = makeMockAdapter()
            const sdk = new DappSDK()

            await sdk.init({ defaultAdapters: [adapter] })

            expect(mockRequestAnnouncedProviders).toHaveBeenCalled()
            expect(getDiscovery(sdk).listAdapters()).toEqual(
                expect.arrayContaining([adapter])
            )
        })

        it('uses the persisted remote gateway URL when no options are passed', async () => {
            storage.setKernelDiscovery({
                walletType: 'remote',
                url: 'https://gateway.test',
            })

            const sdk = new DappSDK()
            await sdk.init()

            const adapterIds = getDiscovery(sdk)
                .listAdapters()
                .map((adapter) => adapter.providerId)
            expect(adapterIds).toContain('remote:https://gateway.test')
        })

        it('serializes concurrent init calls', async () => {
            const adapter = makeMockAdapter()
            const sdk = new DappSDK()

            await Promise.all([
                sdk.init({ defaultAdapters: [adapter] }),
                sdk.init({ defaultAdapters: [adapter] }),
            ])

            expect(getDiscovery(sdk).listAdapters()).toHaveLength(1)
        })
    })

    describe('connect', () => {
        it('connects through the wallet picker and persists remote discovery', async () => {
            const adapter = makeMockAdapter()
            const sdk = new DappSDK({
                walletPicker: async () => ({
                    providerId: 'remote:test',
                    name: 'Test Wallet',
                    type: 'remote',
                }),
            })

            await sdk.init({ defaultAdapters: [adapter] })
            await expect(sdk.connect()).resolves.toEqual(connectedResult())

            expect(mockClearAllLocalState).toHaveBeenCalled()
            expect(mockNotifyWalletPickerConnected).toHaveBeenCalledWith(false)
            expect(storage.getKernelDiscovery()).toEqual({
                walletType: 'remote',
                url: 'https://gateway.test',
            })
            expect(
                JSON.parse(
                    localStorage.getItem('splice_wallet_picker_recent') ?? '[]'
                )
            ).toEqual([{ name: 'Test Wallet', rpcUrl: 'https://gateway.test' }])
            expect(sdk.getConnectedProvider()).toBe(adapter.provider())
        })

        it('registers a dynamic remote adapter for custom gateway URLs', async () => {
            const provider = makeMockProvider()
            setRemoteProviderFactory(() => asProvider(provider))
            const sdk = new DappSDK({
                walletPicker: async () => ({
                    providerId: 'custom-entry',
                    name: 'Custom Gateway',
                    type: 'remote',
                    url: 'https://custom.gateway.test',
                }),
            })

            await sdk.init({ defaultAdapters: [] })
            await sdk.connect()

            expect(remoteAdapterInstances).toEqual([
                expect.objectContaining({
                    providerId: 'remote:https://custom.gateway.test',
                    rpcUrl: 'https://custom.gateway.test',
                    name: 'Custom Gateway',
                }),
            ])
            expect(provider.request).toHaveBeenCalledWith(
                expect.objectContaining({ method: 'connect' })
            )
        })

        it('uses the latest picked name when reconnecting to a renamed custom gateway', async () => {
            setRemoteProviderFactory(() => asProvider(makeMockProvider()))
            const rpcUrl = 'https://custom.gateway.test'
            let pickedName = rpcUrl
            const sdk = new DappSDK({
                walletPicker: async () => ({
                    providerId: `remote:${rpcUrl}`,
                    name: pickedName,
                    type: 'remote',
                    url: rpcUrl,
                }),
            })

            await sdk.init({ defaultAdapters: [] })
            await sdk.connect()
            pickedName = 'Staging'
            await sdk.connect()

            expect(
                getDiscovery(sdk)
                    .listAdapters()
                    .map((a) => a.getInfo().name)
            ).toEqual(['Staging'])
            expect(
                JSON.parse(
                    localStorage.getItem('splice_wallet_picker_recent') ?? '[]'
                )
            ).toEqual([{ name: 'Staging', rpcUrl }])
        })

        it('keeps a restored custom gateway renameable when initialised without options', async () => {
            setRemoteProviderFactory(() => asProvider(makeMockProvider()))
            const rpcUrl = 'https://custom.gateway.test'
            storage.setKernelDiscovery({ walletType: 'remote', url: rpcUrl })
            const walletPicker = vi.fn(async () => ({
                providerId: `remote:${rpcUrl}`,
                name: 'Staging',
                type: 'remote',
                url: rpcUrl,
            }))
            const sdk = new DappSDK({ walletPicker })

            await sdk.init()
            await sdk.connect()

            // Not offered as a registered entry, so the picker shows the saved one
            expect(walletPicker).toHaveBeenCalledWith([])
            expect(
                JSON.parse(
                    localStorage.getItem('splice_wallet_picker_recent') ?? '[]'
                )
            ).toEqual([{ name: 'Staging', rpcUrl }])
        })

        it('keeps a restored default gateway registered when initialised without options', async () => {
            setRemoteProviderFactory(() => asProvider(makeMockProvider()))
            const [{ rpcUrl }] = defaultGatewayList
            storage.setKernelDiscovery({ walletType: 'remote', url: rpcUrl })
            const walletPicker = vi.fn(async () => ({
                providerId: `remote:${rpcUrl}`,
                name: rpcUrl,
                type: 'remote',
                url: rpcUrl,
            }))
            const sdk = new DappSDK({ walletPicker })

            await sdk.init()
            await sdk.connect()

            expect(walletPicker).toHaveBeenCalledWith([
                expect.objectContaining({ url: rpcUrl }),
            ])
        })

        it('retries after a connection failure and tells the user how to fix it', async () => {
            const provider = makeMockProvider()
            let connectCalls = 0
            const defaultProvider = makeMockProvider()
            provider.request.mockImplementation(async (args) => {
                if (args.method === 'connect') {
                    connectCalls += 1
                    if (connectCalls === 1) {
                        throw rpcErrors.resourceUnavailable({
                            message: 'Service Unavailable',
                            data: { status: 503, body: '' },
                        })
                    }
                }
                return defaultProvider.request(args)
            })

            const adapter = makeMockAdapter({ provider })
            mockWaitForWalletPickerRetrySelection.mockResolvedValue({
                providerId: 'remote:test',
                name: 'Test Wallet',
                type: 'remote',
            })

            const sdk = new DappSDK({
                walletPicker: async () => ({
                    providerId: 'remote:test',
                    name: 'Test Wallet',
                    type: 'remote',
                    url: 'https://gateway.test',
                }),
            })

            await sdk.init({ defaultAdapters: [adapter] })
            await expect(sdk.connect()).resolves.toEqual(connectedResult())

            expect(mockNotifyWalletPickerError).toHaveBeenCalledWith({
                message: 'Service Unavailable (HTTP 503)',
                hint: expect.any(String),
            })
            expect(connectCalls).toBe(2)
        })

        it('rejects when the user cancels the retry picker', async () => {
            const provider = makeMockProvider()
            provider.request.mockImplementation(async (args) => {
                if (args.method === 'connect') {
                    throw new Error('User rejected')
                }
                return makeMockProvider().request(args)
            })

            const adapter = makeMockAdapter({ provider })
            const retryError = new Error('User cancelled')
            mockWaitForWalletPickerRetrySelection.mockRejectedValue(retryError)

            const sdk = new DappSDK({
                walletPicker: async () => ({
                    providerId: 'remote:test',
                    name: 'Test Wallet',
                    type: 'remote',
                }),
            })

            await sdk.init({ defaultAdapters: [adapter] })
            await expect(sdk.connect()).rejects.toThrow('User cancelled')
        })

        it('forgets the session when status fails after connect', async () => {
            const provider = makeMockProvider()
            const fallback = provider.request.getMockImplementation()!
            provider.request.mockImplementation(async (args) => {
                if (args.method === 'status') throw new Error('Status failed')
                return fallback(args)
            })
            mockWaitForWalletPickerRetrySelection.mockRejectedValue(
                new Error('User cancelled')
            )
            const sdk = new DappSDK({
                walletPicker: async () => ({
                    providerId: 'remote:test',
                    name: 'Test Wallet',
                    type: 'remote',
                }),
            })

            const adapter = makeMockAdapter({ provider })
            await sdk.init({ defaultAdapters: [adapter] })
            await expect(sdk.connect()).rejects.toThrow('User cancelled')

            expect(sdk.getConnectedProvider()).toBeNull()
            expect(adapter.teardown).toHaveBeenCalled()
            await sdk.disconnect()
            expect(provider.request).not.toHaveBeenCalledWith({
                method: 'disconnect',
            })
        })

        it('rejects with the connection error when the wallet picker closed', async () => {
            const provider = makeMockProvider()
            const fallback = provider.request.getMockImplementation()!
            provider.request.mockImplementation(async (args) => {
                if (args.method === 'status') throw new Error('Status failed')
                return fallback(args)
            })
            mockIsWalletPickerOpen.mockReturnValue(false)
            const sdk = new DappSDK({
                walletPicker: async () => ({
                    providerId: 'remote:test',
                    name: 'Test Wallet',
                    type: 'remote',
                }),
            })
            await sdk.init({ defaultAdapters: [makeMockAdapter({ provider })] })

            await expect(sdk.connect()).rejects.toThrow('Status failed')
            expect(mockWaitForWalletPickerRetrySelection).not.toHaveBeenCalled()
        })

        it('supports the deprecated connect(options) entrypoint', async () => {
            const adapter = makeMockAdapter()
            const sdk = new DappSDK({
                walletPicker: async () => ({
                    providerId: 'remote:test',
                    name: 'Test Wallet',
                    type: 'remote',
                }),
            })

            await expect(
                // oxlint-disable-next-line typescript/no-deprecated -- tests the deprecated API
                sdk.connect({ defaultAdapters: [adapter] })
            ).resolves.toEqual(connectedResult())
        })
    })

    describe('skipPicker', () => {
        const pickerSpy = () =>
            vi.fn(async () => {
                throw new Error('The picker must not open')
            })

        it('connects to its one adapter without the picker', async () => {
            const adapter = makeMockAdapter({
                providerId: 'browser:local',
                type: 'browser',
            })
            const walletPicker = pickerSpy()
            const sdk = new DappSDK({ walletPicker })

            await sdk.init({ defaultAdapters: [adapter], skipPicker: true })
            await expect(sdk.connect()).resolves.toEqual(connectedResult())

            expect(walletPicker).not.toHaveBeenCalled()
            expect(mockNotifyWalletPickerConnected).not.toHaveBeenCalled()
            expect(sdk.getConnectedProvider()).toBe(adapter.provider())
            expect(storage.getKernelDiscovery()).toEqual({
                walletType: 'extension',
                providerId: 'browser:local',
            })
        })

        it('offers no default gateways, suggested wallets or announced extensions', async () => {
            mockRequestAnnouncedProviders.mockResolvedValue([
                { id: 'other', name: 'Other Wallet' },
            ])
            const adapter = makeMockAdapter()
            const sdk = new DappSDK({ walletPicker: pickerSpy() })

            await sdk.init({ defaultAdapters: [adapter], skipPicker: true })
            await sdk.connect()

            expect(getDiscovery(sdk).listAdapters()).toEqual([adapter])
            expect(mockRequestAnnouncedProviders).not.toHaveBeenCalled()
            expect(
                localStorage.getItem('splice_wallet_picker_suggested_entries')
            ).toBeNull()
        })

        it.each([
            ['no adapter', {}],
            [
                'several adapters',
                { defaultAdapters: [makeMockAdapter(), makeMockAdapter()] },
            ],
            [
                'additional adapters',
                {
                    defaultAdapters: [makeMockAdapter()],
                    additionalAdapters: [makeMockAdapter()],
                },
            ],
        ])('refuses %s', async (_, options) => {
            const sdk = new DappSDK({ walletPicker: pickerSpy() })

            await expect(
                sdk.init({ ...options, skipPicker: true })
            ).rejects.toMatchObject({ code: errorCodes.rpc.invalidParams })
        })

        it('rejects when its adapter is not detected', async () => {
            const walletPicker = pickerSpy()
            const sdk = new DappSDK({ walletPicker })

            await sdk.init({
                defaultAdapters: [makeMockAdapter({ detect: false })],
                skipPicker: true,
            })

            await expect(sdk.connect()).rejects.toMatchObject({
                code: errorCodes.rpc.internal,
                message: 'Provider "remote:test" not found',
            })
            expect(walletPicker).not.toHaveBeenCalled()
        })

        it("rejects with the wallet's error instead of offering a retry", async () => {
            const provider = makeMockProvider()
            provider.request.mockImplementation(async () => {
                throw new JsonRpcError(errorCodes.provider.unauthorized, 'No')
            })
            const sdk = new DappSDK({ walletPicker: pickerSpy() })

            await sdk.init({
                defaultAdapters: [makeMockAdapter({ provider })],
                skipPicker: true,
            })

            await expect(sdk.connect()).rejects.toMatchObject({
                code: errorCodes.provider.unauthorized,
            })
            expect(mockNotifyWalletPickerError).not.toHaveBeenCalled()
            expect(mockWaitForWalletPickerRetrySelection).not.toHaveBeenCalled()
            await expect(sdk.isConnected()).resolves.toMatchObject({
                isConnected: false,
            })
        })

        it('forgets the session when status fails after connect', async () => {
            const provider = makeMockProvider()
            const fallback = provider.request.getMockImplementation()!
            provider.request.mockImplementation(async (args) => {
                if (args.method === 'status') throw new Error('Status failed')
                return fallback(args)
            })
            const sdk = new DappSDK({ walletPicker: pickerSpy() })

            await sdk.init({
                defaultAdapters: [makeMockAdapter({ provider })],
                skipPicker: true,
            })

            await expect(sdk.connect()).rejects.toMatchObject({
                message: 'Status failed',
            })
            expect(sdk.getConnectedProvider()).toBeNull()
            expect(mockClearAllLocalState).toHaveBeenCalledTimes(2)
        })

        it('keeps a newer session when an earlier connect fails late', async () => {
            const provider = makeMockProvider()
            const fallback = provider.request.getMockImplementation()!
            let failFirstStatus: (error: Error) => void = () => {}
            provider.request.mockImplementationOnce(fallback) // connect
            provider.request.mockImplementationOnce(
                () =>
                    new Promise((_, reject) => {
                        failFirstStatus = reject
                    })
            )
            const sdk = new DappSDK({ walletPicker: pickerSpy() })
            await sdk.init({
                defaultAdapters: [makeMockAdapter({ provider })],
                skipPicker: true,
            })

            const first = sdk.connect()
            await vi.waitFor(() =>
                expect(provider.request).toHaveBeenCalledTimes(2)
            )
            await expect(sdk.connect()).resolves.toEqual(connectedResult())
            failFirstStatus(new Error('Status failed'))

            await expect(first).rejects.toMatchObject({
                message: 'Status failed',
            })
            expect(sdk.getConnectedProvider()).toBe(provider)
            // Once per connect(), none for the late failure
            expect(mockClearAllLocalState).toHaveBeenCalledTimes(2)
        })

        it('keeps the reason of a failure that is not a JSON-RPC error', async () => {
            const provider = makeMockProvider()
            provider.request.mockImplementation(async () => {
                throw Object.assign(new Error('Gateway unavailable'), {
                    status: 503,
                })
            })
            const sdk = new DappSDK({ walletPicker: pickerSpy() })

            await sdk.init({
                defaultAdapters: [makeMockAdapter({ provider })],
                skipPicker: true,
            })

            await expect(sdk.connect()).rejects.toMatchObject({
                code: errorCodes.rpc.internal,
                message: 'Gateway unavailable',
            })
        })

        it('connects to its adapter after an init() without options', async () => {
            const adapter = makeMockAdapter({ providerId: 'browser:local' })
            const walletPicker = pickerSpy()
            const sdk = new DappSDK({ walletPicker })

            await sdk.init()
            await sdk.init({ defaultAdapters: [adapter], skipPicker: true })
            await sdk.connect()

            expect(walletPicker).not.toHaveBeenCalled()
            expect(sdk.getConnectedProvider()).toBe(adapter.provider())
        })

        it('posts the open message for an extension adapter with a transport', async () => {
            const adapter = new ExtensionAdapter({
                transport: new CallbackTransport({
                    request: async ({ id, method }) =>
                        jsonRpcResponse(id ?? null, {
                            result:
                                method === 'status'
                                    ? connectedStatus()
                                    : connectedResult(),
                        }),
                    subscribe: () => () => {},
                }),
            })
            const postMessage = vi.spyOn(window, 'postMessage')
            const sdk = new DappSDK({ walletPicker: pickerSpy() })

            await sdk.init({ defaultAdapters: [adapter], skipPicker: true })
            await sdk.connect()
            await sdk.open()

            expect(postMessage).toHaveBeenCalledWith(
                {
                    type: WalletEvent.SPLICE_WALLET_EXT_OPEN,
                    url: connectedStatus().provider.userUrl,
                    target: undefined,
                },
                '*'
            )
        })
    })

    describe('connected client delegation', () => {
        const connectSdk = async (
            providerOverrides: Partial<MockProvider> = {}
        ) => {
            const provider = makeMockProvider(providerOverrides)
            const adapter = makeMockAdapter({ provider })
            const sdk = new DappSDK({
                walletPicker: async () => ({
                    providerId: 'remote:test',
                    name: 'Test Wallet',
                    type: 'remote',
                }),
            })

            await sdk.init({ defaultAdapters: [adapter] })
            await sdk.connect()
            return { sdk, provider, adapter }
        }

        it('delegates RPC helpers to the active client', async () => {
            const { sdk, provider } = await connectSdk()

            await expect(sdk.status()).resolves.toEqual(connectedStatus())
            await expect(sdk.listAccounts()).resolves.toEqual([])
            await expect(
                sdk.prepareExecute(prepareExecuteParams)
            ).resolves.toBeNull()
            await expect(
                sdk.prepareExecuteAndWait(prepareExecuteParams)
            ).resolves.toEqual({
                tx: {
                    commandId: 'cmd-1',
                    status: 'executed',
                    payload: { updateId: '1', completionOffset: 1 },
                },
            })
            await expect(sdk.signMessage(signMessageParams)).resolves.toEqual({
                signature: 'signed',
            })
            await expect(sdk.ledgerApi(ledgerApiParams)).resolves.toEqual({
                ok: true,
            })
            await expect(sdk.isConnected()).resolves.toEqual(connectedResult())
            await sdk.open()
            await sdk.disconnect()

            expect(provider.request).toHaveBeenCalledWith(
                expect.objectContaining({ method: 'status' })
            )
            expect(
                provider.request.mock.calls.filter(
                    ([args]) => args.method === 'disconnect'
                )
            ).toHaveLength(1)
        })

        it('removes listeners while a disconnect is in flight', async () => {
            const { sdk, provider } = await connectSdk()
            const listener = makeListener<StatusEvent>()
            await sdk.onStatusChanged(listener)
            let finish!: () => void
            const connected = provider.request.getMockImplementation()!
            provider.request.mockImplementation(async (args) =>
                args.method === 'disconnect'
                    ? new Promise((resolve) => {
                          finish = () => resolve(null)
                      })
                    : connected(args)
            )

            const disconnecting = sdk.disconnect()
            await sdk.removeOnStatusChanged(listener)
            finish()
            await disconnecting

            expect(listener).not.toHaveBeenCalled()
        })

        it('forgets the session when the wallet refuses to disconnect', async () => {
            const refusal = new Error('locked')
            const { sdk, provider, adapter } = await connectSdk()
            const connected = provider.request.getMockImplementation()!
            provider.request.mockImplementation(async (args) =>
                args.method === 'disconnect'
                    ? Promise.reject(refusal)
                    : connected(args)
            )

            await expect(sdk.disconnect()).rejects.toBe(refusal)

            expect(
                provider.request.mock.calls.filter(
                    ([args]) => args.method === 'disconnect'
                )
            ).toHaveLength(1)
            expect(sdk.getConnectedProvider()).toBeNull()
            expect(adapter.teardown).toHaveBeenCalled()
            expect(mockClearAllLocalState).toHaveBeenCalledWith({
                closePopup: true,
            })
            await expect(sdk.isConnected()).resolves.toMatchObject({
                isConnected: false,
            })
        })

        const disconnectedStatus = (): StatusEvent => ({
            ...connectedStatus(),
            connection: { isConnected: false, isNetworkConnected: false },
        })

        it('ends the session when the wallet rejects a request and its status with 4100', async () => {
            const { sdk, provider, adapter } = await connectSdk()
            const statusListener = makeListener<StatusEvent>()
            await sdk.onStatusChanged(statusListener)
            const expired = new JsonRpcError(
                errorCodes.provider.unauthorized,
                'expired'
            )
            provider.request
                .mockRejectedValueOnce(expired)
                .mockRejectedValueOnce(expired)

            await expect(sdk.listAccounts()).rejects.toMatchObject({
                code: errorCodes.provider.unauthorized,
            })

            expect(statusListener).toHaveBeenCalledExactlyOnceWith({
                provider: {
                    id: 'remote:test',
                    providerType: 'remote',
                    url: 'https://gateway.test',
                },
                connection: {
                    isConnected: false,
                    isNetworkConnected: false,
                    reason: 'Session ended by the wallet',
                },
            })
            expect(mockClearAllLocalState).toHaveBeenCalledWith({
                closePopup: true,
            })
            expect(adapter.teardown).toHaveBeenCalled()
            expect(sdk.getConnectedProvider()).toBeNull()
            await expect(sdk.listAccounts()).rejects.toThrow(
                'Not connected — call connect() first'
            )
        })

        it('keeps the request error and the other listeners when a listener throws', async () => {
            const { sdk, provider } = await connectSdk()
            const consoleError = vi
                .spyOn(console, 'error')
                .mockImplementation(() => {})
            const throwing = vi.fn<EventListener<StatusEvent>>(() => {
                throw new Error('listener bug')
            })
            const other = makeListener<StatusEvent>()
            await sdk.onStatusChanged(throwing)
            await sdk.onStatusChanged(other)
            const expired = new JsonRpcError(
                errorCodes.provider.unauthorized,
                'expired'
            )
            provider.request
                .mockRejectedValueOnce(expired)
                .mockRejectedValueOnce(expired)

            await expect(sdk.listAccounts()).rejects.toBe(expired)

            expect(other).toHaveBeenCalledOnce()
            expect(consoleError).toHaveBeenCalled()
            consoleError.mockRestore()
        })

        it('keeps the session on other errors', async () => {
            const { sdk, provider } = await connectSdk()
            const statusListener = makeListener<StatusEvent>()
            await sdk.onStatusChanged(statusListener)
            provider.request.mockRejectedValueOnce(new Error('boom'))

            await expect(sdk.listAccounts()).rejects.toThrow('boom')

            expect(statusListener).not.toHaveBeenCalled()
            await expect(sdk.listAccounts()).resolves.toEqual([])
        })

        it('keeps the session when the wallet rejects only the request with 4100', async () => {
            const { sdk, provider } = await connectSdk()
            const statusListener = makeListener<StatusEvent>()
            await sdk.onStatusChanged(statusListener)
            const notAllowed = new JsonRpcError(
                errorCodes.provider.unauthorized,
                'not allowed'
            )
            provider.request.mockRejectedValueOnce(notAllowed)

            await expect(sdk.listAccounts()).rejects.toBe(notAllowed)

            expect(statusListener).not.toHaveBeenCalled()
            await expect(sdk.listAccounts()).resolves.toEqual([])
        })

        it('ends the session when the wallet announces it', async () => {
            const { sdk, provider, adapter } = await connectSdk()
            const statusListener = makeListener<StatusEvent>()
            await sdk.onStatusChanged(statusListener)

            provider.emit('statusChanged', disconnectedStatus())

            expect(statusListener).toHaveBeenCalledExactlyOnceWith(
                disconnectedStatus()
            )
            expect(adapter.teardown).toHaveBeenCalled()
            expect(sdk.getConnectedProvider()).toBeNull()
        })

        it('tells listeners once when the wallet announces the disconnect first', async () => {
            const { sdk, provider } = await connectSdk()
            const statusListener = makeListener<StatusEvent>()
            await sdk.onStatusChanged(statusListener)
            provider.request.mockImplementationOnce(async () => {
                provider.emit('statusChanged', disconnectedStatus())
                return null
            })

            await sdk.disconnect()

            expect(statusListener).toHaveBeenCalledExactlyOnceWith(
                disconnectedStatus()
            )
        })

        it('tells listeners once when the wallet announces the disconnect last', async () => {
            const { sdk, provider } = await connectSdk()
            const statusListener = makeListener<StatusEvent>()
            await sdk.onStatusChanged(statusListener)

            await sdk.disconnect()
            provider.emit('statusChanged', disconnectedStatus())

            expect(statusListener).toHaveBeenCalledExactlyOnceWith(
                expect.objectContaining({
                    connection: expect.objectContaining({
                        isConnected: false,
                        reason: 'Disconnected',
                    }),
                })
            )
        })

        it('keeps listeners across sessions', async () => {
            const { sdk, provider } = await connectSdk()
            const txListener = makeListener<TxChangedEvent>()
            await sdk.onTxChanged(txListener)
            await sdk.disconnect()
            provider.emit('txChanged', { status: 'pending' })

            await sdk.connect()
            provider.emit('txChanged', { status: 'pending' })
            await sdk.removeOnTxChanged(txListener)
            provider.emit('txChanged', { status: 'pending' })

            expect(txListener).toHaveBeenCalledExactlyOnceWith({
                status: 'pending',
            })
        })

        it('keeps a session that connected while a disconnect was pending', async () => {
            const { sdk, provider } = await connectSdk()
            let finish!: () => void
            const connected = provider.request.getMockImplementation()!
            provider.request.mockImplementation(async (args) =>
                args.method === 'disconnect'
                    ? new Promise((resolve) => {
                          finish = () => resolve(null)
                      })
                    : connected(args)
            )

            const disconnecting = sdk.disconnect()
            await sdk.connect()
            const cleared = mockClearAllLocalState.mock.calls.length
            const statusListener = makeListener<StatusEvent>()
            await sdk.onStatusChanged(statusListener)
            finish()
            await disconnecting

            expect(mockClearAllLocalState).toHaveBeenCalledTimes(cleared)
            expect(statusListener).not.toHaveBeenCalled()
            await expect(sdk.isConnected()).resolves.toEqual(connectedResult())
        })
    })

    it('tells listeners added before connect() about events sent while connecting', async () => {
        const provider = makeMockProvider()
        const answer = provider.request.getMockImplementation()!
        provider.request.mockImplementation(async (args) => {
            if (args.method === 'status')
                provider.emit('statusChanged', connectedStatus())
            return answer(args)
        })
        const sdk = new DappSDK({
            walletPicker: async () => ({
                providerId: 'remote:test',
                name: 'Test Wallet',
                type: 'remote',
            }),
        })
        const statusListener = makeListener<StatusEvent>()
        await sdk.onStatusChanged(statusListener)

        await sdk.init({
            defaultAdapters: [makeMockAdapter({ provider })],
        })
        await sdk.connect()

        expect(statusListener).toHaveBeenCalledWith(connectedStatus())
    })

    it('exposes detached helper functions from sdk object', async () => {
        const statusListener = makeListener<StatusEvent>()
        const accountsListener = makeListener<AccountsChangedEvent>()
        const txListener = makeListener<TxChangedEvent>()
        const signatureListener = makeListener<MessageSignatureEvent>()

        const initSpy = vi.spyOn(sdk, 'init').mockResolvedValue()
        const connectSpy = vi
            .spyOn(sdk, 'connect')
            .mockResolvedValue(connectedResult())
        const disconnectSpy = vi
            .spyOn(sdk, 'disconnect')
            .mockResolvedValue(null)
        const isConnectedSpy = vi
            .spyOn(sdk, 'isConnected')
            .mockResolvedValue(connectedResult())
        const getConnectedProviderSpy = vi
            .spyOn(sdk, 'getConnectedProvider')
            .mockReturnValue(null)
        const statusSpy = vi
            .spyOn(sdk, 'status')
            .mockResolvedValue(connectedStatus())
        const listAccountsSpy = vi
            .spyOn(sdk, 'listAccounts')
            .mockResolvedValue([])
        const prepareExecuteSpy = vi
            .spyOn(sdk, 'prepareExecute')
            .mockResolvedValue(null)
        const prepareExecuteAndWaitSpy = vi
            .spyOn(sdk, 'prepareExecuteAndWait')
            .mockResolvedValue({
                tx: {
                    commandId: 'cmd-1',
                    status: 'executed',
                    payload: { updateId: '1', completionOffset: 1 },
                },
            })
        const ledgerApiSpy = vi
            .spyOn(sdk, 'ledgerApi')
            .mockResolvedValue({ ok: true })
        const openSpy = vi.spyOn(sdk, 'open').mockResolvedValue()
        const onStatusChangedSpy = vi
            .spyOn(sdk, 'onStatusChanged')
            .mockResolvedValue()
        const onAccountsChangedSpy = vi
            .spyOn(sdk, 'onAccountsChanged')
            .mockResolvedValue()
        const onConnectedSpy = vi.spyOn(sdk, 'onConnected').mockResolvedValue()
        const onTxChangedSpy = vi.spyOn(sdk, 'onTxChanged').mockResolvedValue()
        const onMessageSignatureSpy = vi
            .spyOn(sdk, 'onMessageSignature')
            .mockResolvedValue()
        const removeOnStatusChangedSpy = vi
            .spyOn(sdk, 'removeOnStatusChanged')
            .mockResolvedValue()
        const removeOnAccountsChangedSpy = vi
            .spyOn(sdk, 'removeOnAccountsChanged')
            .mockResolvedValue()
        const removeOnConnectedSpy = vi
            .spyOn(sdk, 'removeOnConnected')
            .mockResolvedValue()
        const removeOnTxChangedSpy = vi
            .spyOn(sdk, 'removeOnTxChanged')
            .mockResolvedValue()
        const removeOnMessageSignatureSpy = vi
            .spyOn(sdk, 'removeOnMessageSignature')
            .mockResolvedValue()

        await init()
        expect(initSpy).toHaveBeenCalled()

        await connect()
        expect(connectSpy).toHaveBeenCalled()

        await disconnect()
        expect(disconnectSpy).toHaveBeenCalled()

        await isConnected()
        expect(isConnectedSpy).toHaveBeenCalled()

        getConnectedProvider()
        expect(getConnectedProviderSpy).toHaveBeenCalled()

        await status()
        expect(statusSpy).toHaveBeenCalled()

        await listAccounts()
        expect(listAccountsSpy).toHaveBeenCalled()

        await prepareExecute(prepareExecuteParams)
        expect(prepareExecuteSpy).toHaveBeenCalledWith(prepareExecuteParams)

        await prepareExecuteAndWait(prepareExecuteParams)
        expect(prepareExecuteAndWaitSpy).toHaveBeenCalledWith(
            prepareExecuteParams
        )

        await ledgerApi(ledgerApiParams)
        expect(ledgerApiSpy).toHaveBeenCalledWith(ledgerApiParams)

        await open()
        expect(openSpy).toHaveBeenCalled()

        await onStatusChanged(statusListener)
        expect(onStatusChangedSpy).toHaveBeenCalledWith(statusListener)

        await onAccountsChanged(accountsListener)
        expect(onAccountsChangedSpy).toHaveBeenCalledWith(accountsListener)

        await onConnected(statusListener)
        expect(onConnectedSpy).toHaveBeenCalledWith(statusListener)

        await onTxChanged(txListener)
        expect(onTxChangedSpy).toHaveBeenCalledWith(txListener)

        await onMessageSignature(signatureListener)
        expect(onMessageSignatureSpy).toHaveBeenCalledWith(signatureListener)

        await removeOnStatusChanged(statusListener)
        expect(removeOnStatusChangedSpy).toHaveBeenCalledWith(statusListener)

        await removeOnAccountsChanged(accountsListener)
        expect(removeOnAccountsChangedSpy).toHaveBeenCalledWith(
            accountsListener
        )

        await removeOnConnected(statusListener)
        expect(removeOnConnectedSpy).toHaveBeenCalledWith(statusListener)

        await removeOnTxChanged(txListener)
        expect(removeOnTxChangedSpy).toHaveBeenCalledWith(txListener)

        await removeOnMessageSignature(signatureListener)
        expect(removeOnMessageSignatureSpy).toHaveBeenCalledWith(
            signatureListener
        )
    })
})
