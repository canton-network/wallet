// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { errorCodes } from '@canton-network/core-rpc-errors'
import {
    LOGOUT_EVENT,
    NotificationService,
} from '@canton-network/core-wallet-services'
import type { Store, Transaction } from '@canton-network/core-wallet-store'
import { StoreInternal } from '@canton-network/core-wallet-store-inmemory'
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    type Mock,
    type MockInstance,
    vi,
} from 'vitest'
import type { Browser } from 'wxt/browser'
import { fakeBrowser } from 'wxt/testing/fake-browser'
import { storage } from 'wxt/utils/storage'

import { fakeKeepAlive } from '@/__tests__/fake-keep-alive.ts'
import { asPort, type FakePort, fakePort } from '@/__tests__/fake-port.ts'
import createPlain from '@/__tests__/fixtures/v3-create-plain.json'
import { EXTENSION_ORIGIN } from '@/shared/auth-protocol.ts'
import { PAGE_PRESENCE_PORT_NAME, txApprovalPortName } from '@/shared/ports.ts'

import type { SignedInContext } from './auth-context.ts'
import type { TransactionSubmitter } from './controllers/user/transactions.ts'
import {
    createPagePresence,
    type PagePresence,
    type RequestTab,
} from './page-presence.ts'
import type { SessionCheck } from './session-check.ts'
import type { ApprovedSiteStore } from './store/approved-sites.ts'
import type { WalletStore } from './store/index.ts'
import { createTestWalletStore } from './store/test-store.ts'
import { createTabIcons } from './tab-icon.ts'
import {
    createTxApprovals,
    type TxApprovalRequest,
    type TxApprovals,
} from './tx-approval.ts'
import { VaultLockedError } from './vault/index.ts'

const origin = 'https://dapp.example'
const tab = { tabId: 7, windowId: 3, page: 'document-1' }
const alice: SignedInContext = {
    userId: 'alice',
    accessToken: 'token-a',
    identityProviderId: 'idp',
}
const sessionId = 'session-a'
const principal = JSON.stringify([alice.identityProviderId, alice.userId])
const party = 'alice::1220'
// A transaction a participant prepared, and its hash as the JSON API sends it.
const prepared = createPlain.preparedTransaction
const preparedHash = Buffer.from(createPlain.expected.hash, 'hex').toString(
    'base64'
)
const executed = { updateId: 'update-1', completionOffset: 42 }
const signature = {
    status: 'signed' as const,
    partyId: party,
    signature: 'signature',
    signedBy: 'namespace',
}

