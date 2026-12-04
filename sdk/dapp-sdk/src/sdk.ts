// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * DappSDK ties together DiscoveryClient + DappClient and serves as the
 * primary SDK entrypoint for dApp developers.
 *
 * A default singleton instance is exported at the bottom of this file, and
 * module-level functions delegate to that singleton for backward compatibility
 * (e.g. `sdk.connect()`, `sdk.status()`).
 */

import type { LedgerApiResultFor } from '@canton-network/core-ledger-client-types'
import {
    errorCodes,
    providerErrors,
    rpcErrors,
    toJsonRpcError,
} from '@canton-network/core-rpc-errors'
import type {
    EventListener,
    Provider,
} from '@canton-network/core-splice-provider'
import type {
    StatusEvent,
    ConnectResult,
    PrepareExecuteParams,
    PrepareExecuteAndWaitResult,
    LedgerApiParams,
    LedgerApiResult,
    ListAccountsResult,
    AccountsChangedEvent,
    TxChangedEvent,
    RpcTypes as DappRpcTypes,
    MessageSignatureEvent,
    SignMessageParams,
    SignMessageResult,
} from '@canton-network/core-wallet-dapp-rpc-client'
import {
    DiscoveryClient,
    type ActiveSession,
    type ProviderAdapter,
    type WalletPickerEntry,
    type WalletPickerFn,
} from '@canton-network/core-wallet-discovery'
import {
    notifyWalletPickerConnected,
    isWalletPickerOpen,
    notifyWalletPickerError,
    pickWallet,
    waitForWalletPickerRetrySelection,
} from '@canton-network/core-wallet-ui-components'

import { ExtensionAdapter } from './adapter/extension-adapter.ts'
import {
    RemoteAdapter,
    type RemoteAdapterConfig,
} from './adapter/remote-adapter.ts'
import { requestAnnouncedProviders } from './announce-discovery.ts'
import { CANTON_LOGO_PNG } from './assets.ts'
import { DappClient, type DappLedgerApiCallParams } from './client.ts'
import defaultGatewayList from './gateways.json'
import * as storage from './storage.ts'
import { clearAllLocalState } from './util.ts'
import defaultExtensionsList from './wallets.json'

export interface DappSDKConnectOptions<
    TDefaultAdapter extends ProviderAdapter = ProviderAdapter,
> {
    defaultAdapters?: TDefaultAdapter[]
    additionalAdapters?: ProviderAdapter[] | undefined
    enableSuggestedWallets?: boolean
    /**
     * Connects to the one adapter given in `defaultAdapters` without showing
     * the wallet picker. There are no default gateways, suggested wallets or
     * announced extensions, and a failed connect rejects instead of offering
     * a retry.
     */
    skipPicker?: boolean
}

type SdkEvents = {
    statusChanged: StatusEvent
    accountsChanged: AccountsChangedEvent
    connected: StatusEvent
    txChanged: TxChangedEvent
    messageSignature: MessageSignatureEvent
}

type SdkEvent = keyof SdkEvents

/** A connected session and the client the SDK uses for it. */
interface Connection {
    client: DappClient
    session: ActiveSession
    stopForwarding: () => void
}

const isUnauthorized = (error: unknown): boolean =>
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === errorCodes.provider.unauthorized

function defaultTrue(b: boolean | undefined): boolean {
    return b === undefined ? true : b
}

function normalizeConnectOptions(
    options: DappSDKConnectOptions
): DappSDKConnectOptions {
    if (options.skipPicker) {
        if (
            options.defaultAdapters?.length !== 1 ||
            options.additionalAdapters?.length
        ) {
            throw rpcErrors.invalidParams({
                message:
                    'skipPicker needs exactly one adapter in defaultAdapters and no additionalAdapters',
            })
        }
        return {
            defaultAdapters: options.defaultAdapters,
            enableSuggestedWallets: false,
            skipPicker: true,
        }
    }
    return {
        defaultAdapters:
            options.defaultAdapters === undefined
                ? createDefaultAdapters(defaultGatewayList)
                : options.defaultAdapters,
        additionalAdapters: options.additionalAdapters,
        enableSuggestedWallets: defaultTrue(options.enableSuggestedWallets),
    }
}

