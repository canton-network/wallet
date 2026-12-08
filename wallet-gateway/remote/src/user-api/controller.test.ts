// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { errorCodes } from '@canton-network/core-rpc-errors'
import { SigningProvider } from '@canton-network/core-signing-lib'
import type { AuthContext, Idp } from '@canton-network/core-wallet-auth'
import {
    NotificationService,
    SELF_ISSUED_LOGIN_EXPIRED,
    SignMessageService,
} from '@canton-network/core-wallet-services'
import {
    type MessageRaw,
    type Network as StoreNetwork,
    PartyLevelRight,
    type NewSession,
    type Transaction,
    type Wallet,
} from '@canton-network/core-wallet-store'
import { StoreInternal } from '@canton-network/core-wallet-store-inmemory'
import { getLogger } from '@logtape/logtape'
import { pino, type Logger } from 'pino'
import { sink } from 'pino-test'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { KernelInfo } from '../config/Config.ts'
import type { ConfigManagedIds } from '../config/ConfigUtils.ts'
import { ServerNotices } from '../notices/server-notices.ts'
import { ServerStatusService } from '../notices/server-status-service.ts'
import { GATEWAY_VERSION } from '../version.ts'
import { userController } from './controller.ts'

const ledgerMocks = vi.hoisted(() => ({
    get: vi.fn(),
    getWithRetry: vi.fn(),
    postWithRetry: vi.fn(),
    getSynchronizerId: vi.fn(),
}))

const mockNetworkStatus = vi.hoisted(() =>
    vi.fn().mockResolvedValue({
        isConnected: true,
        reason: undefined,
        cantonVersion: '3.4',
    } as {
        isConnected: boolean
        reason?: string
        cantonVersion?: string
    })
)

const walletAllocationMocks = vi.hoisted(() => ({
    createWallet: vi.fn(),
    allocateParty: vi.fn(),
}))

const walletSyncMocks = vi.hoisted(() => ({
    syncWallets: vi.fn().mockResolvedValue({
        added: [],
        updated: [],
        disabled: [],
    }),
    syncRights: vi.fn().mockResolvedValue([]),
    isWalletSyncNeeded: vi.fn().mockResolvedValue(false),
}))

const transactionServiceMocks = vi.hoisted(() => ({
    sign: vi.fn(),
    execute: vi.fn(),
}))

const signMessageServiceMocks = vi.hoisted(() => ({
    sign: vi.fn(),
    refreshMessage: vi.fn(),
    getMessage: vi.fn(),
    listMessages: vi.fn(),
    deleteMessage: vi.fn(),
}))

const selfIssuedAuthServiceMocks = vi.hoisted(() => ({
    signAccessToken: vi.fn(),
    getAccessTokenSignatureStatus: vi.fn(),
    verifySignedAccessToken: vi.fn(),
    connectWithSignedAccessToken: vi.fn(),
    listSigningProviderKeys: vi.fn(),
}))

vi.mock('@canton-network/core-ledger-client', async (importOriginal) => {
    const actual =
        await importOriginal<
            typeof import('@canton-network/core-ledger-client')
        >()
    return {
        ...actual,
        LedgerClient: vi.fn(function LedgerClientMock() {
            return {
                get: ledgerMocks.get,
                getWithRetry: ledgerMocks.getWithRetry,
                postWithRetry: ledgerMocks.postWithRetry,
                getSynchronizerId: ledgerMocks.getSynchronizerId,
            }
        }),
    }
})

vi.mock('@canton-network/core-wallet-services', async (importOriginal) => {
    const actual =
        await importOriginal<
            typeof import('@canton-network/core-wallet-services')
        >()
    return {
        ...actual,
        networkStatus: mockNetworkStatus,
        TransactionService: vi.fn(function TransactionServiceMock() {
            return transactionServiceMocks
        }),
        SignMessageService: vi.fn(function SignMessageServiceMock() {
            return signMessageServiceMocks
        }),
        SelfIssuedAuthService: vi.fn(function SelfIssuedAuthServiceMock() {
            return selfIssuedAuthServiceMocks
        }),
    }
})

vi.mock('../ledger/wallet-allocation/wallet-allocation-service.ts', () => ({
    WalletAllocationService: vi.fn(function WalletAllocationServiceMock() {
        return walletAllocationMocks
    }),
}))

vi.mock('../ledger/wallet-sync-service.ts', () => ({
    WalletSyncService: vi.fn(function WalletSyncServiceMock() {
        return walletSyncMocks
    }),
}))

vi.mock('../ledger/party-allocation-service.ts', () => ({
    PartyAllocationService: vi.fn(),
}))

const kernelInfo: KernelInfo = {
    id: 'kernel-test',
    clientType: 'browser',
}

const userUrl = 'https://user.example'

const regularUserId = 'user-1'
const adminUserId = 'admin-user'

const idp: Idp = {
    id: 'idp1',
    type: 'oauth',
    issuer: 'http://auth',
    configUrl: 'http://auth/.well-known/openid-configuration',
}

const storeNetwork: StoreNetwork = {
    id: 'network1',
    name: 'testnet',
    synchronizerId: 'sync1::fingerprint',
    description: 'Test',
    identityProviderId: 'idp1',
    ledgerApi: { baseUrl: 'http://ledger.test' },
    auth: {
        method: 'authorization_code',
        clientId: 'cid',
        scope: 'scope1 scope2',
        audience: 'aud',
    },
    adminAuth: {
        method: 'client_credentials',
        clientId: 'admin-cid',
        clientSecret: 'admin-secret',
        audience: 'admin-aud',
        scope: 'admin-scope',
    },
}

const auth: AuthContext = {
    userId: regularUserId,
    accessToken: 'access-token-1',
}

const adminAuth: AuthContext = {
    userId: adminUserId,
    accessToken: 'admin-access-token',
}

const session: NewSession = {
    id: 'session-1',
    origin: 'dapp-1',
    network: 'network1',
    accessToken: 'access-token-1',
}

const selfIssuedLoginAuth: AuthContext = {
    userId: regularUserId,
    accessToken: '',
    sessionId: session.id,
}

const pendingTransaction: Transaction = {
    id: 'tx-1',
    commandId: 'cmd-1',
    status: 'pending',
    preparedTransaction: 'blob',
    preparedTransactionHash: 'hash',
    origin: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
}

const primaryWallet: Wallet = {
    primary: true,
    partyId: 'party::namespace',
    status: 'allocated',
    hint: 'party',
    signingProviderId: SigningProvider.WALLET_KERNEL,
    publicKey: 'wallet-public-key',
    namespace: 'namespace',
    networkId: 'network1',
    userId: 'user-1',
    rights: [PartyLevelRight.CanActAs],
}

const participantWallet: Wallet = {
    ...primaryWallet,
    partyId: 'party::participant',
    signingProviderId: SigningProvider.PARTICIPANT,
}

async function createStore(
    logger: Logger,
    context: AuthContext | undefined,
    options: {
        withSession?: boolean
        withWallet?: boolean
        selfIssuedLogin?: boolean
    } = {}
): Promise<StoreInternal> {
    const {
        withSession = true,
        withWallet = true,
        selfIssuedLogin = false,
    } = options
    const network: StoreNetwork = selfIssuedLogin
        ? {
              ...storeNetwork,
              identityProviderId: 'self-issued-idp',
              auth: {
                  method: 'self_issued',
                  audience: 'participant-aud',
                  scope: 'daml_ledger_api',
              },
              adminAuth: {
                  method: 'client_credentials',
                  identityProviderId: idp.id,
                  clientId: 'admin-cid',
                  clientSecret: 'admin-secret',
                  audience: 'admin-aud',
                  scope: 'admin-scope',
              },
          }
        : storeNetwork
    const store = new StoreInternal(
        {
            idps: [
                idp,
                ...(selfIssuedLogin
                    ? [{ id: 'self-issued-idp', type: 'self_issued' as const }]
                    : []),
            ],
            networks: [network],
        },
        getLogger('mock'),
        context
    )
    if (context && withSession) {
        await store.setSession(
            selfIssuedLogin ? { ...session, accessToken: '' } : session
        )
    }
    if (context && withWallet) {
        await store.addWallet(primaryWallet)
    }
    return store
}

function createController(
    store: StoreInternal,
    notificationService: NotificationService,
    logger: Logger,
    context: AuthContext | undefined,
    drivers: Record<string, unknown> = {},
    adminId?: string,
    serverStatus = new ServerStatusService(new ServerNotices(logger)),
    configManaged: ConfigManagedIds = {
        idpIds: new Set(),
        networkIds: new Set(),
    }
) {
    return userController({
        kernelInfo,
        userUrl,
        store,
        notificationService,
        authContext: context,
        drivers,
        logger,
        hashingSchemeVersion: 'HASHING_SCHEME_VERSION_V3',
        adminUserId: adminId,
        serverStatus,
        configManaged,
    })
}