describe('createTxApprovals', () => {
    let lockListeners: (() => void)[]
    let unlockListeners: (() => void)[]
    let authListeners: ((context: SignedInContext | undefined) => void)[]
    let isCurrent: Mock<SessionCheck>
    let isApproved: Mock<ApprovedSiteStore['isApproved']>
    let sign: Mock<TransactionSubmitter['sign']>
    let execute: Mock<TransactionSubmitter['execute']>
    let notificationService: NotificationService
    let walletStore: WalletStore
    let locked: boolean
    let vaultReady: () => void
    // Alice's view of the store.
    let store: Store
    // The txChanged events sent to the requesting site.
    let events: unknown[]
    let popups: Map<number | undefined, string>
    let openPopup: MockInstance<typeof fakeBrowser.action.openPopup>
    let connectListeners: ((port: Browser.runtime.Port) => void)[]
    let presence: PagePresence
    let approvals: TxApprovals
    let keepAlive: ReturnType<typeof fakeKeepAlive>
    let alicePage: FakePort
    let pageTab: RequestTab
    let counter: number

    const expectRestored = () =>
        vi.waitFor(async () => {
            expect(popups.get(tab.tabId)).toBe('popup.html')
            expect(await fakeBrowser.action.getBadgeText({ tabId: 7 })).toBe('')
        })
    const notifier = (id = sessionId) => notificationService.getNotifier(id)

    const connectPresence = (frameId = 0, documentId = tab.page) => {
        const port = fakePort(origin, PAGE_PRESENCE_PORT_NAME)
        port.sender = {
            ...port.sender,
            tab: { id: tab.tabId, windowId: tab.windowId } as Browser.tabs.Tab,
            documentId,
            frameId,
        }
        connectListeners.forEach((listener) => listener(asPort(port)))
        return port
    }

    /** Opens the transaction's port from the approval page. */
    const connectPage = (transactionId: string) => {
        const port = fakePort(origin, txApprovalPortName(transactionId))
        port.sender = {
            id: fakeBrowser.runtime.id,
            url: fakeBrowser.runtime.getURL(
                `/popup.html#/approve-transaction?id=${transactionId}`
            ),
        }
        connectListeners.forEach((listener) => listener(asPort(port)))
        return port
    }

    const nextRequest = (
        overrides: Partial<TxApprovalRequest> = {}
    ): TxApprovalRequest => {
        counter += 1
        return {
            transactionId: `tx-${counter}`,
            commandId: `command-${counter}`,
            sessionId,
            auth: alice,
            principal,
            origin,
            tab: pageTab,
            receivedAt: Date.now(),
            ...overrides,
        }
    }

    /** Stores a pending transaction, as `prepareExecute` does. */
    const storeTransaction = (
        request: Pick<TxApprovalRequest, 'transactionId' | 'commandId'>,
        status: Transaction['status'] = 'pending',
        preparedTransactionHash = preparedHash,
        transactionOrigin = origin
    ) =>
        store.setTransaction({
            id: request.transactionId,
            commandId: request.commandId,
            status,
            preparedTransaction: prepared,
            preparedTransactionHash,
            payload: { actAs: [party] },
            origin: transactionOrigin,
        } satisfies Transaction)

    /** Begins, prepares and prompts for a transaction, as the dApp API does. */
    async function prompt(overrides: Partial<TxApprovalRequest> = {}) {
        const request = nextRequest(overrides)
        const approval = approvals.begin(request)
        await storeTransaction(request)
        await approval.prompt()
        return { request, outcome: approval.outcome }
    }

    const stored = (id: string) => store.getTransaction(id)
    const recordedSession = (id: string) =>
        storage.getItem(`session:txSession:${id}`)
    const failures = () =>
        events.filter(
            (event) => (event as { status: string }).status === 'failed'
        )

    /** Drops this worker's listeners and starts a new one, unlocked. */
    function restart() {
        lockListeners = []
        unlockListeners = []
        approvals = create()
    }

    const failedEvent = (
        { transactionId, commandId }: TxApprovalRequest,
        code: number
    ) => ({
        status: 'failed',
        commandId,
        error: { code, message: expect.any(String) },
        id: transactionId,
        origin,
    })

    function create() {
        return createTxApprovals({
            vault: {
                ready: new Promise<void>((resolve) => (vaultReady = resolve)),
                status: () => (locked ? 'locked' : 'unlocked'),
                onLock: (listener) => void lockListeners.push(listener),
                onUnlock: (listener) => void unlockListeners.push(listener),
            },
            authContext: {
                load: async () => alice,
                onChange: (listener) => void authListeners.push(listener),
            },
            presence,
            tabIcons: createTabIcons(),
            keepAlive,
            isCurrent,
            sites: { isApproved },
            notificationService,
            sitePorts: {
                send: (target, method, args) => {
                    expect(method).toBe('txChanged')
                    expect(args[0]).toMatchObject({ origin: target })
                    events.push(args[0])
                },
            },
            getStore: async () => {
                if (locked) throw new VaultLockedError()
                return walletStore
            },
            submitter: { sign, execute },
            timeoutMs: 1000,
        })
    }

    beforeEach(async () => {
        fakeBrowser.reset()
        counter = 0
        lockListeners = []
        unlockListeners = []
        authListeners = []
        isCurrent = vi.fn(async () => true)
        isApproved = vi.fn(async () => true)
        sign = vi.fn(async (store, _context, _session, { transactionId }) => {
            await store.setTransactionSigned(transactionId, new Date())
            return signature
        })
        execute = vi.fn(
            async (store, _context, _session, { transactionId }) => {
                await store.setTransactionStatus(transactionId, 'executed')
                return executed
            }
        )
        notificationService = new NotificationService()
        walletStore = createTestWalletStore()
        locked = false
        store = walletStore.withAuthContext(alice)
        await store.setSession({
            id: sessionId,
            origin: 'browserext',
            network: 'canton:local',
            accessToken: alice.accessToken,
        })
        events = []
        popups = new Map()
        vi.spyOn(fakeBrowser.action, 'setPopup').mockImplementation(
            async ({ tabId, popup }) => {
                popups.set(tabId ?? undefined, popup)
            }
        )
        openPopup = vi
            .spyOn(fakeBrowser.action, 'openPopup')
            .mockResolvedValue(undefined)
        connectListeners = []
        vi.spyOn(
            fakeBrowser.runtime.onConnect,
            'addListener'
        ).mockImplementation((listener) => void connectListeners.push(listener))
        vi.spyOn(fakeBrowser.tabs, 'get').mockImplementation((async () => ({
            active: true,
        })) as unknown as typeof fakeBrowser.tabs.get)
        presence = createPagePresence()
        keepAlive = fakeKeepAlive()
        approvals = create()
        alicePage = connectPresence()
        pageTab = {
            ...tab,
            connection: presence.connection(tab.page, origin),
        }
    })

    afterEach(() => {
        lockListeners.forEach((listener) => listener())
        vi.useRealTimers()
        vi.restoreAllMocks()
    })

    it('reports it pending, prompts on the tab, then signs and executes on approval', async () => {
        const { request, outcome } = await prompt()
        await vi.waitFor(() =>
            expect(openPopup).toHaveBeenCalledWith({ windowId: tab.windowId })
        )
        expect(popups.get(tab.tabId)).toBe(
            `popup.html#/approve-transaction?id=${request.transactionId}`
        )
        expect(events).toEqual([
            {
                status: 'pending',
                commandId: request.commandId,
                id: request.transactionId,
                origin,
            },
        ])

        await approvals.service.decide(request.transactionId, true)

        await expect(outcome).resolves.toEqual({
            status: 'executed',
            commandId: request.commandId,
            payload: executed,
        })
        const params = { transactionId: request.transactionId, partyId: party }
        expect(sign).toHaveBeenCalledWith(
            expect.anything(),
            alice,
            sessionId,
            params
        )
        expect(execute).toHaveBeenCalledWith(
            expect.anything(),
            alice,
            sessionId,
            params
        )
        await expectRestored()
    })

    it("signs and executes an extension page's transaction without a prompt, tab or not", async () => {
        const { request, outcome } = await prompt({
            origin: EXTENSION_ORIGIN,
            tab: undefined,
        })

        await expect(outcome).resolves.toEqual({
            status: 'executed',
            commandId: request.commandId,
            payload: executed,
        })
        expect(events).toEqual([
            {
                status: 'pending',
                commandId: request.commandId,
                id: request.transactionId,
                origin: EXTENSION_ORIGIN,
            },
        ])
        expect(openPopup).not.toHaveBeenCalled()
        expect(popups.size).toBe(0)
        expect(approvals.hasPrompt(request.transactionId)).toBe(false)
    })

    it("rejects an extension page's transaction when signing fails", async () => {
        sign.mockRejectedValueOnce(new Error('signing failed'))
        const { request, outcome } = await prompt({
            origin: EXTENSION_ORIGIN,
            tab: undefined,
        })

        await expect(outcome).rejects.toMatchObject({
            code: errorCodes.rpc.transactionRejected,
        })
        expect(execute).not.toHaveBeenCalled()
        await expect(stored(request.transactionId)).resolves.toBeUndefined()
    })

    it('deletes the transaction and rejects with 4001 when the user rejects it', async () => {
        const { request, outcome } = await prompt()

        await approvals.service.decide(request.transactionId, false)

        await expect(outcome).rejects.toMatchObject({
            code: errorCodes.provider.userRejectedRequest,
        })
        expect(await stored(request.transactionId)).toBeUndefined()
        expect(events).toContainEqual(
            failedEvent(request, errorCodes.provider.userRejectedRequest)
        )
        expect(sign).not.toHaveBeenCalled()
    })

    it('signs nothing, deletes it and rejects with -32003 when it does not match its hash', async () => {
        const request = nextRequest()
        const approval = approvals.begin(request)
        await storeTransaction(request, 'pending', 'another-hash')
        await approval.prompt()

        await expect(
            approvals.service.decide(request.transactionId, true)
        ).rejects.toMatchObject({ code: errorCodes.rpc.transactionRejected })

        await expect(approval.outcome).rejects.toMatchObject({
            code: errorCodes.rpc.transactionRejected,
            message: expect.stringContaining('does not match its hash'),
        })
        expect(sign).not.toHaveBeenCalled()
        expect(await stored(request.transactionId)).toBeUndefined()
        expect(events).toContainEqual(
            failedEvent(request, errorCodes.rpc.transactionRejected)
        )
    })

    it('rejects with the failure when the ledger rejects it', async () => {
        execute.mockImplementation(async (store, _c, _s, { transactionId }) => {
            await store.setTransactionStatus(transactionId, 'failed')
            throw new Error('Ledger rejected submission INVALID: no')
        })
        const { request, outcome } = await prompt()

        await expect(
            approvals.service.decide(request.transactionId, true)
        ).rejects.toMatchObject({ code: errorCodes.rpc.transactionRejected })
        await expect(outcome).rejects.toMatchObject({
            code: errorCodes.rpc.transactionRejected,
            message: 'Ledger rejected submission INVALID: no',
        })
    })

    it('reports an unknown outcome, not a rejection, when the submission is not confirmed', async () => {
        execute.mockRejectedValue(new Error('Ledger did not confirm'))
        const { request, outcome } = await prompt()

        await expect(
            approvals.service.decide(request.transactionId, true)
        ).rejects.toBeDefined()

        await expect(outcome).rejects.toMatchObject({
            code: errorCodes.rpc.internal,
        })
        // `prepareExecute` callers only hear of it through the event.
        expect(failures()).toEqual([
            failedEvent(request, errorCodes.rpc.internal),
        ])
        expect(await stored(request.transactionId)).toMatchObject({
            status: 'signed',
        })
    })

    it.each([
        [
            'times out',
            errorCodes.provider.userRejectedRequest,
            async () => {
                await vi.advanceTimersByTimeAsync(1000)
            },
        ],
        [
            'the tab closes',
            errorCodes.provider.userRejectedRequest,
            async () =>
                fakeBrowser.tabs.onRemoved.trigger(tab.tabId, {
                    windowId: tab.windowId,
                    isWindowClosing: false,
                }),
        ],
        [
            'the page unloads',
            errorCodes.provider.userRejectedRequest,
            async () => alicePage.remoteDisconnect(),
        ],
        [
            'the session signs out',
            errorCodes.provider.unauthorized,
            async () =>
                authListeners.forEach((listener) => listener(undefined)),
        ],
        [
            'its session is replaced with the same token',
            errorCodes.provider.unauthorized,
            async () => void notifier().emit(LOGOUT_EVENT),
        ],
    ])(
        'rejects, deletes the transaction and reports it failed when it %s',
        async (_, code, endIt) => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
            const { request, outcome } = await prompt()
            const page = connectPage(request.transactionId)

            await endIt()

            await expect(outcome).rejects.toMatchObject({ code })
            // The page hears why before it closes.
            expect(page.postMessage).toHaveBeenCalledWith({
                ended: { code, message: expect.any(String) },
            })
            expect(page.disconnect).toHaveBeenCalled()
            await vi.waitFor(async () =>
                expect(await stored(request.transactionId)).toBeUndefined()
            )
            expect(events).toContainEqual(failedEvent(request, code))
            await expect(
                approvals.service.decide(request.transactionId, true)
            ).rejects.toThrow('no longer waiting')
            expect(sign).not.toHaveBeenCalled()
        }
    )

    it('times out from the request, while the transaction is still prepared', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        // The checks before `begin` took most of the time.
        const request = nextRequest({ receivedAt: Date.now() - 600 })
        const approval = approvals.begin(request)

        await vi.advanceTimersByTimeAsync(400)

        await expect(approval.outcome).rejects.toMatchObject({
            code: errorCodes.provider.userRejectedRequest,
        })
        await storeTransaction(request)
        await expect(approval.prompt()).rejects.toMatchObject({
            code: errorCodes.provider.userRejectedRequest,
        })
        expect(await stored(request.transactionId)).toBeUndefined()
        expect(events).toEqual([])
        expect(openPopup).not.toHaveBeenCalled()
    })

    it('rejects with 4100 on a lock, and deletes the transaction once unlocked', async () => {
        const { request, outcome } = await prompt()

        locked = true
        lockListeners.forEach((listener) => listener())

        await expect(outcome).rejects.toMatchObject({
            code: errorCodes.provider.unauthorized,
        })
        await vi.waitFor(() =>
            expect(events).toContainEqual(
                failedEvent(request, errorCodes.provider.unauthorized)
            )
        )
        expect(await stored(request.transactionId)).toBeDefined()
        await vi.waitFor(async () =>
            expect(await recordedSession(request.transactionId)).toBeNull()
        )

        // Reported once, even by a new worker.
        restart()
        locked = false
        unlockListeners.forEach((listener) => listener())

        await vi.waitFor(async () =>
            expect(await stored(request.transactionId)).toBeUndefined()
        )
        expect(failures()).toHaveLength(1)
    })

    it('lets no other ending interrupt a decision once signing started', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        let finishSigning!: () => void
        const signing = new Promise<void>(
            (resolve) => (finishSigning = resolve)
        )
        sign.mockImplementation(async (store, _c, _s, { transactionId }) => {
            await signing
            await store.setTransactionSigned(transactionId, new Date())
            return signature
        })
        const { request, outcome } = await prompt()
        const result = vi.fn()
        outcome.then(result, result)

        const decided = approvals.service.decide(request.transactionId, true)
        await vi.waitFor(() => expect(sign).toHaveBeenCalled())
        // The prompt is off the icon, but its signing still holds the worker.
        expect(keepAlive.held()).toBe(1)
        await vi.advanceTimersByTimeAsync(1000)
        alicePage.remoteDisconnect()
        const tabRemoved = fakeBrowser.tabs.onRemoved.trigger(tab.tabId, {
            windowId: tab.windowId,
            isWindowClosing: false,
        })
        lockListeners.forEach((listener) => listener())
        await vi.advanceTimersByTimeAsync(0)

        expect(result).not.toHaveBeenCalled()
        expect(await stored(request.transactionId)).toBeDefined()
        await expect(
            approvals.service.decide(request.transactionId, false)
        ).rejects.toThrow('no longer waiting')

        finishSigning()
        await decided
        await expect(outcome).resolves.toMatchObject({ status: 'executed' })
        await tabRemoved
        expect(events).not.toContainEqual(
            expect.objectContaining({ status: 'failed' })
        )
        expect(keepAlive.held()).toBe(0)
    })

    it.each([
        [
            'the page unloads',
            errorCodes.provider.userRejectedRequest,
            () => alicePage.remoteDisconnect(),
        ],
        [
            'the session signs out',
            errorCodes.provider.unauthorized,
            () => authListeners.forEach((listener) => listener(undefined)),
        ],
        [
            'the site disconnects',
            errorCodes.provider.unauthorized,
            () => void approvals.endSite(principal, origin),
        ],
        [
            'its session is replaced with the same token',
            errorCodes.provider.unauthorized,
            () => void notifier().emit(LOGOUT_EVENT),
        ],
    ])(
        'signs nothing when %s after the user approved, before signing',
        async (_, code, endIt) => {
            const { request, outcome } = await prompt()
            // Holds the check at the signing boundary.
            let check!: (current: boolean) => void
            isCurrent.mockImplementationOnce(
                () => new Promise((resolve) => (check = resolve))
            )

            const decided = approvals.service.decide(
                request.transactionId,
                true
            )
            await vi.waitFor(() => expect(check).toBeDefined())
            endIt()
            check(true)

            await expect(decided).rejects.toMatchObject({ code })
            await expect(outcome).rejects.toMatchObject({ code })
            expect(sign).not.toHaveBeenCalled()
            expect(await stored(request.transactionId)).toBeUndefined()
            expect(failures()).toEqual([failedEvent(request, code)])
            expect(keepAlive.held()).toBe(0)
        }
    )

    it('signs nothing when the vault locks after the user approved, before signing', async () => {
        const { request, outcome } = await prompt()
        let check!: (current: boolean) => void
        isCurrent.mockImplementationOnce(
            () => new Promise((resolve) => (check = resolve))
        )

        const decided = approvals.service.decide(request.transactionId, true)
        await vi.waitFor(() => expect(check).toBeDefined())
        locked = true
        lockListeners.forEach((listener) => listener())
        check(true)

        // Locked, not an unknown outcome: nothing was signed.
        await expect(decided).rejects.toMatchObject({
            code: errorCodes.provider.unauthorized,
        })
        await expect(outcome).rejects.toMatchObject({
            code: errorCodes.provider.unauthorized,
        })
        expect(sign).not.toHaveBeenCalled()
        expect(failures()).toEqual([
            failedEvent(request, errorCodes.provider.unauthorized),
        ])
    })

    it('still signs when the timeout passes after the user approved', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        const { request, outcome } = await prompt()
        let check!: (current: boolean) => void
        isCurrent.mockImplementationOnce(
            () => new Promise((resolve) => (check = resolve))
        )

        const decided = approvals.service.decide(request.transactionId, true)
        await vi.waitFor(() => expect(check).toBeDefined())
        await vi.advanceTimersByTimeAsync(1000)
        check(true)

        await decided
        await expect(outcome).resolves.toMatchObject({ status: 'executed' })
    })

    it('refuses to decide a transaction it has no waiting prompt for', async () => {
        const orphan = nextRequest()
        await storeTransaction(orphan)

        await expect(
            approvals.service.decide(orphan.transactionId, true)
        ).rejects.toThrow('no longer waiting')
        await expect(approvals.service.get(orphan.transactionId)).resolves.toBe(
            null
        )
        expect(sign).not.toHaveBeenCalled()
        expect(await stored(orphan.transactionId)).toMatchObject({
            status: 'pending',
        })
    })

    it.each([
        ['approved', true],
        ['rejected', false],
    ])(
        'ends with 4100 and signs nothing when %s after the session ended',
        async (_, approved) => {
            const { request, outcome } = await prompt()
            isCurrent.mockResolvedValue(false)

            await expect(
                approvals.service.decide(request.transactionId, approved)
            ).rejects.toMatchObject({ code: errorCodes.provider.unauthorized })

            expect(isCurrent).toHaveBeenLastCalledWith(
                alice.accessToken,
                sessionId
            )
            await expect(outcome).rejects.toMatchObject({
                code: errorCodes.provider.unauthorized,
            })
            expect(sign).not.toHaveBeenCalled()
            expect(await stored(request.transactionId)).toBeUndefined()
        }
    )

    it("ends the site's prompts with 4100 when it disconnects", async () => {
        const { request, outcome } = await prompt()
        const other = await prompt({ origin: 'https://other.example' })

        await approvals.endSite(principal, origin)

        expect(await stored(request.transactionId)).toBeUndefined()
        expect(events).toContainEqual(
            failedEvent(request, errorCodes.provider.unauthorized)
        )
        await expect(outcome).rejects.toMatchObject({
            code: errorCodes.provider.unauthorized,
            message: 'The site disconnected',
        })
        await expect(
            approvals.service.get(other.request.transactionId)
        ).resolves.toMatchObject({ id: other.request.transactionId })
    })

    it('resolves a second disconnect only once the failure was reported', async () => {
        const { request } = await prompt()
        const failuresOnEnd = () =>
            approvals.endSite(principal, origin).then(() => failures().length)

        await expect(
            Promise.all([failuresOnEnd(), failuresOnEnd()])
        ).resolves.toEqual([1, 1])
        expect(failures()).toEqual([
            failedEvent(request, errorCodes.provider.unauthorized),
        ])
    })

    it('ends with 4100 and signs nothing when approved after the site was revoked', async () => {
        const { request, outcome } = await prompt()
        isApproved.mockResolvedValue(false)

        await expect(
            approvals.service.decide(request.transactionId, true)
        ).rejects.toMatchObject({ code: errorCodes.provider.unauthorized })

        expect(isApproved).toHaveBeenLastCalledWith(principal, origin)
        await expect(outcome).rejects.toMatchObject({
            code: errorCodes.provider.unauthorized,
        })
        expect(sign).not.toHaveBeenCalled()
        expect(await stored(request.transactionId)).toBeUndefined()
    })

    it('refuses a second request with the same command ID, even from a page that has gone', async () => {
        const first = await prompt({ commandId: 'command-x' })
        const result = vi.fn()
        first.outcome.then(result, result)
        const deadTab = { ...pageTab, connection: undefined }

        expect(() =>
            approvals.begin(
                nextRequest({ commandId: 'command-x', tab: deadTab })
            )
        ).toThrow(
            expect.objectContaining({ code: errorCodes.rpc.invalidParams })
        )

        await new Promise((resolve) => setTimeout(resolve, 0))
        expect(result).not.toHaveBeenCalled()
        expect(events).toEqual([
            {
                status: 'pending',
                commandId: 'command-x',
                id: first.request.transactionId,
                origin,
            },
        ])
        await expect(
            approvals.service.get(first.request.transactionId)
        ).resolves.toMatchObject({ id: first.request.transactionId })
    })

    it("deletes pending transactions without a prompt on unlock and at start-up, and keeps signed or signing ones and the extension's reviews", async () => {
        const live = await prompt()
        const orphan = nextRequest()
        const signed = nextRequest()
        const signing = nextRequest()
        const review = nextRequest()
        await storeTransaction(
            review,
            'pending',
            preparedHash,
            EXTENSION_ORIGIN
        )
        await storeTransaction(orphan)
        await storeTransaction(signed, 'signed')
        await storeTransaction(signing, 'awaiting-signature')

        unlockListeners.forEach((listener) => listener())

        await vi.waitFor(async () =>
            expect(await stored(orphan.transactionId)).toBeUndefined()
        )
        expect(await stored(signed.transactionId)).toBeDefined()
        expect(await stored(signing.transactionId)).toBeDefined()
        expect(await stored(live.request.transactionId)).toBeDefined()

        // A new worker, started while unlocked.
        const restarted = nextRequest()
        await storeTransaction(restarted)
        create()
        vaultReady()
        await vi.waitFor(async () =>
            expect(await stored(restarted.transactionId)).toBeUndefined()
        )
        expect(await stored(review.transactionId)).toBeDefined()
    })

    it('reports a deleted orphan failed to its session, if that is the current one', async () => {
        const orphan = (await prompt()).request
        const ofAnotherSession = (await prompt({ sessionId: 'old' })).request

        restart()
        unlockListeners.forEach((listener) => listener())

        await vi.waitFor(async () =>
            expect(await stored(ofAnotherSession.transactionId)).toBeUndefined()
        )
        expect(await stored(orphan.transactionId)).toBeUndefined()
        expect(failures()).toEqual([
            failedEvent(orphan, errorCodes.provider.userRejectedRequest),
        ])
        expect(await recordedSession(orphan.transactionId)).toBeNull()
        expect(await recordedSession(ofAnotherSession.transactionId)).toBeNull()
    })

    it("reports an extension page's orphaned transaction failed", async () => {
        const orphan = nextRequest({ origin: EXTENSION_ORIGIN })
        await storeTransaction(
            orphan,
            'pending',
            preparedHash,
            EXTENSION_ORIGIN
        )
        await storage.setItem(
            `session:txSession:${orphan.transactionId}`,
            orphan.sessionId
        )

        unlockListeners.forEach((listener) => listener())

        await vi.waitFor(async () =>
            expect(await stored(orphan.transactionId)).toBeUndefined()
        )
        expect(failures()).toEqual([
            {
                ...failedEvent(orphan, errorCodes.provider.userRejectedRequest),
                origin: EXTENSION_ORIGIN,
            },
        ])
    })

    it('keeps an orphan that is signed before its deletion runs', async () => {
        const orphan = nextRequest()
        await storeTransaction(orphan)
        const list = StoreInternal.prototype.listAllPendingTransactions
        const listed = vi
            .spyOn(StoreInternal.prototype, 'listAllPendingTransactions')
            .mockImplementation(async function (this: StoreInternal) {
                const pending = await list.call(this)
                // Queued before the clean-up's deletion.
                void store.setTransactionSigned(
                    orphan.transactionId,
                    new Date()
                )
                return pending
            })

        unlockListeners.forEach((listener) => listener())

        await vi.waitFor(() => expect(listed).toHaveBeenCalled())
        // The clean-up's store writes are all microtasks.
        await new Promise((resolve) => setTimeout(resolve, 0))
        expect(await stored(orphan.transactionId)).toMatchObject({
            status: 'signed',
        })
    })

    it('rejects with a ledger error that is not an Error', async () => {
        const request = nextRequest()
        const approval = approvals.begin(request)
        const ledgerError = { code: 'INVALID_ARGUMENT', cause: 'bad command' }

        approval.abort(ledgerError)

        await expect(approval.outcome).rejects.toBe(ledgerError)
    })

    it('shows the newest of two transactions on a tab, and the older one once it ends', async () => {
        const first = await prompt()
        const second = await prompt()
        const badge = () =>
            fakeBrowser.action.getBadgeText({ tabId: tab.tabId })
        const shown = (request: TxApprovalRequest) =>
            `popup.html#/approve-transaction?id=${request.transactionId}`

        await vi.waitFor(async () => expect(await badge()).toBe('2'))
        expect(popups.get(tab.tabId)).toBe(shown(second.request))

        await approvals.service.decide(second.request.transactionId, false)

        await vi.waitFor(async () => expect(await badge()).toBe('1'))
        expect(popups.get(tab.tabId)).toBe(shown(first.request))
    })
})