/**
 * Wallet requests reject with a `JsonRpcError` whose `code` is one of the CIP-103
 * `errorCodes`; branch on `code`, not on `message`.
 */
export class DappSDK {
    private readonly RECENT_GATEWAYS_KEY = 'splice_wallet_picker_recent'
    private readonly walletPicker: WalletPickerFn
    private discovery: DiscoveryClient | null = null
    private connection: Connection | null = null
    // The dApp's listeners stay registered across sessions
    private readonly listeners: {
        [E in SdkEvent]: Set<EventListener<SdkEvents[E]>>
    } = {
        statusChanged: new Set(),
        accountsChanged: new Set(),
        connected: new Set(),
        txChanged: new Set(),
        messageSignature: new Set(),
    }
    private initPromise: Promise<unknown> | null = null
    private dynamicAdapterIds = new Set<string>()
    private configuredAdapters: DappSDKConnectOptions | undefined

    constructor(options?: { walletPicker?: WalletPickerFn | undefined }) {
        this.walletPicker =
            options?.walletPicker ?? (pickWallet as WalletPickerFn)
    }

    private async registerAdapters(
        discovery: DiscoveryClient,
        adapters?: ProviderAdapter[]
    ): Promise<void> {
        if (!adapters?.length) return

        const existingIds = new Set(
            discovery.listAdapters().map((a) => a.providerId)
        )
        for (const adapter of adapters) {
            const id = adapter.providerId
            if (existingIds.has(id)) continue
            if (await adapter.detect()) {
                discovery.registerAdapter(adapter)
                existingIds.add(id)
            }
        }
    }

    private async registerAnnouncedAdapters(
        discovery: DiscoveryClient
    ): Promise<void> {
        const existingIds = new Set(
            discovery.listAdapters().map((a) => a.providerId)
        )

        const announced = await requestAnnouncedProviders()
        for (const item of announced) {
            const id = `browser:ext:${item.id}`
            if (existingIds.has(id)) continue

            const adapter = new ExtensionAdapter({
                providerId: id as never,
                name: item.name,
                icon: item.icon,
                description: 'Connect via a browser extension wallet',
                target: item.target ?? item.id,
            })
            if (await adapter.detect()) {
                discovery.registerAdapter(adapter)
                existingIds.add(id)
            }
        }
    }

    private async ensureDiscovery(
        config?: DappSDKConnectOptions
    ): Promise<DiscoveryClient> {
        const initAdapters = this.getInitAdapters(config)

        if (!this.discovery) {
            const detectedAdapters =
                await this.collectDetectedAdapters(initAdapters)
            this.discovery = await DiscoveryClient.create({
                walletPicker: this.walletPicker,
                adapters: detectedAdapters,
            })
        } else {
            await this.registerAdapters(this.discovery, initAdapters)
        }

        // Extensions can announce after initial create().
        if (!config?.skipPicker) {
            await this.registerAnnouncedAdapters(this.discovery)
        }

        await this.discovery.restorePersistedSessionIfNeeded()

        if (!this.connection) {
            const session = this.discovery.getActiveSession()
            if (session) {
                this.startSession(session)
            }
        }

        return this.discovery
    }