describe('userController', () => {
    let logger: Logger
    let notificationService: NotificationService

    beforeEach(() => {
        logger = pino({ level: 'silent' }, sink())
        notificationService = new NotificationService()
        ledgerMocks.get.mockReset()
        ledgerMocks.get.mockRejectedValue({
            code: 'USER_NOT_FOUND',
            cause: 'missing',
            errorCategory: 11,
        })
        ledgerMocks.getWithRetry.mockReset()
        ledgerMocks.getWithRetry.mockResolvedValue({ rights: [] })
        ledgerMocks.postWithRetry.mockReset()
        ledgerMocks.getSynchronizerId.mockReset()
        mockNetworkStatus.mockReset()
        mockNetworkStatus.mockResolvedValue({
            isConnected: true,
            reason: undefined,
            cantonVersion: '3.4',
        })
        walletAllocationMocks.createWallet.mockReset()
        walletAllocationMocks.allocateParty.mockReset()
        walletSyncMocks.syncWallets.mockReset()
        walletSyncMocks.syncWallets.mockResolvedValue({
            added: [],
            updated: [],
            disabled: [],
        })
        walletSyncMocks.syncRights.mockReset()
        walletSyncMocks.syncRights.mockResolvedValue([])
        walletSyncMocks.isWalletSyncNeeded.mockReset()
        walletSyncMocks.isWalletSyncNeeded.mockResolvedValue(false)
        transactionServiceMocks.sign.mockReset()
        transactionServiceMocks.execute.mockReset()
        signMessageServiceMocks.sign.mockReset()
        signMessageServiceMocks.refreshMessage.mockReset()
        signMessageServiceMocks.getMessage.mockReset()
        signMessageServiceMocks.listMessages.mockReset()
        signMessageServiceMocks.deleteMessage.mockReset()
        vi.mocked(SignMessageService).mockClear()
        selfIssuedAuthServiceMocks.signAccessToken.mockReset()
        selfIssuedAuthServiceMocks.getAccessTokenSignatureStatus.mockReset()
        selfIssuedAuthServiceMocks.verifySignedAccessToken.mockReset()
        selfIssuedAuthServiceMocks.verifySignedAccessToken.mockResolvedValue({
            status: 'verified',
            wallet: primaryWallet,
            accessToken: session.accessToken,
        })
        selfIssuedAuthServiceMocks.connectWithSignedAccessToken.mockReset()
        selfIssuedAuthServiceMocks.connectWithSignedAccessToken.mockResolvedValue(
            {
                status: 'connected',
                wallet: primaryWallet,
                accessToken: session.accessToken,
                session,
            }
        )
    })

    describe('startSelfIssuedLoginSession', () => {
        it('creates a tokenless session that selects the self-issued network', async () => {
            const selfIssuedNetwork = {
                ...storeNetwork,
                id: 'self-issued-network',
                auth: { method: 'self_issued' },
            } as unknown as StoreNetwork
            const store = new StoreInternal(
                { idps: [idp], networks: [selfIssuedNetwork] },
                getLogger('mock')
            )
            const controller = createController(
                store,
                notificationService,
                logger,
                undefined
            )

            const { sessionId } = await controller.startSelfIssuedLoginSession({
                username: 'alice',
                networkId: selfIssuedNetwork.id,
                origin: 'https://example.com',
            })

            await expect(
                store.getSelfIssuedLoginSession(sessionId)
            ).resolves.toEqual(
                expect.objectContaining({
                    id: sessionId,
                    origin: 'https://example.com',
                    network: selfIssuedNetwork.id,
                    userId: 'alice',
                })
            )
            const onboardingStore = store.withAuthContext({
                userId: 'alice',
                accessToken: '',
                sessionId,
            })
            await expect(onboardingStore.getCurrentNetwork()).resolves.toEqual(
                selfIssuedNetwork
            )
            await expect(
                store
                    .withAuthContext({ userId: 'alice', accessToken: '' })
                    .getCurrentNetwork()
            ).rejects.toThrow('No session found')
            await expect(
                store.getSelfIssuedLoginSession(sessionId)
            ).resolves.not.toHaveProperty('scopes')
        })

        it('stores the requested scopes on the login session', async () => {
            const selfIssuedNetwork = {
                ...storeNetwork,
                id: 'self-issued-network',
                auth: { method: 'self_issued' },
            } as unknown as StoreNetwork
            const store = new StoreInternal(
                { idps: [idp], networks: [selfIssuedNetwork] },
                getLogger('mock')
            )

            const { sessionId } = await createController(
                store,
                notificationService,
                logger,
                undefined
            ).startSelfIssuedLoginSession({
                username: 'alice',
                networkId: selfIssuedNetwork.id,
                origin: 'https://example.com',
                scopes: ['ledger:read', 'users:self'],
            })

            await expect(
                store.getSelfIssuedLoginSession(sessionId)
            ).resolves.toEqual(
                expect.objectContaining({
                    id: sessionId,
                    userId: 'alice',
                    scopes: ['ledger:read', 'users:self'],
                })
            )
        })

        it('rejects a requested scope containing whitespace', async () => {
            const selfIssuedNetwork = {
                ...storeNetwork,
                id: 'self-issued-network',
                auth: { method: 'self_issued' },
            } as unknown as StoreNetwork
            const store = new StoreInternal(
                { idps: [idp], networks: [selfIssuedNetwork] },
                getLogger('mock')
            )

            await expect(
                createController(
                    store,
                    notificationService,
                    logger,
                    undefined
                ).startSelfIssuedLoginSession({
                    username: 'alice',
                    networkId: selfIssuedNetwork.id,
                    origin: 'https://example.com',
                    scopes: ['ledger:read daml_admin'],
                })
            ).rejects.toThrow(
                'Scope "ledger:read daml_admin" must not contain whitespace'
            )
        })

        it('refuses a session when the ledger user exists but cannot use self-issued auth', async () => {
            const selfIssuedNetwork = {
                ...storeNetwork,
                id: 'self-issued-network',
                auth: { method: 'self_issued' },
            } as unknown as StoreNetwork
            const store = new StoreInternal(
                { idps: [idp], networks: [selfIssuedNetwork] },
                getLogger('mock')
            )
            ledgerMocks.get.mockResolvedValue({
                user: { id: 'alice', primaryParty: 'alice::ns' },
            })

            await expect(
                createController(
                    store,
                    notificationService,
                    logger,
                    undefined
                ).startSelfIssuedLoginSession({
                    username: 'alice',
                    networkId: selfIssuedNetwork.id,
                    origin: 'https://example.com',
                })
            ).rejects.toThrow(
                'Self-issued login is not available for this user.'
            )
        })
    })

    describe('listSigningProviders', () => {
        it('returns the registered signing provider ids and their names', async () => {
            const store = await createStore(logger, auth)
            const controller = createController(
                store,
                notificationService,
                logger,
                auth,
                {
                    [SigningProvider.PARTICIPANT]: {
                        label: 'Participant Node',
                    },
                    [SigningProvider.FIREBLOCKS]: { label: 'Fireblocks' },
                }
            )

            await expect(controller.listSigningProviders()).resolves.toEqual({
                signingProviders: [
                    {
                        id: SigningProvider.PARTICIPANT,
                        label: 'Participant Node',
                    },
                    { id: SigningProvider.FIREBLOCKS, label: 'Fireblocks' },
                ],
            })
        })
    })

    describe('removeSelfIssuedLoginSession', () => {
        it('deletes the tokenless session and leaves a session that already has an access token', async () => {
            const selfIssuedNetwork = {
                ...storeNetwork,
                id: 'self-issued-network',
                auth: { method: 'self_issued' },
            } as unknown as StoreNetwork
            const store = new StoreInternal(
                { idps: [idp], networks: [selfIssuedNetwork] },
                getLogger('mock')
            )
            const { sessionId } = await createController(
                store,
                notificationService,
                logger,
                undefined
            ).startSelfIssuedLoginSession({
                username: 'alice',
                networkId: selfIssuedNetwork.id,
                origin: 'https://example.com',
            })
            const loginAuth = {
                userId: 'alice',
                accessToken: '',
                sessionId,
            }

            await createController(
                store,
                notificationService,
                logger,
                loginAuth
            ).removeSelfIssuedLoginSession({ sessionId })

            await expect(
                store.getSelfIssuedLoginSession(sessionId)
            ).resolves.toBeUndefined()

            await store.withAuthContext(loginAuth).setSession({
                id: sessionId,
                origin: 'https://example.com',
                network: selfIssuedNetwork.id,
            })
            await store
                .withAuthContext(loginAuth)
                .upgradeSelfIssuedLoginSession(
                    sessionId,
                    'access-token',
                    'login-message'
                )

            await createController(store, notificationService, logger, {
                ...loginAuth,
                accessToken: 'access-token',
            }).removeSelfIssuedLoginSession({ sessionId })

            await expect(
                store
                    .withAuthContext({
                        userId: 'alice',
                        accessToken: 'access-token',
                    })
                    .getSession('access-token')
            ).resolves.toEqual(expect.objectContaining({ id: sessionId }))
        })
    })

    describe('signSelfIssuedAccessToken', () => {
        it('throws without a self-issued login session', async () => {
            const store = await createStore(logger, auth)

            await expect(
                createController(
                    store,
                    notificationService,
                    logger,
                    auth
                ).signSelfIssuedAccessToken({
                    sessionId: session.id,
                    partyId: primaryWallet.partyId,
                })
            ).rejects.toThrow('No self-issued login session found')
            expect(
                selfIssuedAuthServiceMocks.signAccessToken
            ).not.toHaveBeenCalled()
        })

        it('returns the verified token without completing the login when it is signed immediately', async () => {
            const store = await createStore(logger, selfIssuedLoginAuth, {
                selfIssuedLogin: true,
            })
            selfIssuedAuthServiceMocks.signAccessToken.mockResolvedValue({
                messageId: 'login-message',
                status: 'signed',
            })

            const result = await createController(
                store,
                notificationService,
                logger,
                selfIssuedLoginAuth
            ).signSelfIssuedAccessToken({
                sessionId: session.id,
                partyId: primaryWallet.partyId,
            })

            expect(
                selfIssuedAuthServiceMocks.signAccessToken
            ).toHaveBeenCalledWith(primaryWallet.partyId)
            expect(
                selfIssuedAuthServiceMocks.verifySignedAccessToken
            ).toHaveBeenCalledWith('login-message')
            expect(
                selfIssuedAuthServiceMocks.connectWithSignedAccessToken
            ).not.toHaveBeenCalled()
            expect(result).toEqual({
                status: 'signed',
                messageId: 'login-message',
                wallet: primaryWallet,
                accessToken: session.accessToken,
            })
        })

        it('returns awaiting-signature without completing the login', async () => {
            const store = await createStore(logger, selfIssuedLoginAuth, {
                selfIssuedLogin: true,
            })
            selfIssuedAuthServiceMocks.signAccessToken.mockResolvedValue({
                messageId: 'login-message',
                status: 'awaiting-signature',
            })

            const result = await createController(
                store,
                notificationService,
                logger,
                selfIssuedLoginAuth
            ).signSelfIssuedAccessToken({
                sessionId: session.id,
                partyId: primaryWallet.partyId,
            })

            expect(result).toEqual({
                status: 'awaiting-signature',
                messageId: 'login-message',
            })
            expect(
                selfIssuedAuthServiceMocks.verifySignedAccessToken
            ).not.toHaveBeenCalled()
        })

        it('returns failed without completing the login', async () => {
            const store = await createStore(logger, selfIssuedLoginAuth, {
                selfIssuedLogin: true,
            })
            selfIssuedAuthServiceMocks.signAccessToken.mockResolvedValue({
                messageId: 'login-message',
                status: 'failed',
                failureReason: 'Signing provider returned status: rejected',
            })

            const result = await createController(
                store,
                notificationService,
                logger,
                selfIssuedLoginAuth
            ).signSelfIssuedAccessToken({
                sessionId: session.id,
                partyId: primaryWallet.partyId,
            })

            expect(result).toEqual({
                status: 'failed',
                messageId: 'login-message',
                failureReason: 'Signing provider returned status: rejected',
            })
            expect(
                selfIssuedAuthServiceMocks.verifySignedAccessToken
            ).not.toHaveBeenCalled()
        })
    })

    describe('getSignSelfIssuedAccessTokenStatus', () => {
        it('throws without a self-issued login session', async () => {
            const store = await createStore(logger, auth)

            await expect(
                createController(
                    store,
                    notificationService,
                    logger,
                    auth
                ).getSignSelfIssuedAccessTokenStatus({
                    sessionId: session.id,
                    messageId: 'login-message',
                })
            ).rejects.toThrow('No self-issued login session found')
            expect(
                selfIssuedAuthServiceMocks.getAccessTokenSignatureStatus
            ).not.toHaveBeenCalled()
        })

        it('returns the verified token without completing the login once it is signed', async () => {
            const store = await createStore(logger, selfIssuedLoginAuth, {
                selfIssuedLogin: true,
            })
            selfIssuedAuthServiceMocks.getAccessTokenSignatureStatus.mockResolvedValue(
                { messageId: 'login-message', status: 'signed' }
            )

            const result = await createController(
                store,
                notificationService,
                logger,
                selfIssuedLoginAuth
            ).getSignSelfIssuedAccessTokenStatus({
                sessionId: session.id,
                messageId: 'login-message',
            })

            expect(
                selfIssuedAuthServiceMocks.getAccessTokenSignatureStatus
            ).toHaveBeenCalledWith('login-message')
            expect(
                selfIssuedAuthServiceMocks.verifySignedAccessToken
            ).toHaveBeenCalledWith('login-message')
            expect(
                selfIssuedAuthServiceMocks.connectWithSignedAccessToken
            ).not.toHaveBeenCalled()
            expect(result).toEqual({
                status: 'signed',
                messageId: 'login-message',
                wallet: primaryWallet,
                accessToken: session.accessToken,
            })
        })

        it('returns awaiting-signature while the provider awaits approval', async () => {
            const store = await createStore(logger, selfIssuedLoginAuth, {
                selfIssuedLogin: true,
            })
            selfIssuedAuthServiceMocks.getAccessTokenSignatureStatus.mockResolvedValue(
                { messageId: 'login-message', status: 'awaiting-signature' }
            )

            const result = await createController(
                store,
                notificationService,
                logger,
                selfIssuedLoginAuth
            ).getSignSelfIssuedAccessTokenStatus({
                sessionId: session.id,
                messageId: 'login-message',
            })

            expect(result).toEqual({
                status: 'awaiting-signature',
                messageId: 'login-message',
            })
            expect(
                selfIssuedAuthServiceMocks.verifySignedAccessToken
            ).not.toHaveBeenCalled()
        })

        it('returns failed when the provider rejected the token', async () => {
            const store = await createStore(logger, selfIssuedLoginAuth, {
                selfIssuedLogin: true,
            })
            selfIssuedAuthServiceMocks.getAccessTokenSignatureStatus.mockResolvedValue(
                {
                    messageId: 'login-message',
                    status: 'failed',
                    failureReason: 'Signing provider returned status: rejected',
                }
            )

            const result = await createController(
                store,
                notificationService,
                logger,
                selfIssuedLoginAuth
            ).getSignSelfIssuedAccessTokenStatus({
                sessionId: session.id,
                messageId: 'login-message',
            })

            expect(result).toEqual({
                status: 'failed',
                messageId: 'login-message',
                failureReason: 'Signing provider returned status: rejected',
            })
            expect(
                selfIssuedAuthServiceMocks.verifySignedAccessToken
            ).not.toHaveBeenCalled()
        })

        it('returns failed when the signed token cannot be used to log in', async () => {
            const store = await createStore(logger, selfIssuedLoginAuth, {
                selfIssuedLogin: true,
            })
            selfIssuedAuthServiceMocks.getAccessTokenSignatureStatus.mockResolvedValue(
                { messageId: 'login-message', status: 'signed' }
            )
            selfIssuedAuthServiceMocks.verifySignedAccessToken.mockResolvedValue(
                {
                    status: 'failed',
                    failureReason: SELF_ISSUED_LOGIN_EXPIRED,
                }
            )

            const result = await createController(
                store,
                notificationService,
                logger,
                selfIssuedLoginAuth
            ).getSignSelfIssuedAccessTokenStatus({
                sessionId: session.id,
                messageId: 'login-message',
            })

            expect(result).toEqual({
                status: 'failed',
                messageId: 'login-message',
                failureReason: SELF_ISSUED_LOGIN_EXPIRED,
            })
        })

        it('throws when verifying the token fails for a retryable reason', async () => {
            const store = await createStore(logger, selfIssuedLoginAuth, {
                selfIssuedLogin: true,
            })
            selfIssuedAuthServiceMocks.getAccessTokenSignatureStatus.mockResolvedValue(
                { messageId: 'login-message', status: 'signed' }
            )
            selfIssuedAuthServiceMocks.verifySignedAccessToken.mockRejectedValue(
                new TypeError('fetch failed')
            )

            await expect(
                createController(
                    store,
                    notificationService,
                    logger,
                    selfIssuedLoginAuth
                ).getSignSelfIssuedAccessTokenStatus({
                    sessionId: session.id,
                    messageId: 'login-message',
                })
            ).rejects.toThrow('fetch failed')
        })
    })

    describe('completeSelfIssuedLogin', () => {
        it('throws without a self-issued login session', async () => {
            const store = await createStore(logger, auth)

            await expect(
                createController(
                    store,
                    notificationService,
                    logger,
                    auth
                ).completeSelfIssuedLogin({
                    sessionId: session.id,
                    messageId: 'login-message',
                })
            ).rejects.toThrow('No self-issued login session found')
            expect(
                selfIssuedAuthServiceMocks.connectWithSignedAccessToken
            ).not.toHaveBeenCalled()
        })

        it('adds the signed token to the session and emits connected', async () => {
            const store = await createStore(logger, selfIssuedLoginAuth, {
                selfIssuedLogin: true,
            })
            // The auth service would store this signed-in session, but it's mocked.
            await store.setSession({ ...session, id: 'connected-session' })
            const emitSpy = vi.spyOn(
                notificationService.getNotifier(session.id),
                'emit'
            )

            const result = await createController(
                store,
                notificationService,
                logger,
                selfIssuedLoginAuth
            ).completeSelfIssuedLogin({
                sessionId: session.id,
                messageId: 'login-message',
            })

            expect(
                selfIssuedAuthServiceMocks.connectWithSignedAccessToken
            ).toHaveBeenCalledWith('login-message')
            expect(result).toEqual({
                status: 'connected',
                wallet: primaryWallet,
                accessToken: session.accessToken,
                sessionId: session.id,
            })
            expect(emitSpy).toHaveBeenCalledWith(
                'connected',
                expect.objectContaining({
                    session: {
                        accessToken: session.accessToken,
                        userId: selfIssuedLoginAuth.userId,
                    },
                })
            )
        })

        it('returns failed without emitting when the token can no longer be used', async () => {
            const store = await createStore(logger, selfIssuedLoginAuth, {
                selfIssuedLogin: true,
            })
            selfIssuedAuthServiceMocks.connectWithSignedAccessToken.mockResolvedValue(
                { status: 'failed', failureReason: SELF_ISSUED_LOGIN_EXPIRED }
            )
            const emitSpy = vi.spyOn(
                notificationService.getNotifier(session.id),
                'emit'
            )

            const result = await createController(
                store,
                notificationService,
                logger,
                selfIssuedLoginAuth
            ).completeSelfIssuedLogin({
                sessionId: session.id,
                messageId: 'login-message',
            })

            expect(result).toEqual({
                status: 'failed',
                messageId: 'login-message',
                failureReason: SELF_ISSUED_LOGIN_EXPIRED,
            })
            expect(emitSpy).not.toHaveBeenCalled()
        })
    })

    describe('listSelfIssuedSigningProviderKeys', () => {
        const drivers = { [SigningProvider.FIREBLOCKS]: {} }

        it('throws for a signing provider that is not configured', async () => {
            const store = await createStore(logger, auth)

            await expect(
                createController(
                    store,
                    notificationService,
                    logger,
                    selfIssuedLoginAuth
                ).listSelfIssuedSigningProviderKeys({
                    sessionId: session.id,
                    signingProviderId: SigningProvider.FIREBLOCKS,
                })
            ).rejects.toThrow('Signing provider fireblocks not supported')
            expect(
                selfIssuedAuthServiceMocks.listSigningProviderKeys
            ).not.toHaveBeenCalled()
        })

        it('throws without a self-issued login session', async () => {
            const store = await createStore(logger, auth)

            await expect(
                createController(
                    store,
                    notificationService,
                    logger,
                    auth,
                    drivers
                ).listSelfIssuedSigningProviderKeys({
                    sessionId: session.id,
                    signingProviderId: SigningProvider.FIREBLOCKS,
                })
            ).rejects.toThrow('No self-issued login session found')
        })

        it('returns the signing provider keys', async () => {
            const store = await createStore(logger, selfIssuedLoginAuth, {
                selfIssuedLogin: true,
            })
            const keys = {
                keys: [{ id: 'key-1', name: 'vault-1', publicKey: 'pk' }],
            }
            selfIssuedAuthServiceMocks.listSigningProviderKeys.mockResolvedValue(
                keys
            )

            await expect(
                createController(
                    store,
                    notificationService,
                    logger,
                    selfIssuedLoginAuth,
                    drivers
                ).listSelfIssuedSigningProviderKeys({
                    sessionId: session.id,
                    signingProviderId: SigningProvider.FIREBLOCKS,
                })
            ).resolves.toEqual(keys)
            expect(
                selfIssuedAuthServiceMocks.listSigningProviderKeys
            ).toHaveBeenCalledWith(SigningProvider.FIREBLOCKS)
        })
    })

    describe('getUser', () => {
        it('returns user id and isAdmin false for a regular user', async () => {
            const store = await createStore(logger, auth)
            const controller = createController(
                store,
                notificationService,
                logger,
                auth,
                {},
                adminUserId
            )

            await expect(controller.getUser()).resolves.toEqual({
                userId: regularUserId,
                isAdmin: false,
            })
        })

        it('returns isAdmin true when the user matches adminUserId', async () => {
            const store = await createStore(logger, adminAuth)
            const controller = createController(
                store,
                notificationService,
                logger,
                adminAuth,
                {},
                adminUserId
            )

            await expect(controller.getUser()).resolves.toEqual({
                userId: adminUserId,
                isAdmin: true,
            })
        })

        it('throws when auth context is missing', async () => {
            const store = await createStore(logger, auth, {
                withSession: false,
            })
            const controller = createController(
                store,
                notificationService,
                logger,
                undefined
            )

            await expect(controller.getUser()).rejects.toThrow()
        })
    })

    describe('getServerStatus', () => {
        function createServerStatus(): ServerStatusService {
            const notices = new ServerNotices(logger)
            notices.report({
                id: 'deprecated-config:server.tls',
                severity: 'warning',
                message: 'server.tls is deprecated',
            })
            return new ServerStatusService(notices)
        }

        it('rejects non-admin users', async () => {
            const store = await createStore(logger, auth)
            const controller = createController(
                store,
                notificationService,
                logger,
                auth,
                {},
                adminUserId,
                createServerStatus()
            )

            await expect(controller.getServerStatus()).rejects.toThrow(
                'Unauthorized'
            )
        })

        it('returns notices and config for the admin user', async () => {
            const store = await createStore(logger, adminAuth)
            const controller = createController(
                store,
                notificationService,
                logger,
                adminAuth,
                {},
                adminUserId,
                createServerStatus()
            )

            await expect(controller.getServerStatus()).resolves.toEqual({
                version: GATEWAY_VERSION,
                notices: [
                    expect.objectContaining({
                        id: 'deprecated-config:server.tls',
                        severity: 'warning',
                    }),
                ],
            })
        })
    })

    describe('networks', () => {
        it('rejects addNetwork for non-admin users', async () => {
            const store = await createStore(logger, auth)
            const controller = createController(
                store,
                notificationService,
                logger,
                auth,
                {},
                adminUserId
            )

            await expect(
                controller.addNetwork({
                    network: {
                        id: 'net-new',
                        name: 'New Net',
                        synchronizerId: 'sync::fingerprint',
                        identityProviderId: 'idp1',
                        ledgerApi: 'http://ledger.new',
                        auth: storeNetwork.auth,
                        description: 'description',
                    },
                })
            ).rejects.toThrow('Unauthorized')
        })

        it('adds a new network for the admin user', async () => {
            const store = await createStore(logger, adminAuth)
            const addSpy = vi.spyOn(store, 'addNetwork')
            const controller = createController(
                store,
                notificationService,
                logger,
                adminAuth,
                {},
                adminUserId
            )

            await controller.addNetwork({
                network: {
                    id: 'net-new',
                    name: 'New Net',
                    synchronizerId: 'sync::fingerprint',
                    identityProviderId: 'idp1',
                    ledgerApi: 'http://ledger.new',
                    auth: storeNetwork.auth,
                    description: 'description',
                },
            })

            expect(addSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    id: 'net-new',
                    ledgerApi: { baseUrl: 'http://ledger.new' },
                })
            )
        })

        it('rejects a new network referencing an unknown identity provider', async () => {
            const store = await createStore(logger, adminAuth)
            const addSpy = vi.spyOn(store, 'addNetwork')
            const controller = createController(
                store,
                notificationService,
                logger,
                adminAuth,
                {},
                adminUserId
            )

            await expect(
                controller.addNetwork({
                    network: {
                        id: 'net-new',
                        name: 'New Net',
                        synchronizerId: 'sync::fingerprint',
                        identityProviderId: 'missing-idp',
                        ledgerApi: 'http://ledger.new',
                        auth: storeNetwork.auth,
                        description: 'description',
                    },
                })
            ).rejects.toThrow('Identity provider "missing-idp" not found')

            expect(addSpy).not.toHaveBeenCalled()
        })

        it('updates an existing network for the admin user', async () => {
            const store = await createStore(logger, adminAuth)
            const updateSpy = vi.spyOn(store, 'updateNetwork')
            const controller = createController(
                store,
                notificationService,
                logger,
                adminAuth,
                {},
                adminUserId
            )

            await controller.addNetwork({
                network: {
                    id: 'network1',
                    name: 'Renamed Net',
                    synchronizerId: storeNetwork.synchronizerId,
                    identityProviderId: 'idp1',
                    ledgerApi: 'http://ledger.updated',
                    auth: storeNetwork.auth,
                    description: 'description',
                },
            })

            expect(updateSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    id: 'network1',
                    name: 'Renamed Net',
                })
            )
        })

        it('rejects an update with an unknown auth identity provider override', async () => {
            const store = await createStore(logger, adminAuth)
            const updateSpy = vi.spyOn(store, 'updateNetwork')
            const controller = createController(
                store,
                notificationService,
                logger,
                adminAuth,
                {},
                adminUserId
            )

            await expect(
                controller.addNetwork({
                    network: {
                        id: 'network1',
                        name: 'Renamed Net',
                        synchronizerId: storeNetwork.synchronizerId,
                        identityProviderId: 'idp1',
                        ledgerApi: 'http://ledger.updated',
                        auth: storeNetwork.auth,
                        adminAuth: {
                            method: 'client_credentials',
                            identityProviderId: 'missing-admin-idp',
                            clientId: 'admin-cid',
                            clientSecret: 'admin-secret',
                            audience: 'admin-aud',
                            scope: 'admin-scope',
                        },
                        description: 'description',
                    },
                })
            ).rejects.toThrow('Identity provider "missing-admin-idp" not found')

            expect(updateSpy).not.toHaveBeenCalled()
        })

        it('removes a network for the admin user', async () => {
            const store = await createStore(logger, adminAuth)
            const removeSpy = vi.spyOn(store, 'removeNetwork')
            const controller = createController(
                store,
                notificationService,
                logger,
                adminAuth,
                {},
                adminUserId
            )

            await controller.removeNetwork({ networkName: 'testnet' })

            expect(removeSpy).toHaveBeenCalledWith('testnet')
        })

        it('lists networks with ledgerApi as a string', async () => {
            const store = await createStore(logger, auth)
            const controller = createController(
                store,
                notificationService,
                logger,
                auth
            )

            const result = await controller.listNetworks()

            expect(result.networks).toHaveLength(1)
            expect(result.networks[0]).toMatchObject({
                id: 'network1',
                ledgerApi: 'http://ledger.test',
            })
        })
    })

    describe('selfSignedAccessToken', () => {
        const selfSignedIdp: Idp = {
            id: 'idp-self-signed',
            type: 'self_signed',
            issuer: 'unsafe-auth',
        }

        const selfSignedNetwork: StoreNetwork = {
            id: 'network-self-signed',
            name: 'Self Signed',
            description: 'Test',
            identityProviderId: 'idp-self-signed',
            ledgerApi: { baseUrl: 'http://ledger.test' },
            auth: {
                method: 'self_signed',
                issuer: 'self-signed',
                audience: 'aud',
                scope: 'scope',
                clientId: 'operator',
                clientSecret: 'network-secret',
            },
        }

        it('mints a token when the client secret matches the network', async () => {
            const store = new StoreInternal(
                { idps: [selfSignedIdp], networks: [selfSignedNetwork] },
                getLogger('mock')
            )
            const controller = createController(
                store,
                notificationService,
                logger,
                undefined
            )

            const result = await controller.selfSignedAccessToken({
                networkId: 'network-self-signed',
                clientId: 'test-user',
                clientSecret: 'network-secret',
            })

            expect(typeof result.accessToken).toBe('string')
            const header = JSON.parse(
                Buffer.from(
                    result.accessToken.split('.')[0]!,
                    'base64url'
                ).toString()
            )
            const payload = JSON.parse(
                Buffer.from(
                    result.accessToken.split('.')[1]!,
                    'base64url'
                ).toString()
            )
            expect(header.kid).toBe('network-self-signed')
            expect(payload.sub).toBe('test-user')
            expect(payload.scope).toBe('scope')
        })

        it('adds the requested scopes to the network scope', async () => {
            const store = new StoreInternal(
                {
                    idps: [selfSignedIdp],
                    networks: [
                        {
                            ...selfSignedNetwork,
                            auth: {
                                ...selfSignedNetwork.auth,
                                scope: 'daml_ledger_api openid',
                            },
                        },
                    ],
                },
                getLogger('mock')
            )
            const controller = createController(
                store,
                notificationService,
                logger,
                undefined
            )

            const result = await controller.selfSignedAccessToken({
                networkId: 'network-self-signed',
                clientId: 'test-user',
                clientSecret: 'network-secret',
                scopes: [' ledger:read ', 'openid', '', '  ', 'l:pkg:#pkg-one'],
            })

            const payload = JSON.parse(
                Buffer.from(
                    result.accessToken.split('.')[1]!,
                    'base64url'
                ).toString()
            )
            expect(payload.scope).toBe(
                'daml_ledger_api openid ledger:read l:pkg:#pkg-one'
            )
        })

        it('rejects a requested scope containing whitespace', async () => {
            const store = new StoreInternal(
                { idps: [selfSignedIdp], networks: [selfSignedNetwork] },
                getLogger('mock')
            )
            const controller = createController(
                store,
                notificationService,
                logger,
                undefined
            )

            await expect(
                controller.selfSignedAccessToken({
                    networkId: 'network-self-signed',
                    clientId: 'test-user',
                    clientSecret: 'network-secret',
                    scopes: ['ledger:read daml_admin'],
                })
            ).rejects.toMatchObject({
                code: errorCodes.rpc.invalidParams,
                message:
                    'Scope "ledger:read daml_admin" must not contain whitespace',
            })
        })

        it('rejects when the client secret does not match', async () => {
            const store = new StoreInternal(
                { idps: [selfSignedIdp], networks: [selfSignedNetwork] },
                getLogger('mock')
            )
            const controller = createController(
                store,
                notificationService,
                logger,
                undefined
            )

            await expect(
                controller.selfSignedAccessToken({
                    networkId: 'network-self-signed',
                    clientId: 'test-user',
                    clientSecret: 'wrong-secret',
                })
            ).rejects.toThrow('Invalid client secret')
        })
    })

    describe('idps', () => {
        it('adds and removes an idp for the admin user', async () => {
            const store = await createStore(logger, adminAuth)
            const addIdpSpy = vi.spyOn(store, 'addIdp')
            const removeIdpSpy = vi.spyOn(store, 'removeIdp')
            const controller = createController(
                store,
                notificationService,
                logger,
                adminAuth,
                {},
                adminUserId
            )

            const newIdp: Idp = {
                id: 'idp-new',
                type: 'self_signed',
                issuer: 'self',
            }
            await controller.addIdp({ idp: newIdp })
            expect(addIdpSpy).toHaveBeenCalledWith(newIdp)

            await controller.removeIdp({ identityProviderId: 'idp-new' })
            expect(removeIdpSpy).toHaveBeenCalledWith('idp-new')
        })

        it('updates an existing idp for the admin user', async () => {
            const store = await createStore(logger, adminAuth)
            const updateIdpSpy = vi.spyOn(store, 'updateIdp')
            const controller = createController(
                store,
                notificationService,
                logger,
                adminAuth,
                {},
                adminUserId
            )

            const updatedIdp: Idp = {
                ...idp,
                issuer: 'http://auth-updated',
            }
            await controller.addIdp({ idp: updatedIdp })

            expect(updateIdpSpy).toHaveBeenCalledWith(updatedIdp)
        })

        it('lists idps from the store', async () => {
            const store = await createStore(logger, auth)
            const controller = createController(
                store,
                notificationService,
                logger,
                auth
            )

            await expect(controller.listIdps()).resolves.toEqual({
                idps: [idp],
            })
        })
    })

    describe('config-managed idps and networks', () => {
        const configManaged: ConfigManagedIds = {
            idpIds: new Set([idp.id]),
            networkIds: new Set([storeNetwork.id]),
        }

        async function createAdminController() {
            const store = await createStore(logger, adminAuth)
            const controller = createController(
                store,
                notificationService,
                logger,
                adminAuth,
                {},
                adminUserId,
                undefined,
                configManaged
            )
            return { store, controller }
        }

        it('lists the config-managed ids', async () => {
            const { controller } = await createAdminController()

            await expect(controller.listIdps()).resolves.toMatchObject({
                configManagedIds: [idp.id],
            })
            await expect(controller.listNetworks()).resolves.toMatchObject({
                configManagedIds: [storeNetwork.id],
            })
        })

        it.each([
            ['another user', auth],
            ['an unauthenticated caller', undefined],
        ])(
            'does not list the config-managed ids for %s',
            async (_, context) => {
                const store = await createStore(logger, context)
                const controller = createController(
                    store,
                    notificationService,
                    logger,
                    context,
                    {},
                    adminUserId,
                    undefined,
                    configManaged
                )

                expect(await controller.listIdps()).not.toHaveProperty(
                    'configManagedIds'
                )
                expect(await controller.listNetworks()).not.toHaveProperty(
                    'configManagedIds'
                )
            }
        )

        it('does not return the secrets of config-managed networks', async () => {
            const { controller } = await createAdminController()

            const { network } = await controller.getNetwork({
                networkId: storeNetwork.id,
            })

            expect(network.adminAuth).toMatchObject({
                method: 'client_credentials',
                clientId: 'admin-cid',
                clientSecret: '',
            })
        })

        it('returns the secrets of networks managed at runtime', async () => {
            const store = await createStore(logger, adminAuth)
            const controller = createController(
                store,
                notificationService,
                logger,
                adminAuth,
                {},
                adminUserId
            )

            const { network } = await controller.getNetwork({
                networkId: storeNetwork.id,
            })

            expect(network.adminAuth).toMatchObject({
                clientSecret: 'admin-secret',
            })
        })

        it('rejects changes to config-managed networks', async () => {
            const { store, controller } = await createAdminController()
            const updateSpy = vi.spyOn(store, 'updateNetwork')
            const removeSpy = vi.spyOn(store, 'removeNetwork')

            await expect(
                controller.addNetwork({
                    network: {
                        id: storeNetwork.id,
                        name: storeNetwork.name,
                        description: storeNetwork.description,
                        identityProviderId: storeNetwork.identityProviderId,
                        ledgerApi: storeNetwork.ledgerApi.baseUrl,
                        auth: storeNetwork.auth,
                    },
                })
            ).rejects.toThrow(
                'Network network1 is managed by the config file and cannot be changed at runtime'
            )
            await expect(
                controller.removeNetwork({ networkName: storeNetwork.id })
            ).rejects.toThrow('is managed by the config file')

            expect(updateSpy).not.toHaveBeenCalled()
            expect(removeSpy).not.toHaveBeenCalled()
        })

        it('rejects changes to config-managed idps', async () => {
            const { store, controller } = await createAdminController()
            const updateSpy = vi.spyOn(store, 'updateIdp')
            const removeSpy = vi.spyOn(store, 'removeIdp')

            await expect(
                controller.addIdp({ idp: { ...idp, issuer: 'http://other' } })
            ).rejects.toThrow(
                'Identity provider idp1 is managed by the config file and cannot be changed at runtime'
            )
            await expect(
                controller.removeIdp({ identityProviderId: idp.id })
            ).rejects.toThrow('is managed by the config file')

            expect(updateSpy).not.toHaveBeenCalled()
            expect(removeSpy).not.toHaveBeenCalled()
        })
    })

    describe('setPrimaryWallet', () => {
        it('sets the primary wallet and emits accountsChanged', async () => {
            const store = await createStore(logger, auth)
            const setPrimarySpy = vi.spyOn(store, 'setPrimaryWallet')
            const notifier = notificationService.getNotifier('user-1')
            const emitSpy = vi.spyOn(notifier, 'emit')
            const controller = createController(
                store,
                notificationService,
                logger,
                auth
            )

            await controller.setPrimaryWallet({ partyId: 'party::namespace' })

            expect(setPrimarySpy).toHaveBeenCalledWith('party::namespace')
            expect(emitSpy).toHaveBeenCalledWith(
                'accountsChanged',
                expect.arrayContaining([
                    expect.objectContaining({ partyId: 'party::namespace' }),
                ])
            )
        })
    })

    describe('listWallets', () => {
        it('returns wallets from the store', async () => {
            const store = await createStore(logger, auth)
            const controller = createController(
                store,
                notificationService,
                logger,
                auth
            )

            const wallets = await controller.listWallets({})
            expect(wallets).toHaveLength(1)
            expect(wallets[0]?.partyId).toBe('party::namespace')
        })
    })

    describe('message signing', () => {
        const pendingMessage: MessageRaw = {
            id: 'msg-1',
            kind: 'regular',
            status: 'pending',
            userId: auth.userId,
            partyId: primaryWallet.partyId,
            publicKey: primaryWallet.publicKey,
            message: 'Sign this',
            origin: 'https://dapp.example',
            createdAt: new Date('2026-01-01T00:00:00.000Z'),
        }

        async function storeWithMessage(
            message: MessageRaw = pendingMessage
        ): Promise<StoreInternal> {
            const store = await createStore(logger, auth)
            await store.setMessageRaw(message)
            return store
        }

        describe('getMessageToSign', () => {
            it('throws when there is no session', async () => {
                const store = await createStore(logger, auth, {
                    withSession: false,
                })
                const controller = createController(
                    store,
                    notificationService,
                    logger,
                    auth
                )

                await expect(
                    controller.getMessageToSign({ messageId: 'msg-1' })
                ).rejects.toThrow('No active session found')
                expect(
                    signMessageServiceMocks.getMessage
                ).not.toHaveBeenCalled()
            })

            it('delegates to SignMessageService.getMessage', async () => {
                const store = await storeWithMessage()
                const result = { message: { id: 'msg-1' } }
                signMessageServiceMocks.getMessage.mockResolvedValue(result)
                const controller = createController(
                    store,
                    notificationService,
                    logger,
                    auth
                )

                const response = await controller.getMessageToSign({
                    messageId: 'msg-1',
                })

                expect(
                    signMessageServiceMocks.getMessage
                ).toHaveBeenCalledExactlyOnceWith('msg-1', 'regular')
                expect(response).toEqual(result)
            })
        })

        describe('listMessagesToSign', () => {
            it('throws when there is no session', async () => {
                const store = await createStore(logger, auth, {
                    withSession: false,
                })
                const controller = createController(
                    store,
                    notificationService,
                    logger,
                    auth
                )

                await expect(controller.listMessagesToSign()).rejects.toThrow(
                    'No active session found'
                )
                expect(
                    signMessageServiceMocks.listMessages
                ).not.toHaveBeenCalled()
            })

            it('delegates to SignMessageService.listMessages', async () => {
                const store = await storeWithMessage()
                const result = { messages: [{ id: 'msg-1' }] }
                signMessageServiceMocks.listMessages.mockResolvedValue(result)
                const controller = createController(
                    store,
                    notificationService,
                    logger,
                    auth
                )

                const response = await controller.listMessagesToSign()

                expect(
                    signMessageServiceMocks.listMessages
                ).toHaveBeenCalledExactlyOnceWith('regular')
                expect(response).toEqual(result)
            })
        })

        describe('deleteMessageToSign', () => {
            it('throws when there is no session', async () => {
                const store = await createStore(logger, auth, {
                    withSession: false,
                })
                const controller = createController(
                    store,
                    notificationService,
                    logger,
                    auth
                )

                await expect(
                    controller.deleteMessageToSign({ messageId: 'msg-1' })
                ).rejects.toThrow('No active session found')
                expect(
                    signMessageServiceMocks.deleteMessage
                ).not.toHaveBeenCalled()
            })

            it('delegates to SignMessageService.deleteMessage with the session notifier', async () => {
                const store = await storeWithMessage()
                const controller = createController(
                    store,
                    notificationService,
                    logger,
                    auth
                )

                const response = await controller.deleteMessageToSign({
                    messageId: 'msg-1',
                })

                expect(SignMessageService).toHaveBeenCalledExactlyOnceWith(
                    store,
                    {},
                    notificationService.getNotifier(session.id)
                )
                expect(
                    signMessageServiceMocks.deleteMessage
                ).toHaveBeenCalledExactlyOnceWith(auth, 'msg-1', 'regular')
                expect(response).toBeNull()
            })
        })

        describe('signMessage', () => {
            it('throws when there is no session', async () => {
                const store = await createStore(logger, auth, {
                    withSession: false,
                })
                const controller = createController(
                    store,
                    notificationService,
                    logger,
                    auth
                )

                await expect(
                    controller.signMessage({ messageId: 'msg-1' })
                ).rejects.toThrow('No active session found')
                expect(signMessageServiceMocks.sign).not.toHaveBeenCalled()
            })

            it('delegates to SignMessageService.sign with the session notifier', async () => {
                const store = await storeWithMessage()
                const drivers = {
                    [SigningProvider.WALLET_KERNEL]: { controller: vi.fn() },
                }
                const result = {
                    status: 'signed',
                    signature: 'signature',
                    publicKey: primaryWallet.publicKey,
                }
                signMessageServiceMocks.sign.mockResolvedValue(result)
                const controller = createController(
                    store,
                    notificationService,
                    logger,
                    auth,
                    drivers
                )

                const response = await controller.signMessage({
                    messageId: 'msg-1',
                })

                expect(SignMessageService).toHaveBeenCalledExactlyOnceWith(
                    store,
                    drivers,
                    notificationService.getNotifier(session.id)
                )
                expect(
                    signMessageServiceMocks.sign
                ).toHaveBeenCalledExactlyOnceWith(auth, 'msg-1', 'regular')
                expect(response).toEqual(result)
            })
        })

        describe('getSignMessageStatus', () => {
            it('throws when there is no session', async () => {
                const store = await createStore(logger, auth, {
                    withSession: false,
                })
                const controller = createController(
                    store,
                    notificationService,
                    logger,
                    auth
                )

                await expect(
                    controller.getSignMessageStatus({ messageId: 'msg-1' })
                ).rejects.toThrow('No active session found')
                expect(
                    signMessageServiceMocks.refreshMessage
                ).not.toHaveBeenCalled()
            })

            it('delegates to SignMessageService.refreshMessage with the session notifier', async () => {
                const store = await storeWithMessage()
                const drivers = {
                    [SigningProvider.WALLET_KERNEL]: { controller: vi.fn() },
                }
                const result = {
                    status: 'awaiting-signature',
                    externalTxId: 'provider-req-1',
                }
                signMessageServiceMocks.refreshMessage.mockResolvedValue(result)
                const controller = createController(
                    store,
                    notificationService,
                    logger,
                    auth,
                    drivers
                )

                const response = await controller.getSignMessageStatus({
                    messageId: 'msg-1',
                })

                expect(SignMessageService).toHaveBeenCalledExactlyOnceWith(
                    store,
                    drivers,
                    notificationService.getNotifier(session.id)
                )
                expect(
                    signMessageServiceMocks.refreshMessage
                ).toHaveBeenCalledExactlyOnceWith(auth, 'msg-1', 'regular')
                expect(response).toEqual(result)
            })
        })
    })

    describe('transactions', () => {
        const transaction = pendingTransaction

        it('returns transaction details via getTransaction', async () => {
            const store = await createStore(logger, auth)
            await store.setTransaction({
                ...transaction,
                failureReason: 'ledger timeout',
            })
            const controller = createController(
                store,
                notificationService,
                logger,
                auth
            )

            const result = await controller.getTransaction({
                transactionId: 'tx-1',
            })

            expect(result).toMatchObject({
                id: 'tx-1',
                commandId: 'cmd-1',
                status: 'pending',
                createdAt: transaction.createdAt!.toISOString(),
                failureReason: 'ledger timeout',
            })
        })

        it('lists transactions', async () => {
            const store = await createStore(logger, auth)
            await store.setTransaction({
                ...transaction,
                failureReason: 'ledger timeout',
            })
            const controller = createController(
                store,
                notificationService,
                logger,
                auth
            )

            const result = await controller.listTransactions({})
            expect(result.transactions).toHaveLength(1)
            expect(result.transactions[0]?.id).toBe('tx-1')
            expect(result.transactions[0]?.failureReason).toBe('ledger timeout')
        })

        it('deletes a pending transaction and emits a failed event', async () => {
            const store = await createStore(logger, auth)
            await store.setTransaction(transaction)
            const removeSpy = vi.spyOn(store, 'removeTransaction')
            const emitSpy = vi.spyOn(
                notificationService.getNotifier(session.id),
                'emit'
            )
            const controller = createController(
                store,
                notificationService,
                logger,
                auth
            )

            await controller.deleteTransaction({ transactionId: 'tx-1' })

            expect(removeSpy).toHaveBeenCalledWith('tx-1')
            expect(emitSpy).toHaveBeenCalledOnce()
            expect(emitSpy).toHaveBeenCalledWith('txChanged', {
                status: 'failed',
                commandId: transaction.commandId,
                error: {
                    code: errorCodes.provider.userRejectedRequest,
                    message: 'Rejected by the user',
                },
            })
            expect(removeSpy.mock.invocationCallOrder[0]).toBeLessThan(
                emitSpy.mock.invocationCallOrder[0]!
            )
        })

        it('rejects delete when the transaction is not pending', async () => {
            const store = await createStore(logger, auth)
            await store.setTransaction({ ...transaction, status: 'signed' })
            const controller = createController(
                store,
                notificationService,
                logger,
                auth
            )

            await expect(
                controller.deleteTransaction({ transactionId: 'tx-1' })
            ).rejects.toThrow("Cannot delete transaction with status 'signed'")
        })
    })

    describe('sign', () => {
        it('throws when there is no network session', async () => {
            const store = await createStore(logger, auth, {
                withSession: false,
            })
            const controller = createController(
                store,
                notificationService,
                logger,
                auth
            )

            await expect(
                controller.sign({
                    transactionId: 'tx-1',
                    partyId: primaryWallet.partyId,
                })
            ).rejects.toThrow('No session found')
        })

        it('delegates to TransactionService.sign', async () => {
            const store = await createStore(logger, auth)
            await store.removeWallet(primaryWallet.partyId)
            await store.addWallet(participantWallet)
            transactionServiceMocks.sign.mockReturnValue({
                status: 'signed',
                signature: 'none',
                signedBy: 'namespace',
                partyId: participantWallet.partyId,
            })
            const controller = createController(
                store,
                notificationService,
                logger,
                auth,
                {
                    [SigningProvider.PARTICIPANT]: {
                        controller: vi.fn(() => ({})),
                    },
                }
            )

            const signParams = {
                transactionId: 'tx-1',
                partyId: participantWallet.partyId,
            }
            const result = await controller.sign(signParams)

            expect(transactionServiceMocks.sign).toHaveBeenCalledWith(
                auth,
                participantWallet,
                signParams
            )
            expect(result).toMatchObject({ status: 'signed' })
        })
    })

    describe('execute', () => {
        const executeParams = {
            signature: 'sig',
            partyId: primaryWallet.partyId,
            transactionId: pendingTransaction.id,
            signedBy: primaryWallet.namespace,
        }

        it('delegates to TransactionService.execute', async () => {
            const store = await createStore(logger, auth)
            await store.removeWallet(primaryWallet.partyId)
            await store.addWallet(participantWallet)
            await store.setTransaction(pendingTransaction)
            transactionServiceMocks.execute.mockResolvedValue({
                commandId: pendingTransaction.commandId,
            })
            const controller = createController(
                store,
                notificationService,
                logger,
                auth,
                {
                    [SigningProvider.PARTICIPANT]: {
                        controller: vi.fn(() => ({})),
                    },
                }
            )

            const params = {
                ...executeParams,
                partyId: participantWallet.partyId,
            }
            const result = await controller.execute(params)

            expect(transactionServiceMocks.execute).toHaveBeenCalledWith(
                auth.userId,
                participantWallet,
                expect.objectContaining({ id: pendingTransaction.id }),
                params,
                expect.objectContaining({
                    getWithRetry: ledgerMocks.getWithRetry,
                }),
                auth,
                expect.objectContaining({ id: storeNetwork.id })
            )
            expect(result).toEqual({ commandId: pendingTransaction.commandId })
        })

        it('delegates execute for external signing providers', async () => {
            const store = await createStore(logger, auth)
            await store.setTransaction(pendingTransaction)
            transactionServiceMocks.execute.mockResolvedValue({
                commandId: pendingTransaction.commandId,
            })
            const controller = createController(
                store,
                notificationService,
                logger,
                auth,
                {
                    [SigningProvider.WALLET_KERNEL]: {
                        controller: vi.fn(() => ({})),
                    },
                }
            )

            const result = await controller.execute(executeParams)

            expect(transactionServiceMocks.execute).toHaveBeenCalledWith(
                auth.userId,
                primaryWallet,
                expect.objectContaining({ id: pendingTransaction.id }),
                executeParams,
                expect.objectContaining({
                    getWithRetry: ledgerMocks.getWithRetry,
                }),
                auth,
                expect.objectContaining({ id: storeNetwork.id })
            )
            expect(result).toEqual({ commandId: pendingTransaction.commandId })
        })
    })

    describe('sessions', () => {
        const validAddSessionClaims = {
            iss: idp.issuer,
            aud: storeNetwork.auth.audience,
            sub: 'sub',
            scope: 'scope1 scope2',
            scp: ['scope1', 'scope2'],
            exp: 1_900_000_000,
            iat: 1_800_000_000,
        }

        interface JwtClaims {
            iss: string
            aud: string
            sub: string
            scope?: string
            scp?: string[]
            exp: number
            iat: number
            azp?: string
            client_id?: string
        }

        const createAuthWithAddSessionClaims = (
            claimsOverride: Partial<JwtClaims> = {}
        ): AuthContext => ({
            ...auth,
            accessToken: createJwt({
                ...validAddSessionClaims,
                ...claimsOverride,
            }),
        })

        const createJwt = (payload: Record<string, unknown>): string => {
            const encode = (value: Record<string, unknown>): string =>
                Buffer.from(JSON.stringify(value)).toString('base64url')

            return `${encode({ alg: 'none', typ: 'JWT' })}.${encode(payload)}.signature`
        }

        it('returns an empty list when there is no session', async () => {
            const store = await createStore(logger, auth, {
                withSession: false,
            })
            const controller = createController(
                store,
                notificationService,
                logger,
                auth
            )

            await expect(controller.listSessions()).resolves.toEqual({
                sessions: [],
            })
        })

        it('lists the current session with network status', async () => {
            const store = await createStore(logger, auth)
            const controller = createController(
                store,
                notificationService,
                logger,
                auth,
                {},
                adminUserId
            )

            const result = await controller.listSessions()

            expect(result.sessions).toHaveLength(1)
            expect(result.sessions[0]).toMatchObject({
                id: 'session-1',
                status: 'connected',
                accessToken: 'access-token-1',
                network: expect.objectContaining({
                    id: 'network1',
                    ledgerApi: 'http://ledger.test',
                    auth: expect.objectContaining({
                        method: 'authorization_code',
                        clientId: 'cid',
                    }),
                }),
                idp,
            })
            expect(result.sessions[0].network).not.toHaveProperty('adminAuth')
            expect(result.sessions[0].network).not.toHaveProperty(
                'serviceAccountAuth'
            )
            expect(mockNetworkStatus).toHaveBeenCalled()
            expect(result.sessions[0]).not.toHaveProperty('scopes')
        })

        it('lists the scopes requested for the current session', async () => {
            const store = await createStore(logger, auth, {
                withSession: false,
            })
            await store.setSession({
                ...session,
                scopes: ['ledger:read', 'users:self'],
            })
            const controller = createController(
                store,
                notificationService,
                logger,
                auth
            )

            const result = await controller.listSessions()

            expect(result.sessions[0]?.scopes).toEqual([
                'ledger:read',
                'users:self',
            ])
        })

        it('includes adminAuth without secrets in listSessions for the admin user', async () => {
            const store = await createStore(logger, adminAuth, {
                withSession: false,
            })
            await store.setSession({
                ...session,
                accessToken: adminAuth.accessToken,
            })
            const controller = createController(
                store,
                notificationService,
                logger,
                adminAuth,
                {},
                adminUserId
            )

            const result = await controller.listSessions()

            expect(result.sessions).toHaveLength(1)
            expect(result.sessions[0].network).toMatchObject({
                id: 'network1',
                adminAuth: expect.objectContaining({
                    method: 'client_credentials',
                    clientId: 'admin-cid',
                    clientSecret: '',
                }),
            })
        })

        it('does not return the client secret of the session network', async () => {
            const selfSigned = {
                method: 'self_signed',
                issuer: 'issuer',
                audience: 'aud',
                scope: 'scope',
                clientId: 'cid',
                clientSecret: 'signing-key',
            } as const
            const store = await createStore(logger, auth)
            await store.updateNetwork({ ...storeNetwork, auth: selfSigned })
            const controller = createController(
                store,
                notificationService,
                logger,
                auth,
                {},
                adminUserId
            )

            const result = await controller.listSessions()

            expect(result.sessions[0].network.auth).toEqual({
                ...selfSigned,
                clientSecret: '',
            })
        })

        it('removeSession clears the session and emits statusChanged', async () => {
            const store = await createStore(logger, auth)
            const notifier = notificationService.getNotifier('session-1')
            const emitSpy = vi.spyOn(notifier, 'emit')
            const controller = createController(
                store,
                notificationService,
                logger,
                auth
            )

            await controller.removeSession()

            await expect(store.listSessions()).resolves.toHaveLength(0)
            expect(emitSpy).toHaveBeenCalledWith(
                'statusChanged',
                expect.objectContaining({
                    connection: expect.objectContaining({
                        isConnected: false,
                        reason: 'disconnect',
                    }),
                    userUrl: `${userUrl}/login/`,
                })
            )
        })

        it('addSession creates a session and emits connected', async () => {
            const newSessionId = '00000000-0000-0000-0000-000000000001'
            vi.spyOn(crypto, 'randomUUID').mockReturnValueOnce(newSessionId)

            const authWithValidClaims = createAuthWithAddSessionClaims()
            const store = await createStore(logger, authWithValidClaims, {
                withWallet: false,
            })
            const controller = createController(
                store,
                notificationService,
                logger,
                authWithValidClaims
            )

            const notifier = notificationService.getNotifier(newSessionId)
            const emitSpy = vi.spyOn(notifier, 'emit')

            const result = await controller.addSession({
                origin: 'dapp-1',
                networkId: 'network1',
            })

            expect(result.network.id).toBe('network1')
            expect(result.status).toBe('connected')
            expect(emitSpy).toHaveBeenCalledWith(
                'connected',
                expect.objectContaining({
                    session: {
                        accessToken: authWithValidClaims.accessToken,
                        userId: authWithValidClaims.userId,
                    },
                })
            )
            await expect(
                store.getSession(authWithValidClaims.accessToken)
            ).resolves.toMatchObject({
                network: 'network1',
            })
        })

        it('addSession records the requested scopes with the session', async () => {
            const authWithValidClaims = createAuthWithAddSessionClaims()
            const store = await createStore(logger, authWithValidClaims, {
                withWallet: false,
            })
            const controller = createController(
                store,
                notificationService,
                logger,
                authWithValidClaims
            )

            const result = await controller.addSession({
                origin: 'dapp-1',
                networkId: 'network1',
                scopes: ['ledger:read', 'users:self'],
            })

            expect(result.scopes).toEqual(['ledger:read', 'users:self'])
            await expect(
                store.getSession(authWithValidClaims.accessToken)
            ).resolves.toMatchObject({
                scopes: ['ledger:read', 'users:self'],
            })
        })

        it('addSession returns no scopes when none were requested', async () => {
            const authWithValidClaims = createAuthWithAddSessionClaims()
            const store = await createStore(logger, authWithValidClaims, {
                withWallet: false,
            })
            const controller = createController(
                store,
                notificationService,
                logger,
                authWithValidClaims
            )

            const result = await controller.addSession({
                origin: 'dapp-1',
                networkId: 'network1',
                scopes: [],
            })

            expect(result).not.toHaveProperty('scopes')
        })

        it('addSession keeps the session when the ledger is disconnected', async () => {
            mockNetworkStatus.mockResolvedValueOnce({
                isConnected: false,
                reason: 'Ledger status check failed: fetch failed',
            })
            const authWithValidClaims = createAuthWithAddSessionClaims()
            const store = await createStore(logger, authWithValidClaims, {
                withWallet: false,
            })
            const controller = createController(
                store,
                notificationService,
                logger,
                authWithValidClaims
            )

            const result = await controller.addSession({
                networkId: 'network1',
                origin: 'dapp-1',
            })

            expect(result.status).toBe('disconnected')
            expect(result.reason).toBe(
                'Ledger status check failed: fetch failed'
            )
            expect(walletSyncMocks.syncWallets).not.toHaveBeenCalled()
            await expect(
                store.getSession(authWithValidClaims.accessToken)
            ).resolves.toMatchObject({
                network: 'network1',
            })
        })

        it('addSession keeps the session when initial wallet sync fails', async () => {
            walletSyncMocks.syncWallets.mockRejectedValueOnce(
                new Error('Wallet sync failed')
            )
            const authWithValidClaims = createAuthWithAddSessionClaims()
            const store = await createStore(logger, authWithValidClaims, {
                withWallet: false,
            })
            const controller = createController(
                store,
                notificationService,
                logger,
                authWithValidClaims
            )

            const result = await controller.addSession({
                networkId: 'network1',
                origin: 'dapp-1',
            })

            expect(result.status).toBe('connected')
            expect(walletSyncMocks.syncWallets).toHaveBeenCalledOnce()
            await expect(
                store.getSession(authWithValidClaims.accessToken)
            ).resolves.toMatchObject({
                network: 'network1',
            })
        })

        it('addSession does not validate scope or scp against network.auth.scope', async () => {
            const authWithUnrelatedScopes = createAuthWithAddSessionClaims({
                scope: 'openid email',
                scp: ['profile'],
            })
            const store = await createStore(logger, authWithUnrelatedScopes, {
                withWallet: false,
            })
            const controller = createController(
                store,
                notificationService,
                logger,
                authWithUnrelatedScopes
            )

            const result = await controller.addSession({
                origin: 'dapp-1',
                networkId: 'network1',
            })

            expect(result.status).toBe('connected')
        })

        it('addSession rejects token with issuer mismatch', async () => {
            const authWithInvalidIssuer = createAuthWithAddSessionClaims({
                iss: 'http://wrong-issuer',
            })
            const store = await createStore(logger, authWithInvalidIssuer, {
                withWallet: false,
            })
            const controller = createController(
                store,
                notificationService,
                logger,
                authWithInvalidIssuer
            )

            await expect(
                controller.addSession({
                    origin: 'dapp-1',
                    networkId: 'network1',
                })
            ).rejects.toThrow('Failed to add session')
        })

        it("getLedgerScopesSupport reports the network ledger's scopes support", async () => {
            ledgerMocks.get.mockResolvedValueOnce({ version: '3.8.0' })
            const authWithValidClaims = createAuthWithAddSessionClaims()
            const store = await createStore(logger, authWithValidClaims, {
                withWallet: false,
            })
            const controller = createController(
                store,
                notificationService,
                logger,
                authWithValidClaims
            )

            await expect(
                controller.getLedgerScopesSupport({ networkId: 'network1' })
            ).resolves.toEqual({
                scopesSupport: 'supported',
                ledgerApiVersion: '3.8.0',
            })
            expect(ledgerMocks.get).toHaveBeenCalledWith('/v2/version')
        })

        it("getLedgerScopesSupport doesn't send a token of another network to the ledger", async () => {
            const authWithInvalidIssuer = createAuthWithAddSessionClaims({
                iss: 'http://wrong-issuer',
            })
            const store = await createStore(logger, authWithInvalidIssuer, {
                withWallet: false,
            })
            const controller = createController(
                store,
                notificationService,
                logger,
                authWithInvalidIssuer
            )
            ledgerMocks.get.mockClear()

            await expect(
                controller.getLedgerScopesSupport({ networkId: 'network1' })
            ).rejects.toThrow()
            expect(ledgerMocks.get).not.toHaveBeenCalled()
        })

        it('addSession rejects token with audience mismatch', async () => {
            const authWithInvalidAudience = createAuthWithAddSessionClaims({
                aud: 'wrong-audience',
            })
            const store = await createStore(logger, authWithInvalidAudience, {
                withWallet: false,
            })
            const controller = createController(
                store,
                notificationService,
                logger,
                authWithInvalidAudience
            )

            await expect(
                controller.addSession({
                    origin: 'dapp-1',
                    networkId: 'network1',
                })
            ).rejects.toThrow('Failed to add session')
        })

        it('addSession rejects token with client_id claim and auth.clientId mismatch', async () => {
            const authWithInvalidSubject = createAuthWithAddSessionClaims({
                client_id: 'wrong-client-id',
            })
            const store = await createStore(logger, authWithInvalidSubject, {
                withWallet: false,
            })
            const controller = createController(
                store,
                notificationService,
                logger,
                authWithInvalidSubject
            )

            await expect(
                controller.addSession({
                    origin: 'dapp-1',
                    networkId: 'network1',
                })
            ).rejects.toThrow('Failed to add session')
        })

        it('addSession rejects token with azp claim and auth.clientId mismatch', async () => {
            const authWithInvalidSubject = createAuthWithAddSessionClaims({
                azp: 'wrong-client-id',
            })
            const store = await createStore(logger, authWithInvalidSubject, {
                withWallet: false,
            })
            const controller = createController(
                store,
                notificationService,
                logger,
                authWithInvalidSubject
            )

            await expect(
                controller.addSession({
                    origin: 'dapp-1',
                    networkId: 'network1',
                })
            ).rejects.toThrow('Failed to add session')
        })

        it("addSession passes when token doesn't token have azp and client-id claims", async () => {
            const authWithInvalidSubject = createAuthWithAddSessionClaims()
            const store = await createStore(logger, authWithInvalidSubject, {
                withWallet: false,
            })
            const controller = createController(
                store,
                notificationService,
                logger,
                authWithInvalidSubject
            )

            const result = await controller.addSession({
                origin: 'dapp-1',
                networkId: 'network1',
            })
            expect(result).toMatchObject({
                network: expect.objectContaining({
                    id: 'network1',
                    auth: expect.objectContaining({
                        method: 'authorization_code',
                    }),
                }),
                status: 'connected',
            })
        })
    })

    describe('createWallet', () => {
        const walletKernelDriver = {
            [SigningProvider.WALLET_KERNEL]: { controller: vi.fn() },
        }

        it('throws when no network session exists', async () => {
            const store = await createStore(logger, auth, {
                withSession: false,
            })
            const controller = createController(
                store,
                notificationService,
                logger,
                auth,
                { [SigningProvider.WALLET_KERNEL]: { controller: vi.fn() } }
            )

            await expect(
                controller.createWallet({
                    partyHint: 'alice',
                    signingProviderId: SigningProvider.WALLET_KERNEL,
                })
            ).rejects.toThrow('No session found')
        })

        it('throws when the signing provider is not configured', async () => {
            const store = await createStore(logger, auth)
            const controller = createController(
                store,
                notificationService,
                logger,
                auth
            )

            await expect(
                controller.createWallet({
                    partyHint: 'alice',
                    signingProviderId: SigningProvider.WALLET_KERNEL,
                })
            ).rejects.toThrow('Signing provider wallet-kernel not supported')
        })

        it('creates a wallet when the signing provider is configured', async () => {
            const authWithEmail = { ...auth, email: 'user@example.com' }
            const store = await createStore(logger, authWithEmail)
            const newWallet: Wallet = {
                ...primaryWallet,
                partyId: 'party::new',
                primary: false,
                rights: [],
            }
            walletAllocationMocks.createWallet.mockImplementation(async () => {
                await store.addWallet(newWallet)
                return newWallet
            })
            walletSyncMocks.syncRights.mockImplementation(async () => {
                await store.updateWallet({
                    partyId: newWallet.partyId,
                    rights: [PartyLevelRight.CanActAs],
                })
                return []
            })
            const notifier = notificationService.getNotifier('user-1')
            const emitSpy = vi.spyOn(notifier, 'emit')
            const controller = createController(
                store,
                notificationService,
                logger,
                authWithEmail,
                walletKernelDriver
            )

            const result = await controller.createWallet({
                partyHint: 'alice',
                signingProviderId: SigningProvider.WALLET_KERNEL,
                primary: false,
            })

            expect(walletAllocationMocks.createWallet).toHaveBeenCalledWith(
                authWithEmail,
                'alice',
                false,
                SigningProvider.WALLET_KERNEL,
                {}
            )
            expect(walletSyncMocks.syncRights).toHaveBeenCalledOnce()
            expect(walletSyncMocks.syncWallets).not.toHaveBeenCalled()
            expect(emitSpy).toHaveBeenCalledWith(
                'accountsChanged',
                expect.any(Array)
            )
            expect(result.wallet).toMatchObject({
                partyId: 'party::new',
                rights: [PartyLevelRight.CanActAs],
            })
        })

        it('passes auth context and selected key to the wallet allocation service', async () => {
            const authWithEmail = { ...auth, email: 'direct@example.com' }
            const store = await createStore(logger, authWithEmail)
            walletAllocationMocks.createWallet.mockResolvedValue(primaryWallet)
            const controller = createController(
                store,
                notificationService,
                logger,
                authWithEmail,
                walletKernelDriver
            )

            await controller.createWallet({
                partyHint: 'bob',
                signingProviderId: SigningProvider.WALLET_KERNEL,
                keyName: 'key-1',
            })

            expect(walletAllocationMocks.createWallet).toHaveBeenCalledWith(
                authWithEmail,
                'bob',
                false,
                SigningProvider.WALLET_KERNEL,
                { keyName: 'key-1' }
            )
        })

        it('throws when no current network is configured', async () => {
            const store = await createStore(logger, auth)
            // @ts-expect-error type doesn't allow empty return. override to validate guard clause
            vi.spyOn(store, 'getCurrentNetwork').mockResolvedValue(undefined)
            const controller = createController(
                store,
                notificationService,
                logger,
                auth,
                walletKernelDriver
            )

            await expect(
                controller.createWallet({
                    partyHint: 'alice',
                    signingProviderId: SigningProvider.WALLET_KERNEL,
                })
            ).rejects.toThrow('No network session found')
            expect(walletAllocationMocks.createWallet).not.toHaveBeenCalled()
        })
    })

    describe('allocatePartyForWallet', () => {
        const walletKernelDriver = {
            [SigningProvider.WALLET_KERNEL]: { controller: vi.fn() },
        }

        it('allocates a party for an existing wallet', async () => {
            const authWithEmail = { ...auth, email: 'user@example.com' }
            const store = await createStore(logger, authWithEmail)
            const notifier = notificationService.getNotifier('user-1')
            const emitSpy = vi.spyOn(notifier, 'emit')
            const controller = createController(
                store,
                notificationService,
                logger,
                authWithEmail,
                walletKernelDriver
            )

            walletSyncMocks.syncRights.mockImplementation(async () => {
                await store.updateWallet({
                    partyId: primaryWallet.partyId,
                    rights: [
                        PartyLevelRight.CanActAs,
                        PartyLevelRight.CanReadAs,
                    ],
                })
                return []
            })

            const result = await controller.allocatePartyForWallet({
                partyId: primaryWallet.partyId,
            })

            expect(walletAllocationMocks.allocateParty).toHaveBeenCalledWith(
                authWithEmail,
                primaryWallet,
                SigningProvider.WALLET_KERNEL
            )
            expect(walletSyncMocks.syncRights).toHaveBeenCalledOnce()
            expect(walletSyncMocks.syncWallets).not.toHaveBeenCalled()
            expect(emitSpy).toHaveBeenCalledWith(
                'accountsChanged',
                expect.any(Array)
            )
            expect(result.wallet).toMatchObject({
                partyId: primaryWallet.partyId,
                networkId: storeNetwork.id,
                rights: [PartyLevelRight.CanActAs, PartyLevelRight.CanReadAs],
            })
        })

        it('throws when the wallet is not found', async () => {
            const store = await createStore(logger, auth)
            const controller = createController(
                store,
                notificationService,
                logger,
                auth,
                walletKernelDriver
            )

            await expect(
                controller.allocatePartyForWallet({
                    partyId: 'party::missing',
                })
            ).rejects.toThrow('Wallet not found for party party::missing')
        })

        it('throws when the signing provider is not configured', async () => {
            const store = await createStore(logger, auth)
            const controller = createController(
                store,
                notificationService,
                logger,
                auth
            )

            await expect(
                controller.allocatePartyForWallet({
                    partyId: primaryWallet.partyId,
                })
            ).rejects.toThrow('Signing provider wallet-kernel not supported')
        })
    })

    describe('syncWallets', () => {
        it('syncs wallets and returns the result without emitting when nothing changed', async () => {
            const store = await createStore(logger, auth)
            const notifier = notificationService.getNotifier('user-1')
            const emitSpy = vi.spyOn(notifier, 'emit')
            const emptyResult = { added: [], updated: [], disabled: [] }
            walletSyncMocks.syncWallets.mockResolvedValue(emptyResult)
            const controller = createController(
                store,
                notificationService,
                logger,
                auth
            )

            const result = await controller.syncWallets()

            expect(walletSyncMocks.syncWallets).toHaveBeenCalledOnce()
            expect(result).toEqual(emptyResult)
            expect(emitSpy).not.toHaveBeenCalledWith(
                'accountsChanged',
                expect.anything()
            )
        })

        it('throws when admin auth is not configured', async () => {
            const networkWithoutAdmin: StoreNetwork = {
                ...storeNetwork,
                adminAuth: undefined,
            }
            const store = new StoreInternal(
                { idps: [idp], networks: [networkWithoutAdmin] },
                getLogger('mock'),
                auth
            )
            await store.setSession(session)
            const controller = createController(
                store,
                notificationService,
                logger,
                auth
            )

            await expect(controller.syncWallets()).rejects.toThrow(
                'No admin auth configured'
            )
            expect(walletSyncMocks.syncWallets).not.toHaveBeenCalled()
        })

        it('throws when auth context is missing', async () => {
            const store = await createStore(logger, auth, {
                withSession: false,
            })
            const controller = createController(
                store,
                notificationService,
                logger,
                undefined
            )

            await expect(controller.syncWallets()).rejects.toThrow()
            expect(walletSyncMocks.syncWallets).not.toHaveBeenCalled()
        })

        it('emits accountsChanged when wallets are added and disabled during sync', async () => {
            const store = await createStore(logger, auth)
            const notifier = notificationService.getNotifier('user-1')
            const emitSpy = vi.spyOn(notifier, 'emit')
            const syncResult = {
                added: ['party::added'],
                updated: [],
                disabled: ['party::disabled'],
            }
            walletSyncMocks.syncWallets.mockResolvedValue(syncResult)
            const controller = createController(
                store,
                notificationService,
                logger,
                auth
            )

            const result = await controller.syncWallets()

            expect(result).toEqual(syncResult)
            expect(emitSpy).toHaveBeenCalledWith(
                'accountsChanged',
                expect.arrayContaining([
                    expect.objectContaining({ partyId: primaryWallet.partyId }),
                ])
            )
        })

        it.each([
            ['added', { added: ['party::added'], updated: [], disabled: [] }],
            [
                'updated',
                { added: [], updated: ['party::updated'], disabled: [] },
            ],
            [
                'disabled',
                { added: [], updated: [], disabled: ['party::disabled'] },
            ],
        ])(
            'emits accountsChanged when wallets are only %s',
            async (_, syncResult) => {
                const store = await createStore(logger, auth)
                const notifier = notificationService.getNotifier('user-1')
                const emitSpy = vi.spyOn(notifier, 'emit')
                walletSyncMocks.syncWallets.mockResolvedValue(syncResult)
                const controller = createController(
                    store,
                    notificationService,
                    logger,
                    auth
                )

                await controller.syncWallets()

                expect(emitSpy).toHaveBeenCalledWith(
                    'accountsChanged',
                    expect.arrayContaining([
                        expect.objectContaining({
                            partyId: primaryWallet.partyId,
                        }),
                    ])
                )
            }
        )
    })

    describe('isWalletSyncNeeded', () => {
        it('returns false when wallet sync is not needed', async () => {
            const store = await createStore(logger, auth)
            walletSyncMocks.isWalletSyncNeeded.mockResolvedValue(false)
            const controller = createController(
                store,
                notificationService,
                logger,
                auth
            )

            const result = await controller.isWalletSyncNeeded()

            expect(walletSyncMocks.isWalletSyncNeeded).toHaveBeenCalledOnce()
            expect(result).toEqual({ walletSyncNeeded: false })
        })

        it('returns true when wallet sync is needed', async () => {
            const store = await createStore(logger, auth)
            walletSyncMocks.isWalletSyncNeeded.mockResolvedValue(true)
            const controller = createController(
                store,
                notificationService,
                logger,
                auth
            )

            const result = await controller.isWalletSyncNeeded()

            expect(walletSyncMocks.isWalletSyncNeeded).toHaveBeenCalledOnce()
            expect(result).toEqual({ walletSyncNeeded: true })
        })

        it('throws when admin auth is not configured', async () => {
            const networkWithoutAdmin: StoreNetwork = {
                ...storeNetwork,
                adminAuth: undefined,
            }
            const store = new StoreInternal(
                { idps: [idp], networks: [networkWithoutAdmin] },
                getLogger('mock'),
                auth
            )
            await store.setSession(session)
            const controller = createController(
                store,
                notificationService,
                logger,
                auth
            )

            await expect(controller.isWalletSyncNeeded()).rejects.toThrow(
                'No admin auth configured'
            )
            expect(walletSyncMocks.isWalletSyncNeeded).not.toHaveBeenCalled()
        })

        it('throws when auth context is missing', async () => {
            const store = await createStore(logger, auth, {
                withSession: false,
            })
            const controller = createController(
                store,
                notificationService,
                logger,
                undefined
            )

            await expect(controller.isWalletSyncNeeded()).rejects.toThrow()
            expect(walletSyncMocks.isWalletSyncNeeded).not.toHaveBeenCalled()
        })
    })

    describe('API keys', () => {
        const serviceAccountAuth = {
            method: 'client_credentials',
            identityProviderId: idp.id,
            clientId: 'sa-cid',
            clientSecret: 'sa-secret',
            audience: 'sa-aud',
            scope: 'sa-scope',
        } as const

        it('reports that a network without service account auth does not support API keys', async () => {
            const store = await createStore(logger, auth)
            const controller = createController(
                store,
                notificationService,
                logger,
                auth
            )

            await expect(controller.listApiKeys()).resolves.toEqual({
                apiKeys: [],
                apiKeysSupported: false,
            })
            await expect(
                controller.generateApiKey({ name: 'ci' })
            ).rejects.toThrow(/no service account auth configured/)
        })

        it('generates API keys on a network with service account auth', async () => {
            const store = await createStore(logger, auth)
            vi.spyOn(store, 'getCurrentNetwork').mockResolvedValue({
                ...storeNetwork,
                serviceAccountAuth,
            })
            const controller = createController(
                store,
                notificationService,
                logger,
                auth
            )

            const generated = await controller.generateApiKey({ name: 'ci' })

            await expect(controller.listApiKeys()).resolves.toMatchObject({
                apiKeys: [{ id: generated.id, name: 'ci' }],
                apiKeysSupported: true,
            })
        })
    })
})