    private getInitAdapters(config?: DappSDKConnectOptions): ProviderAdapter[] {
        if (config) {
            const normalized = normalizeConnectOptions(config)
            return [
                ...(normalized.defaultAdapters ?? []),
                ...(normalized.additionalAdapters ?? []),
            ]
        }

        const kernelDiscovery = storage.getKernelDiscovery()
        if (kernelDiscovery?.walletType === 'remote' && kernelDiscovery.url) {
            const adapter = new RemoteAdapter({
                name: kernelDiscovery.url,
                rpcUrl: kernelDiscovery.url,
            })
            // A restored custom gateway must stay a dynamic adapter, so that
            // the wallet picker still treats it as custom (e.g. to rename it)
            const isDefaultGateway = defaultGatewayList.some(
                (gateway) => gateway.rpcUrl === kernelDiscovery.url
            )
            if (!isDefaultGateway) {
                this.dynamicAdapterIds.add(adapter.providerId)
            }
            return [adapter]
        }

        // No config + nothing to restore => default gateways.
        return createDefaultAdapters(defaultGatewayList)
    }

    private async collectDetectedAdapters(
        adapters: ProviderAdapter[]
    ): Promise<ProviderAdapter[]> {
        const detected: ProviderAdapter[] = []
        for (const adapter of adapters) {
            if (await adapter.detect()) {
                detected.push(adapter)
            }
        }
        return detected
    }

    private saveRecentGateway(name: string, rpcUrl: string): void {
        try {
            const raw = localStorage.getItem(this.RECENT_GATEWAYS_KEY)
            const recent: { name: string; rpcUrl: string }[] = raw
                ? JSON.parse(raw)
                : []
            const filtered = recent.filter((r) => r.rpcUrl !== rpcUrl)
            filtered.unshift({ name, rpcUrl })
            localStorage.setItem(
                this.RECENT_GATEWAYS_KEY,
                JSON.stringify(filtered.slice(0, 5))
            )
        } catch {
            // best-effort
        }
    }

    private getHttpStatusCode(error: unknown): number | undefined {
        const asNumber = (value: unknown): number | undefined =>
            typeof value === 'number' ? value : undefined

        if (typeof error !== 'object' || error === null) return undefined

        const obj = error as Record<string, unknown>
        const response = obj.response as Record<string, unknown> | undefined
        const cause = obj.cause as Record<string, unknown> | undefined

        return (
            asNumber(obj.status) ??
            asNumber(obj.statusCode) ??
            asNumber(response?.status) ??
            asNumber(cause?.status) ??
            asNumber(cause?.statusCode)
        )
    }

    private formatConnectionErrorMessage(error: unknown): string {
        const fallbackMessage = 'Failed to connect wallet'
        const baseMessage =
            error instanceof Error && error.message.trim().length > 0
                ? error.message
                : fallbackMessage

        const statusCode = this.getHttpStatusCode(error)
        if (!statusCode) return baseMessage

        const lowerMessage = baseMessage.toLowerCase()
        if (
            lowerMessage.includes(`http ${statusCode}`) ||
            lowerMessage.includes(`status ${statusCode}`)
        ) {
            return baseMessage
        }

        return `${baseMessage} (HTTP ${statusCode})`
    }

    /**
     * Starts using a connected session. Its events reach the dApp's listeners
     * until the session ends.
     */
    private startSession(session: ActiveSession): DappClient {
        this.dropConnection()

        const client = new DappClient(session.provider, {
            providerType: session.adapter.getInfo().type,
            target:
                session.adapter instanceof ExtensionAdapter
                    ? session.adapter.target
                    : undefined,
        })

        // listeners has a key for every event, as its type requires
        const events = Object.keys(this.listeners) as SdkEvent[]
        const stops = events.map((event) => {
            const forward = (...args: unknown[]) => {
                const status = args[0] as StatusEvent
                if (
                    event === 'statusChanged' &&
                    !status.connection.isConnected
                ) {
                    this.endSession(client, status)
                } else {
                    this.emit(event, args as SdkEvents[SdkEvent][])
                }
            }
            session.provider.on(event, forward)
            return () => session.provider.removeListener(event, forward)
        })

        this.connection = {
            client,
            session,
            stopForwarding: () => stops.forEach((stop) => stop()),
        }
        return client
    }

    /** Stops using the session without telling the dApp. */
    private dropConnection(): Connection | null {
        const connection = this.connection
        connection?.stopForwarding()
        this.connection = null
        return connection
    }

    /**
     * Ends the client's session and tells the dApp once, whether the wallet,
     * a rejected request or disconnect() ended it.
     */
    private endSession(client: DappClient, ended: StatusEvent | string): void {
        if (this.connection?.client !== client) return
        const { session } = this.dropConnection()!

        clearAllLocalState({ closePopup: true })
        this.discovery?.endSession(session)

        const info = session.adapter.getInfo()
        const status: StatusEvent =
            typeof ended === 'string'
                ? {
                      provider: {
                          id: session.providerId,
                          providerType: info.type,
                          ...(info.url ? { url: info.url } : {}),
                      },
                      connection: {
                          isConnected: false,
                          isNetworkConnected: false,
                          reason: ended,
                      },
                  }
                : ended
        this.emit('statusChanged', [status])
    }

    private emit<E extends SdkEvent>(event: E, args: SdkEvents[E][]): void {
        // A copy, so a listener that adds itself again runs only once
        for (const listener of Array.from(this.listeners[event])) {
            // A throwing dApp listener must not hide the request's error
            // or keep the other listeners from running
            try {
                listener(...args)
            } catch (error) {
                console.error(`Error in a ${event} listener`, error)
            }
        }
    }

    private addListener<E extends SdkEvent>(
        event: E,
        listener: EventListener<SdkEvents[E]>
    ): void {
        this.listeners[event].add(listener)
    }

    private removeListener<E extends SdkEvent>(
        event: E,
        listener: EventListener<SdkEvents[E]>
    ): void {
        this.listeners[event].delete(listener)
    }

    private requireClient(): DappClient {
        if (!this.connection)
            throw providerErrors.unauthorized(
                'Not connected — call connect() first'
            )
        return this.connection.client
    }

    /**
     * Sends a request to the wallet. A 4100 can mean the wallet no longer
     * accepts the session, e.g. because its access token expired, and then
     * the session ends. A wallet may also use it for a single method it
     * doesn't allow, so the session ends only if the wallet confirms it.
     */
    private async request<T>(
        send: (client: DappClient) => Promise<T>
    ): Promise<T> {
        const client = this.requireClient()
        try {
            return await send(client)
        } catch (error) {
            if (
                isUnauthorized(error) &&
                !(await this.isSessionAccepted(client))
            ) {
                this.endSession(client, 'Session ended by the wallet')
            }
            throw error
        }
    }

    /** Whether the wallet still accepts the session, unless it says it doesn't. */
    private async isSessionAccepted(client: DappClient): Promise<boolean> {
        try {
            return (await client.status()).connection.isConnected
        } catch (error) {
            return !isUnauthorized(error)
        }
    }

    /**
     * Returns the raw connected provider instance (if any).
     *
     * This is useful for advanced integrations that need to call methods that
     * are not wrapped by the higher-level SDK helpers.
     */
    getConnectedProvider(): Provider<DappRpcTypes> | null {
        const session = this.discovery?.getActiveSession()
        if (!session) return null
        return session.provider
    }

    /**
     * Cold-start the SDK: create (or update) the discovery client, register adapters,
     * and attempt to restore a persisted wallet session without opening the picker.
     *
     * Call early on app mount with your adapter configuration. For the exported
     * {@link sdk} singleton, the **first** `init()` call (with or without options)
     * determines how {@link ensureDiscovery} builds the initial adapter list; pass
     * `options` on that first call when you need custom gateways or extra adapters.
     *
     * Adapter selection when discovery is first created (see {@link getInitAdapters}):
     * - If `options` is passed on this call, use those adapters (default gateways apply when
     *   `defaultAdapters` is omitted).
     * - Else if {@link configuredAdapters} was set by an earlier `init(options)`, use it.
     * - Else use the last remote gateway URL from app-local hints (if any), otherwise
     *   fall back to default gateways (`gateways.json`).
     *
     * Session restore itself is always performed by {@link DiscoveryClient} via
     * `restorePersistedSessionIfNeeded()`; the SDK only ensures a compatible adapter set
     * is registered first.
     *
     * Safe to call from multiple places: concurrent callers share the same in-flight
     * promise; discovery creation itself still happens at most once per SDK instance.
     */
    async init(options?: DappSDKConnectOptions): Promise<void> {
        // Register adapters and store them in the SDK instance.
        if (options) {
            this.configuredAdapters = normalizeConnectOptions(options)
        }

        const enableSuggestedWallets = defaultTrue(
            this.configuredAdapters?.enableSuggestedWallets
        )

        if (enableSuggestedWallets) {
            // Enable suggested wallets logic here
            localStorage.setItem(
                'splice_wallet_picker_suggested_entries',
                JSON.stringify(defaultExtensionsList)
            )
        } else {
            localStorage.removeItem('splice_wallet_picker_suggested_entries')
        }

        // Create discovery and attempt restore.
        // If init() is called again *with options*, make sure those adapters
        // are registered even if discovery was already created by an earlier call
        // (e.g. status() on cold start). Serialize behind the existing initPromise
        // to avoid concurrent discovery mutations.
        this.initPromise = this.initPromise
            ? this.initPromise.then(() =>
                  this.ensureDiscovery(this.configuredAdapters)
              )
            : this.ensureDiscovery(this.configuredAdapters)
        await this.initPromise
    }

    async connect(): Promise<ConnectResult>
    /** @deprecated Pass options to `init()` instead. */
    async connect(options: DappSDKConnectOptions): Promise<ConnectResult>
    async connect(options?: DappSDKConnectOptions): Promise<ConnectResult> {
        // Prefer init({ ... }) once at startup. Passing options here remains supported
        // for older call sites; it is equivalent to init(options) then connect().
        if (options) {
            await this.init(options)
        } else {
            await this.init()
        }

        const discovery = this.discovery!
        const [onlyAdapter] = this.configuredAdapters?.skipPicker
            ? (this.configuredAdapters.defaultAdapters ?? [])
            : []
        if (onlyAdapter) {
            return await this.connectWithoutPicker(discovery, onlyAdapter)
        }
        await this.registerAnnouncedAdapters(discovery)

        clearAllLocalState()

        // Build entries from registered (non-dynamic) adapters
        const entries: WalletPickerEntry[] = discovery
            .listAdapters()
            .filter((a) => !this.dynamicAdapterIds.has(a.providerId))
            .map((a) => {
                const info = a.getInfo()
                return {
                    providerId: info.providerId,
                    name: info.name,
                    type: info.type,
                    description: info.description,
                    icon: info.icon,
                    url: info.url,
                    reuseGlobalWalletPopup: info.reuseGlobalWalletPopup,
                }
            })

        const initialSelection = await this.walletPicker(entries)
        const connectionAttempts = new EventTarget()

        return new Promise<ConnectResult>((resolve, reject) => {
            const cleanup = () => {
                connectionAttempts.removeEventListener('attempt', onAttempt)
            }

            const onAttempt = async (event: Event): Promise<void> => {
                const picked = (event as CustomEvent<WalletPickerEntry>).detail
                let targetId = picked.providerId

                // Register a dynamic adapter for custom gateway URLs. It is
                // recreated on every pick, so that it carries the name the user
                // last gave the gateway in the wallet picker.
                if (picked.type === 'remote' && picked.url) {
                    const isRegistered = discovery
                        .listAdapters()
                        .some((a) => a.providerId === targetId)
                    if (!isRegistered || this.dynamicAdapterIds.has(targetId)) {
                        const adapter = new RemoteAdapter({
                            name: picked.name,
                            rpcUrl: picked.url,
                        })
                        discovery.registerAdapter(adapter)
                        this.dynamicAdapterIds.add(adapter.providerId)
                        targetId = adapter.providerId
                    }
                }

                try {
                    const connection = await this.connectTo(discovery, targetId)
                    notifyWalletPickerConnected(
                        discovery.getActiveSession()?.adapter.getInfo()
                            .reuseGlobalWalletPopup
                    )
                    cleanup()
                    resolve(connection)
                } catch (error) {
                    const message = this.formatConnectionErrorMessage(error)
                    notifyWalletPickerError(message)

                    // A remote wallet's teardown closes the shared popup the
                    // picker lives in, so there is nothing to retry from.
                    if (!isWalletPickerOpen()) {
                        cleanup()
                        reject(error)
                        return
                    }

                    try {
                        const retrySelection =
                            await waitForWalletPickerRetrySelection()
                        connectionAttempts.dispatchEvent(
                            new CustomEvent<WalletPickerEntry>('attempt', {
                                detail: retrySelection,
                            })
                        )
                    } catch (retryError) {
                        cleanup()
                        reject(retryError)
                    }
                }
            }

            connectionAttempts.addEventListener('attempt', onAttempt)
            connectionAttempts.dispatchEvent(
                new CustomEvent<WalletPickerEntry>('attempt', {
                    detail: initialSelection,
                })
            )
        })
    }

    /** Connects to the single adapter `skipPicker` was configured with. */
    private async connectWithoutPicker(
        discovery: DiscoveryClient,
        adapter: ProviderAdapter
    ): Promise<ConnectResult> {
        clearAllLocalState()
        try {
            return await this.connectTo(discovery, adapter.providerId)
        } catch (error) {
            throw toJsonRpcError(error)
        }
    }

    /** Connects to a registered adapter and remembers it for the next load. */
    private async connectTo(
        discovery: DiscoveryClient,
        targetId: string
    ): Promise<ConnectResult> {
        // creates provider based on the adapter
        // provider stores (and reads from storage) the session token and the access token
        await discovery.connect(targetId)

        const session = discovery.getActiveSession()
        if (!session) {
            throw new Error('Connection succeeded but no active session')
        }

        try {
            const info = session.adapter.getInfo()

            const client = this.startSession(session)
            const s = await client.status()

            if (s.connection.isConnected) {
                if (info.type === 'remote' && info.url) {
                    storage.setKernelDiscovery({
                        walletType: 'remote',
                        url: info.url,
                    })
                    this.saveRecentGateway(info.name, info.url)
                } else if (info.type === 'browser') {
                    storage.setKernelDiscovery({
                        walletType: 'extension',
                        providerId: info.providerId,
                    })
                }
            }

            return s.connection
        } catch (error) {
            // Forget the session the wallet just opened, or getConnectedProvider()
            // and the next init() would still use it. Leave a session that
            // another connect() opened meanwhile alone.
            if (discovery.getActiveSession() === session) {
                this.dropConnection()
                discovery.endSession(session)
                clearAllLocalState()
            }
            throw error
        }
    }

    async disconnect(): Promise<null> {
        // A wallet can refuse to disconnect (the extension does while locked).
        // The refusal reaches the caller, but the dApp must forget the
        // session, or the next page load restores it without the picker.
        const connection = this.connection
        if (connection) {
            // Not DappClient.disconnect(): it clears the stored session even
            // if another one connected while the request was pending.
            try {
                await connection.session.provider.request({
                    method: 'disconnect',
                })
            } finally {
                this.endSession(connection.client, 'Disconnected')
            }
        } else {
            await this.discovery?.disconnect()
        }
        return null
    }

    async isConnected(): Promise<ConnectResult> {
        if (this.connection) {
            return this.request((client) => client.isConnected())
        }
        return {
            isConnected: false,
            isNetworkConnected: false,
            reason: 'Unauthenticated',
            networkReason: 'Unauthenticated',
        }
    }

    async status(): Promise<StatusEvent> {
        // Same cold-start as connect: restore session (if any) so requireClient() works.
        await this.init()
        return this.request((client) => client.status())
    }

    async listAccounts(): Promise<ListAccountsResult> {
        return this.request((client) => client.listAccounts())
    }

    async prepareExecute(params: PrepareExecuteParams): Promise<null> {
        return this.request((client) => client.prepareExecute(params))
    }

    /**
     * @throws `JsonRpcError` with the CIP-103 code reported by the wallet if the transaction
     * fails, e.g. `userRejectedRequest` if the user declines it or `transactionRejected` if it
     * is rejected (also used when the wallet reports no code), and `resourceUnavailable` if no
     * outcome arrives in time.
     */
    async prepareExecuteAndWait(
        params: PrepareExecuteParams
    ): Promise<PrepareExecuteAndWaitResult> {
        return this.request((client) => client.prepareExecuteAndWait(params))
    }

    /**
     * @throws `JsonRpcError` with the CIP-103 code reported by the wallet if signing fails,
     * e.g. `userRejectedRequest` if the user declines it or `transactionRejected` if it is
     * rejected (also used when the wallet reports no code), and `resourceUnavailable` if no
     * signature arrives in time.
     */
    async signMessage(params: SignMessageParams): Promise<SignMessageResult> {
        return this.request((client) => client.signMessage(params))
    }

    /** See {@link DappClient.ledgerApi}. */
    async ledgerApi<const P extends DappLedgerApiCallParams>(
        params: P
    ): Promise<LedgerApiResultFor<P>>
    /**
     * @deprecated Untyped, and also accepts malformed calls to known
     * endpoints. Call a known endpoint with literal `resource` and
     * `requestMethod` instead, so its params and result are typed.
     */
    async ledgerApi(params: LedgerApiParams): Promise<LedgerApiResult>
    async ledgerApi(params: LedgerApiParams): Promise<LedgerApiResult> {
        // oxlint-disable-next-line typescript/no-deprecated -- forwards either overload
        return this.request((client) => client.ledgerApi(params))
    }

    async open(): Promise<void> {
        return this.request((client) => client.open())
    }

    /**
     * Listeners can be added before connecting and stay registered across
     * sessions. Add them before `connect()` to also get the events the wallet
     * sends while connecting.
     */
    async onStatusChanged(listener: EventListener<StatusEvent>): Promise<void> {
        this.addListener('statusChanged', listener)
    }

    async onAccountsChanged(
        listener: EventListener<AccountsChangedEvent>
    ): Promise<void> {
        this.addListener('accountsChanged', listener)
    }

    async onConnected(listener: EventListener<StatusEvent>): Promise<void> {
        this.addListener('connected', listener)
    }

    async onTxChanged(listener: EventListener<TxChangedEvent>): Promise<void> {
        this.addListener('txChanged', listener)
    }

    async onMessageSignature(
        listener: EventListener<MessageSignatureEvent>
    ): Promise<void> {
        this.addListener('messageSignature', listener)
    }

    async removeOnStatusChanged(
        listener: EventListener<StatusEvent>
    ): Promise<void> {
        this.removeListener('statusChanged', listener)
    }

    async removeOnAccountsChanged(
        listener: EventListener<AccountsChangedEvent>
    ): Promise<void> {
        this.removeListener('accountsChanged', listener)
    }

    async removeOnConnected(
        listener: EventListener<StatusEvent>
    ): Promise<void> {
        this.removeListener('connected', listener)
    }

    async removeOnTxChanged(
        listener: EventListener<TxChangedEvent>
    ): Promise<void> {
        this.removeListener('txChanged', listener)
    }

    async removeOnMessageSignature(
        listener: EventListener<MessageSignatureEvent>
    ): Promise<void> {
        this.removeListener('messageSignature', listener)
    }
}

export const sdk = new DappSDK()

/**
 * Opens the wallet picker and connects. Prefer {@link init} with adapters at startup;
 * `options` here is a legacy convenience that forwards to {@link DappSDK.init}.
 */
export function connect(): Promise<ConnectResult>
/** @deprecated Pass options to `init()` instead. */
export function connect(options: DappSDKConnectOptions): Promise<ConnectResult>
export function connect(
    options?: DappSDKConnectOptions
): Promise<ConnectResult> {
    // TODO we probably shouldn't add logic in the convenience exported methods
    //  that would not execute if called through sdk.connect
    if (options) {
        return sdk.init(options).then(() => sdk.connect())
    }
    return sdk.connect()
}

export const init = (options?: DappSDKConnectOptions): Promise<void> =>
    sdk.init(options)

export const disconnect = (): Promise<null> => sdk.disconnect()

export const isConnected = (): Promise<ConnectResult> => sdk.isConnected()

export const status = (): Promise<StatusEvent> => sdk.status()

export const listAccounts = (): Promise<ListAccountsResult> =>
    sdk.listAccounts()

export const prepareExecute = (params: PrepareExecuteParams): Promise<null> =>
    sdk.prepareExecute(params)

export const prepareExecuteAndWait = (
    params: PrepareExecuteParams
): Promise<PrepareExecuteAndWaitResult> => sdk.prepareExecuteAndWait(params)

/** See {@link DappClient.ledgerApi}. */
export function ledgerApi<const P extends DappLedgerApiCallParams>(
    params: P
): Promise<LedgerApiResultFor<P>>
/**
 * @deprecated Untyped, and also accepts malformed calls to known
 * endpoints. Call a known endpoint with literal `resource` and
 * `requestMethod` instead, so its params and result are typed.
 */
export function ledgerApi(params: LedgerApiParams): Promise<LedgerApiResult>
export function ledgerApi(params: LedgerApiParams): Promise<LedgerApiResult> {
    // oxlint-disable-next-line typescript/no-deprecated -- forwards either overload
    return sdk.ledgerApi(params)
}

export const open = (): Promise<void> => sdk.open()

export const getConnectedProvider = (): ReturnType<
    DappSDK['getConnectedProvider']
> => sdk.getConnectedProvider()

export const onStatusChanged = (
    listener: EventListener<StatusEvent>
): Promise<void> => sdk.onStatusChanged(listener)

export const onAccountsChanged = (
    listener: EventListener<AccountsChangedEvent>
): Promise<void> => sdk.onAccountsChanged(listener)

export const onConnected = (
    listener: EventListener<StatusEvent>
): Promise<void> => sdk.onConnected(listener)

export const onTxChanged = (
    listener: EventListener<TxChangedEvent>
): Promise<void> => sdk.onTxChanged(listener)

export const onMessageSignature = (
    listener: EventListener<MessageSignatureEvent>
): Promise<void> => sdk.onMessageSignature(listener)
export const removeOnStatusChanged = (
    listener: EventListener<StatusEvent>
): Promise<void> => sdk.removeOnStatusChanged(listener)

export const removeOnAccountsChanged = (
    listener: EventListener<AccountsChangedEvent>
): Promise<void> => sdk.removeOnAccountsChanged(listener)

export const removeOnConnected = (
    listener: EventListener<StatusEvent>
): Promise<void> => sdk.removeOnConnected(listener)

export const removeOnTxChanged = (
    listener: EventListener<TxChangedEvent>
): Promise<void> => sdk.removeOnTxChanged(listener)

export const removeOnMessageSignature = (
    listener: EventListener<MessageSignatureEvent>
): Promise<void> => sdk.removeOnMessageSignature(listener)

function createDefaultAdapters(
    defaultGatewayConfigs: RemoteAdapterConfig[]
): ProviderAdapter[] {
    return defaultGatewayConfigs.map(
        (config) =>
            new RemoteAdapter({
                ...config,
                icon: config.icon ?? CANTON_LOGO_PNG,
            } satisfies RemoteAdapterConfig)
    )
}
