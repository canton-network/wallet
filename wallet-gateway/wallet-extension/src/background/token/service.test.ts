// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { LedgerClient } from '@canton-network/core-ledger-client'
import { errorCodes } from '@canton-network/core-rpc-errors'
import type { TransactionHistoryPage } from '@canton-network/core-token-standard-service'
import type { AuthContext } from '@canton-network/core-wallet-auth'
import type { Wallet } from '@canton-network/core-wallet-store'
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest'

import createPlain from '@/__tests__/fixtures/v3-create-plain.json'
import { EXTENSION_ORIGIN } from '@/shared/auth-protocol.ts'
import { isRegistryUnreachable } from '@/shared/registry-errors.ts'
import { isNotSubmitted, NOT_SUBMITTED } from '@/shared/transfer-errors.ts'

import type { AuthContextStore, SignedInContext } from '../auth-context.ts'
import type { TransactionSubmitter } from '../controllers/user/transactions.ts'
import type { AmuletStore } from '../store/amulet.ts'
import type { RegistryStore } from '../store/registries.ts'
import { createTestWalletStore } from '../store/test-store.ts'
import type { HistoryPageRequest } from './history.ts'
import type { AmuletSdk, TokenSdk, TokenSdkConfig } from './sdk.ts'
import { createTokenService, type TokenService } from './service.ts'
import type { UtilityPreapprovals } from './utility-preapprovals.ts'

const networkId = 'canton:localnet'
const context: SignedInContext = {
    userId: 'alice',
    accessToken: 'alice-token',
    identityProviderId: 'idp-mock-oauth',
}
const registryUrls = ['http://scan.localhost:4000']

const wallet: Wallet = {
    primary: true,
    status: 'allocated',
    partyId: 'alice::1220',
    hint: 'alice',
    publicKey: 'public-key',
    namespace: '1220',
    networkId,
    signingProviderId: 'wallet-kernel',
    rights: [],
    userId: context.userId,
}

const registryUrl = new URL('http://scan.localhost:4000')
const amulet = { admin: 'dso::1220', id: 'Amulet' }
const command = () => [{ ExerciseCommand: {} }, []]

function fakeSdk(transferVersions = ['v1', 'v2']) {
    const transfer = () => ({
        create: vi.fn(async () => command()),
        withdraw: vi.fn(async () => command()),
        accept: vi.fn(async () => command()),
        reject: vi.fn(async () => command()),
    })
    return {
        token: {
            assets: vi.fn(async () => [
                {
                    ...amulet,
                    displayName: 'Amulet',
                    symbol: 'CC',
                    registryUrl,
                    capabilities: { transferInstruction: transferVersions },
                },
            ]),
            v1: {
                utxos: { list: vi.fn(async () => [{ contractId: 'v1' }]) },
                transfer: transfer(),
                allocation: {
                    pending: vi.fn(async () => []),
                    request: { pending: vi.fn(async () => []) },
                    instruction: { create: vi.fn(async () => command()) },
                    withdraw: vi.fn(async () => command()),
                },
            },
            v2: {
                utxos: { list: vi.fn(async () => [{ contractId: 'v2' }]) },
                transfer: transfer(),
            },
        },
    }
}

function fakeAmuletSdk({ isDevNet = true } = {}) {
    return {
        amulet: {
            isDevNet: vi.fn(async () => isDevNet),
            tap: vi.fn(async () => command()),
            preapproval: {
                fetchQuick: vi.fn(async (): Promise<unknown> => null),
                command: {
                    create: vi.fn(async () => ({ CreateCommand: {} })),
                    cancel: vi.fn(async () => command()),
                },
            },
        },
    }
}

const amuletSettingsStore: AmuletStore = {
    forNetwork: async (id) =>
        id === networkId
            ? {
                  validatorUrl: 'http://localhost:2000/api/validator',
                  scanUrl: 'http://scan.localhost:4000/api/scan',
                  registryUrl: 'http://scan.localhost:4000',
              }
            : undefined,
    forget: async () => {},
}

const allocationSpecification = (sender: string) => ({
    settlement: {
        executor: 'venue::1220',
        settlementRef: { id: 'trade-1', cid: null },
        requestedAt: '2026-01-01T00:00:00.000Z',
        allocateBefore: '2026-01-02T00:00:00.000Z',
        settleBefore: '2026-01-03T00:00:00.000Z',
        meta: { values: {} },
    },
    transferLegId: 'leg-1',
    transferLeg: {
        sender,
        receiver: 'bob::1220',
        amount: '5',
        instrumentId: amulet,
        meta: { values: {} },
    },
})

const transferParams = {
    sender: wallet.partyId,
    receiver: 'bob::1220',
    instrumentId: amulet,
    amount: '5',
    expiry: '2026-12-01T00:00:00.000Z',
    tokenStandardVersion: 'v2' as const,
}

const historyPage: TransactionHistoryPage = {
    transactions: [],
    beginExclusive: 44,
    endInclusive: 300,
    beginIsLedgerStart: false,
}

describe('createTokenService', () => {
    let sdk: ReturnType<typeof fakeSdk>
    let createSdk: ReturnType<
        typeof vi.fn<(config: TokenSdkConfig) => Promise<TokenSdk>>
    >
    let registries: RegistryStore
    let registryInfo: Record<string, unknown>
    let authContext: Pick<AuthContextStore, 'load'>
    let sign: Mock<TransactionSubmitter['sign']>
    let execute: Mock<TransactionSubmitter['execute']>
    let prepare: Mock<LedgerClient['postWithRetry']>
    let store: ReturnType<typeof createTestWalletStore>
    let fetchHistoryPage: Mock<
        (request: HistoryPageRequest) => Promise<TransactionHistoryPage>
    >
    let amuletSdk: ReturnType<typeof fakeAmuletSdk>
    let createAmuletSdk: Mock<() => Promise<AmuletSdk>>
    let utility: {
        operator: Mock<UtilityPreapprovals['operator']>
        list: Mock<UtilityPreapprovals['list']>
    }

    function service() {
        store = createTestWalletStore(context)
        return createTokenService({
            authContext,
            getStore: async () => store,
            registries,
            createSdk,
            submitter: { sign, execute },
            fetchHistoryPage,
            amuletSettings: amuletSettingsStore,
            createAmuletSdk,
            utilityPreapprovals: utility,
        })
    }

    async function signedIn() {
        const tokenService = service()
        await store.setSession({
            id: 'dapp-session',
            origin: 'https://dapp.example',
            network: networkId,
            accessToken: context.accessToken,
        })
        await store.setSession({
            id: 'session-1',
            origin: EXTENSION_ORIGIN,
            network: networkId,
            accessToken: context.accessToken,
        })
        await store.addWallet({ ...wallet })
        return tokenService
    }

    beforeEach(() => {
        sdk = fakeSdk()
        createSdk = vi.fn(async () => sdk as unknown as TokenSdk)
        registries = {
            forNetwork: async (id) => (id === networkId ? registryUrls : []),
            add: vi.fn(async () => {}),
            remove: vi.fn(async () => {}),
            restoreDefaults: vi.fn(async () => {}),
            forget: vi.fn(async () => {}),
        }
        // The registries' metadata, by base URL.
        registryInfo = {
            'http://scan.localhost:4000': { adminId: 'dso::1220' },
            'https://other.example': { adminId: 'dso::1220' },
            'https://bad.example': { adminId: { party: 'dso::1220' } },
        }
        vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
            const url = input instanceof Request ? input.url : input.toString()
            const base = url.replace('/registry/metadata/v1/info', '')
            if (base === url || !Object.hasOwn(registryInfo, base)) {
                throw new TypeError('Failed to fetch')
            }
            // Later than the store's reads, as over a network.
            await new Promise((resolve) => setTimeout(resolve, 5))
            return Response.json(registryInfo[base])
        })
        authContext = { load: async () => context }
        fetchHistoryPage = vi.fn(async () => historyPage)
        amuletSdk = fakeAmuletSdk()
        createAmuletSdk = vi.fn(async () => amuletSdk as unknown as AmuletSdk)
        utility = {
            operator: vi.fn(async () => 'operator::1220'),
            list: vi.fn(async () => []),
        }
        vi.spyOn(LedgerClient.prototype, 'getSynchronizerId').mockResolvedValue(
            'global::1220'
        )
        // A prepared transaction whose hash matches, as the ledger sends it.
        prepare = vi
            .spyOn(LedgerClient.prototype, 'postWithRetry')
            .mockResolvedValue({
                preparedTransaction: createPlain.preparedTransaction,
                preparedTransactionHash: Buffer.from(
                    createPlain.expected.hash,
                    'hex'
                ).toString('base64'),
            })
        sign = vi.fn(
            async (signStore, _context, _session, { transactionId }) => {
                await signStore.setTransactionSigned(transactionId, new Date())
                return {
                    status: 'signed' as const,
                    partyId: wallet.partyId,
                    signature: 'signature',
                    signedBy: 'namespace',
                }
            }
        )
        // As the transaction service does, the completion replaces the
        // payload, and with it `actAs`.
        execute = vi.fn(
            async (executeStore, _context, _session, { transactionId }) => {
                const completion = {
                    updateId: 'update-1',
                    completionOffset: 42,
                }
                await executeStore.setTransactionStatus(
                    transactionId,
                    'executed',
                    { payload: completion, failureReason: '' }
                )
                return completion
            }
        )
    })

    it('rejects a party that is not one of the user’s wallets', async () => {
        const tokenService = await signedIn()

        await expect(
            tokenService.token.v1.utxos.list({ partyId: 'mallory::1220' })
        ).rejects.toThrow('Party mallory::1220 does not belong to user')
        await expect(
            tokenService.token.v2.utxos.list({ partyId: 'mallory::1220' })
        ).rejects.toThrow('does not belong to user')
        await expect(
            tokenService.token.v1.allocation.pending('mallory::1220')
        ).rejects.toThrow('does not belong to user')
        await expect(
            tokenService.token.v1.allocation.request.pending('mallory::1220')
        ).rejects.toThrow('does not belong to user')
        expect(createSdk).not.toHaveBeenCalled()
    })

    it.each([
        ['missing', {}],
        ['null', { partyId: null }],
        ['not a string', { partyId: 42 }],
        ['empty', { partyId: '' }],
        ['no params', undefined],
    ])('rejects a %s partyId', async (_, params) => {
        const tokenService = await signedIn()

        await expect(
            tokenService.token.v1.utxos.list(params as never)
        ).rejects.toThrow('A partyId is required')
        await expect(
            tokenService.token.v2.utxos.list(params as never)
        ).rejects.toThrow('A partyId is required')
        expect(createSdk).not.toHaveBeenCalled()
    })

    it('lists the holdings of one of the user’s wallets', async () => {
        const tokenService = await signedIn()
        const params = { partyId: wallet.partyId, limit: 10 }

        await expect(tokenService.token.v1.utxos.list(params)).resolves.toEqual(
            [{ contractId: 'v1' }]
        )
        await expect(tokenService.token.v2.utxos.list(params)).resolves.toEqual(
            [{ contractId: 'v2' }]
        )
        expect(sdk.token.v1.utxos.list).toHaveBeenCalledWith(
            expect.objectContaining(params)
        )
        expect(sdk.token.v2.utxos.list).toHaveBeenCalledWith(
            expect.objectContaining(params)
        )
    })

    it('builds the SDK with the user whose wallets it checked', async () => {
        const tokenService = await signedIn()
        // Another user signs in after the first load, while the call runs.
        let loads = 0
        authContext.load = async () =>
            loads++ === 0
                ? context
                : {
                      userId: 'bob',
                      accessToken: 'bob-token',
                      identityProviderId: 'idp-mock-oauth',
                  }

        await tokenService.token.v1.utxos.list({ partyId: wallet.partyId })

        expect(loads).toBe(1)
        expect(createSdk).toHaveBeenCalledWith(
            expect.objectContaining({ accessToken: context.accessToken })
        )
    })

    it('doesn’t pass options it doesn’t expose', async () => {
        const tokenService = await signedIn()

        await tokenService.token.v1.utxos.list({
            partyId: wallet.partyId,
            continueUntilCompletion: true,
        } as never)

        expect(sdk.token.v1.utxos.list).toHaveBeenCalledWith(
            expect.not.objectContaining({ continueUntilCompletion: true })
        )
    })

    it('rejects when nobody is signed in', async () => {
        authContext = { load: async () => undefined }
        const tokenService = service()

        await expect(tokenService.token.instruments()).rejects.toThrow(
            'Not signed in'
        )
        await expect(
            tokenService.token.v1.utxos.list({ partyId: wallet.partyId })
        ).rejects.toThrow('Not signed in')
        expect(createSdk).not.toHaveBeenCalled()
    })

    it.each([
        [
            'a URL already listed',
            'http://scan.localhost:4000/registry/',
            (error: unknown) =>
                expect(error).toMatchObject({
                    message:
                        'http://scan.localhost:4000 is already in the list',
                }),
        ],
        [
            'a registry with a listed admin party',
            'https://other.example',
            (error: unknown) =>
                expect(error).toMatchObject({
                    message:
                        'http://scan.localhost:4000 already lists the instruments of dso::1220',
                }),
        ],
        [
            'a URL with a user name or password, without echoing it',
            'https://alice:s3cret@other.example',
            (error: unknown) => {
                expect(isRegistryUnreachable(error)).toBe(false)
                expect(error).toMatchObject({
                    message:
                        "A registry URL can't contain a user name or password",
                })
            },
        ],
        [
            'a registry with invalid metadata, as not unreachable',
            'https://bad.example',
            (error: unknown) => {
                expect(isRegistryUnreachable(error)).toBe(false)
                expect(error).toMatchObject({
                    message:
                        'The registry answered with invalid metadata: no admin party',
                })
            },
        ],
        [
            'an unreachable registry, as unreachable',
            'https://down.example',
            (error: unknown) => {
                expect(isRegistryUnreachable(error)).toBe(true)
                expect(error).toMatchObject({
                    message: expect.stringContaining('Failed to fetch'),
                })
            },
        ],
    ])('refuses to add %s', async (_, url, check) => {
        const tokenService = await signedIn()

        const error = await tokenService.token.registries
            .add(networkId, url)
            .catch((cause: unknown) => cause)

        check(error)
        expect(registries.add).not.toHaveBeenCalled()
    })

    it('refuses to add a registry when a listed admin cannot be verified', async () => {
        const listedUrl = registryUrls[0]!
        delete registryInfo[listedUrl]
        const tokenService = await signedIn()

        const error = await tokenService.token.registries
            .add(networkId, 'https://other.example')
            .catch((cause: unknown) => cause)

        expect(error).toMatchObject({
            message: expect.stringContaining(
                `Couldn't verify the admin party for ${listedUrl}`
            ),
        })
        expect(isRegistryUnreachable(error)).toBe(false)
        expect(registries.add).not.toHaveBeenCalled()
    })

    it.each([
        [
            'another URL serves the default admin',
            'https://other.example',
            'https://other.example already lists the instruments of dso::1220',
        ],
        [
            'a listed admin cannot be verified',
            'https://down.example',
            "Couldn't verify the admin party for https://down.example",
        ],
    ])('refuses to restore defaults when %s', async (_, url, message) => {
        registries.forNetwork = async () => [url]
        const tokenService = await signedIn()

        await expect(
            tokenService.token.registries.restoreDefaults(networkId)
        ).rejects.toThrow(message)
        expect(registries.restoreDefaults).not.toHaveBeenCalled()
    })

    it('restores defaults alongside a registry with a different admin', async () => {
        const url = 'https://other.example'
        registryInfo[url] = { adminId: 'acme::1220' }
        registries.forNetwork = async () => [url]
        const tokenService = await signedIn()

        await tokenService.token.registries.restoreDefaults(networkId)

        expect(registries.restoreDefaults).toHaveBeenCalledWith(networkId)
    })

    it('restores the only registry even when it is offline', async () => {
        registryInfo = {}
        registries.forNetwork = async () => []
        const tokenService = await signedIn()

        await tokenService.token.registries.restoreDefaults(networkId)

        expect(registries.restoreDefaults).toHaveBeenCalledWith(networkId)
    })

    it('refuses a registry write for another network than the current one', async () => {
        const tokenService = await signedIn()
        const stale = 'canton:local-oauth'
        const message = `The extension is connected to ${networkId} now, not ${stale}`

        await expect(
            tokenService.token.registries.add(stale, 'https://other.example')
        ).rejects.toThrow(message)
        await expect(
            tokenService.token.registries.remove(stale, registryUrls[0]!)
        ).rejects.toThrow(message)
        await expect(
            tokenService.token.registries.restoreDefaults(stale)
        ).rejects.toThrow(message)
        expect(registries.add).not.toHaveBeenCalled()
        expect(registries.remove).not.toHaveBeenCalled()
        expect(registries.restoreDefaults).not.toHaveBeenCalled()
    })

    it('runs concurrent adds one after the other', async () => {
        const saved: string[] = []
        registries = {
            ...registries,
            forNetwork: async () => [...saved],
            add: vi.fn(async (_, url: string) => {
                saved.push(url)
            }),
        }
        registryInfo = {
            'https://a.example': { adminId: 'acme::1220' },
            'https://b.example': { adminId: 'acme::1220' },
        }
        const tokenService = await signedIn()

        const results = await Promise.allSettled([
            tokenService.token.registries.add(networkId, 'https://a.example'),
            tokenService.token.registries.add(networkId, 'https://b.example'),
        ])

        expect(results.map((result) => result.status)).toEqual([
            'fulfilled',
            'rejected',
        ])
        expect(results[1]).toMatchObject({
            reason: {
                message:
                    'https://a.example already lists the instruments of acme::1220',
            },
        })
        expect(saved).toEqual(['https://a.example'])
    })

    it('builds the SDK for the current network, its registries and the user’s token', async () => {
        const tokenService = await signedIn()

        await tokenService.token.v1.utxos.list({ partyId: wallet.partyId })

        expect(createSdk).toHaveBeenCalledWith({
            network: expect.objectContaining({ id: networkId }),
            accessToken: context.accessToken,
            registries: registryUrls,
        })
    })

    /** Prepares the transfer and submits it, as the send page does. */
    async function send(
        tokenService: ReturnType<typeof service>,
        params = transferParams
    ): Promise<string> {
        const { transactionId } =
            await tokenService.token.transfer.prepare(params)
        await tokenService.token.transfer.submit(transactionId)
        return transactionId
    }

    describe('transfer.prepare and transfer.submit', () => {
        it('falls back to v1 when the registry has no v2 transfers', async () => {
            sdk = fakeSdk(['v1'])
            const tokenService = await signedIn()

            await tokenService.token.transfer.prepare(transferParams)

            expect(sdk.token.v1.transfer.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    sender: wallet.partyId,
                    recipient: 'bob::1220',
                    instrumentId: 'Amulet',
                    registryUrl,
                })
            )
            expect(sdk.token.v2.transfer.create).not.toHaveBeenCalled()
        })

        it('refuses a sender that isn’t the user’s before preparing', async () => {
            const tokenService = await signedIn()

            await expect(
                tokenService.token.transfer.prepare({
                    ...transferParams,
                    sender: 'mallory::1220',
                })
            ).rejects.toThrow('Party mallory::1220 does not belong to user')
            expect(createSdk).not.toHaveBeenCalled()
            expect(prepare).not.toHaveBeenCalled()
        })

        it('prepares the transfer for review, then signs and executes it in the extension’s session', async () => {
            const tokenService = await signedIn()

            const prepared =
                await tokenService.token.transfer.prepare(transferParams)

            expect(prepare).toHaveBeenCalledWith(
                '/v2/interactive-submission/prepare',
                expect.objectContaining({ actAs: [wallet.partyId] })
            )
            expect(prepared).toEqual({
                transactionId: expect.any(String),
                commandId: expect.any(String),
                preparedTransaction: createPlain.preparedTransaction,
                preparedTransactionHash: expect.any(String),
                createdAt: expect.any(String),
                partyId: wallet.partyId,
            })
            expect(sign).not.toHaveBeenCalled()

            await tokenService.token.transfer.submit(prepared.transactionId)

            const [, , sessionId, { transactionId, partyId }] =
                sign.mock.calls[0]!
            expect([transactionId, sessionId, partyId]).toEqual([
                prepared.transactionId,
                'session-1',
                wallet.partyId,
            ])
            expect(execute).toHaveBeenCalledWith(
                expect.anything(),
                context,
                'session-1',
                { transactionId, partyId }
            )
            await expect(store.getTransaction(transactionId)).resolves.toEqual(
                expect.objectContaining({
                    status: 'executed',
                    origin: EXTENSION_ORIGIN,
                })
            )
        })

        it.each([
            ['a dApp’s pending transaction', 'dapp-tx'],
            ['an unknown id', 'unknown-tx'],
        ])('refuses to submit %s', async (_, transactionId) => {
            const tokenService = await signedIn()
            await store.setTransaction({
                id: 'dapp-tx',
                commandId: 'dapp-command',
                status: 'pending',
                preparedTransaction: createPlain.preparedTransaction,
                preparedTransactionHash: 'hash',
                payload: { actAs: [wallet.partyId] },
                origin: 'https://dapp.example',
                createdAt: new Date(),
            })
            const before = await store.getTransaction('dapp-tx')

            const error = await tokenService.token.transfer
                .submit(transactionId)
                .catch((cause: unknown) => cause)

            expect(isNotSubmitted(error)).toBe(true)
            await expect(store.getTransaction('dapp-tx')).resolves.toEqual(
                before
            )
            expect(sign).not.toHaveBeenCalled()
            expect(execute).not.toHaveBeenCalled()
        })

        it('removes a review past its deadline instead of signing it', async () => {
            const tokenService = await signedIn()
            const { transactionId } =
                await tokenService.token.transfer.prepare(transferParams)
            const transaction = (await store.getTransaction(transactionId))!
            await store.setTransaction({
                ...transaction,
                createdAt: new Date(Date.now() - 5 * 60 * 1000),
            })

            const error = await tokenService.token.transfer
                .submit(transactionId)
                .catch((cause: unknown) => cause)

            expect(isNotSubmitted(error)).toBe(true)
            expect(error).toMatchObject({
                message: expect.stringContaining('expired'),
            })
            await expect(
                store.getTransaction(transactionId)
            ).resolves.toBeUndefined()
            expect(sign).not.toHaveBeenCalled()
        })

        it('is safe to submit again', async () => {
            const tokenService = await signedIn()
            const { transactionId } =
                await tokenService.token.transfer.prepare(transferParams)
            await store.setTransactionSigned(transactionId, new Date())

            // Signed, its reply lost: executed again, not signed again.
            await tokenService.token.transfer.submit(transactionId)
            expect(sign).not.toHaveBeenCalled()
            expect(execute).toHaveBeenCalledWith(
                expect.anything(),
                context,
                'session-1',
                { transactionId, partyId: wallet.partyId }
            )

            // Executed: nothing reaches the ledger.
            execute.mockClear()
            await tokenService.token.transfer.submit(transactionId)
            expect(sign).not.toHaveBeenCalled()
            expect(execute).not.toHaveBeenCalled()
        })

        it('keeps a signed transfer’s outcome unknown when it can’t be checked again', async () => {
            const tokenService = await signedIn()
            const { transactionId } =
                await tokenService.token.transfer.prepare(transferParams)
            await store.setTransactionSigned(transactionId, new Date())
            // The extension's session moves to another network than the
            // wallet's.
            await store.setSession({
                id: 'session-1',
                origin: EXTENSION_ORIGIN,
                network: 'canton:local-oauth',
                accessToken: context.accessToken,
            })

            const error = await tokenService.token.transfer
                .submit(transactionId)
                .catch((cause: unknown) => cause)

            expect(isNotSubmitted(error)).toBe(false)
            expect(error).toMatchObject({ code: errorCodes.rpc.internal })
            expect(execute).not.toHaveBeenCalled()
        })

        it('doesn’t sweep a past-deadline review whose submit is signing', async () => {
            const tokenService = await signedIn()
            const { transactionId } =
                await tokenService.token.transfer.prepare(transferParams)
            let release!: () => void
            const signing = new Promise<void>((resolve) => {
                sign.mockImplementationOnce(async (signStore, ...rest) => {
                    resolve()
                    await new Promise<void>((done) => (release = done))
                    return sign.getMockImplementation()!(signStore, ...rest)
                })
            })

            const submitted = tokenService.token.transfer.submit(transactionId)
            await signing
            // The deadline passes while the signer runs, and another page
            // prepares a transfer.
            const transaction = (await store.getTransaction(transactionId))!
            await store.setTransaction({
                ...transaction,
                createdAt: new Date(Date.now() - 5 * 60 * 1000),
            })
            await tokenService.token.transfer.prepare(transferParams)
            release()

            await expect(submitted).resolves.toBeUndefined()
            await expect(store.getTransaction(transactionId)).resolves.toEqual(
                expect.objectContaining({ status: 'executed' })
            )
        })

        it('doesn’t sign a review that a discard under way is removing', async () => {
            const tokenService = await signedIn()
            const { transactionId } =
                await tokenService.token.transfer.prepare(transferParams)
            // The discard's store holds its read until released.
            const real = store
            let release!: () => void
            let reached!: () => void
            const reading = new Promise<void>((resolve) => (reached = resolve))
            const held = (scoped: typeof store) =>
                new Proxy(scoped, {
                    get(target, prop) {
                        if (prop === 'getTransaction') {
                            return async (id: string) => {
                                reached()
                                await new Promise<void>(
                                    (done) => (release = done)
                                )
                                return target.getTransaction(id)
                            }
                        }
                        const value: unknown = Reflect.get(target, prop)
                        return typeof value === 'function'
                            ? value.bind(target)
                            : value
                    },
                })
            store = new Proxy(real, {
                get(target, prop) {
                    if (prop === 'withAuthContext') {
                        return (scope: AuthContext) =>
                            held(target.withAuthContext(scope) as typeof store)
                    }
                    const value: unknown = Reflect.get(target, prop)
                    return typeof value === 'function'
                        ? value.bind(target)
                        : value
                },
            })

            const discarded = tokenService.token.transfer.discard(transactionId)
            await reading
            store = real
            const error = await tokenService.token.transfer
                .submit(transactionId)
                .catch((rejection: unknown) => rejection)
            release()
            await discarded

            expect(error).toMatchObject({ code: -32603 })
            expect(isNotSubmitted(error)).toBe(false)
            expect(sign).not.toHaveBeenCalled()
            await expect(
                store.getTransaction(transactionId)
            ).resolves.toBeUndefined()
        })

        it('refuses when the extension’s session is on another network than the wallet’s', async () => {
            const tokenService = service()
            // The store takes the network from the first session with the
            // token: the dApp's.
            await store.setSession({
                id: 'dapp-session',
                origin: 'https://dapp.example',
                network: 'canton:local-oauth',
                accessToken: context.accessToken,
            })
            await store.setSession({
                id: 'session-1',
                origin: EXTENSION_ORIGIN,
                network: networkId,
                accessToken: context.accessToken,
            })
            await store.addWallet({ ...wallet })
            await store.addWallet({
                ...wallet,
                networkId: 'canton:local-oauth',
            })

            const error = await tokenService.token.transfer
                .prepare(transferParams)
                .catch((cause: unknown) => cause)
            expect(error).toMatchObject({
                message: expect.stringContaining(
                    'The extension is connected to canton:localnet'
                ),
            })
            expect(isNotSubmitted(error)).toBe(true)
            expect(createSdk).not.toHaveBeenCalled()
            expect(prepare).not.toHaveBeenCalled()
        })

        it('stays on the checked network when a reconnect moves the extension’s session', async () => {
            const tokenService = service()
            const extensionSession = (id: string) =>
                store.setSession({
                    id,
                    origin: EXTENSION_ORIGIN,
                    network: networkId,
                    accessToken: context.accessToken,
                })
            const dappSession = () =>
                store.setSession({
                    id: 'dapp-session',
                    origin: 'https://dapp.example',
                    network: 'canton:local-oauth',
                    accessToken: context.accessToken,
                })
            await extensionSession('session-1')
            await dappSession()
            await store.addWallet({ ...wallet })
            await store.addWallet({
                ...wallet,
                networkId: 'canton:local-oauth',
            })
            // Reconnecting replaces the session, which moves it behind the
            // dApp's, so the store now takes the dApp's network.
            createSdk.mockImplementationOnce(async () => {
                await extensionSession('session-2')
                return sdk as unknown as TokenSdk
            })

            const { transactionId } =
                await tokenService.token.transfer.prepare(transferParams)

            expect(
                prepare.mock.contexts.map(
                    (client) => (client as LedgerClient).baseUrl.href
                )
            ).toEqual(['http://localhost:2975/'])

            // The dApp reconnects, and then the extension again, while the
            // transfer is signed.
            await dappSession()
            sign.mockImplementationOnce(async (signStore, ...rest) => {
                await extensionSession('session-3')
                return sign.getMockImplementation()!(signStore, ...rest)
            })
            await tokenService.token.transfer.submit(transactionId)

            const [signStore] = sign.mock.calls[0]!
            const [executeStore] = execute.mock.calls[0]!
            for (const used of [signStore, executeStore]) {
                await expect(used.getCurrentNetwork()).resolves.toMatchObject({
                    id: networkId,
                })
                await expect(used.getWallets()).resolves.toEqual([
                    expect.objectContaining({ networkId }),
                ])
            }
        })

        it('refuses to submit a review on another network than it was prepared on', async () => {
            const tokenService = await signedIn()
            await store.addWallet({
                ...wallet,
                networkId: 'canton:local-oauth',
            })
            const { transactionId } =
                await tokenService.token.transfer.prepare(transferParams)
            // Both sessions reconnect to the other network, where the
            // party is the user's too.
            await store.setSession({
                id: 'dapp-session',
                origin: 'https://dapp.example',
                network: 'canton:local-oauth',
                accessToken: context.accessToken,
            })
            await store.setSession({
                id: 'session-1',
                origin: EXTENSION_ORIGIN,
                network: 'canton:local-oauth',
                accessToken: context.accessToken,
            })

            const error = await tokenService.token.transfer
                .submit(transactionId)
                .catch((cause: unknown) => cause)

            expect(isNotSubmitted(error)).toBe(true)
            expect(error).toMatchObject({
                message: expect.stringContaining('prepared on canton:localnet'),
            })
            expect(sign).not.toHaveBeenCalled()
            await expect(
                store.getTransaction(transactionId)
            ).resolves.toBeUndefined()
        })

        it('stops before preparing when the extension’s session is removed', async () => {
            const tokenService = await signedIn()
            createSdk.mockImplementationOnce(async () => {
                await store.removeSession(context.accessToken)
                return sdk as unknown as TokenSdk
            })

            const error = await tokenService.token.transfer
                .prepare(transferParams)
                .catch((cause: unknown) => cause)

            expect(error).toMatchObject({
                message: 'The extension is not connected',
            })
            expect(isNotSubmitted(error)).toBe(true)
            expect(prepare).not.toHaveBeenCalled()
            expect(sign).not.toHaveBeenCalled()
        })

        it.each([
            [
                'nothing',
                undefined,
                'The transfer failed without an error message',
            ],
            [
                'a ledger error',
                { code: 'UNKNOWN_INFORMEES', cause: 'not known' },
                'UNKNOWN_INFORMEES: not known',
            ],
        ])(
            'rejects with an Error when the SDK rejects with %s',
            async (_, cause, message) => {
                sdk.token.assets.mockRejectedValue(cause)
                const tokenService = await signedIn()

                const error = await tokenService.token.transfer
                    .prepare(transferParams)
                    .catch((rejection: unknown) => rejection)
                expect(error).toBeInstanceOf(Error)
                expect(error).toMatchObject({ message })
            }
        )

        it('tells a signed transfer whose outcome is unknown from a failed one', async () => {
            const tokenService = await signedIn()

            sign.mockRejectedValueOnce(new Error('signer unavailable'))
            await expect(send(tokenService)).rejects.toMatchObject({
                code: errorCodes.rpc.transactionRejected,
                data: NOT_SUBMITTED,
            })

            execute.mockRejectedValueOnce(new Error('connection lost'))
            await expect(send(tokenService)).rejects.toMatchObject({
                code: errorCodes.rpc.internal,
                message: expect.stringContaining('outcome'),
            })

            // The transaction service records the ledger's structured
            // timeout as a rejection.
            execute.mockImplementationOnce(
                async (executeStore, _context, _session, { transactionId }) => {
                    await executeStore.setTransactionStatus(
                        transactionId,
                        'failed',
                        { failureReason: 'REQUEST_TIMEOUT: timed out' }
                    )
                    throw new Error(
                        'Ledger rejected submission REQUEST_TIMEOUT: timed out'
                    )
                }
            )
            await expect(send(tokenService)).rejects.toMatchObject({
                code: errorCodes.rpc.internal,
                message: expect.stringContaining('outcome'),
            })
        })
    })

    describe('transfer choices', () => {
        it.each(['withdraw', 'accept', 'reject'] as const)(
            'sends a v1 and a v2 %s to their own SDK call',
            async (choice) => {
                const tokenService = await signedIn()
                const params = {
                    partyId: wallet.partyId,
                    contractId: 'instruction-1',
                    instrumentId: amulet,
                }
                const others = (['withdraw', 'accept', 'reject'] as const)
                    .filter((other) => other !== choice)
                    .flatMap((other) => [
                        sdk.token.v1.transfer[other],
                        sdk.token.v2.transfer[other],
                    ])

                await tokenService.token.transfer[choice]({
                    ...params,
                    version: 'v1',
                })
                expect(sdk.token.v1.transfer[choice]).toHaveBeenCalledWith({
                    transferInstructionCid: 'instruction-1',
                    registryUrl,
                })
                expect(sdk.token.v2.transfer[choice]).not.toHaveBeenCalled()

                await tokenService.token.transfer[choice]({
                    ...params,
                    version: 'v2',
                })
                expect(sdk.token.v2.transfer[choice]).toHaveBeenCalledWith(
                    'instruction-1',
                    [wallet.partyId],
                    registryUrl
                )
                expect(sdk.token.v1.transfer[choice]).toHaveBeenCalledTimes(1)
                for (const other of others) {
                    expect(other).not.toHaveBeenCalled()
                }
                expect(execute).toHaveBeenCalledTimes(2)
            }
        )
    })

    describe('allocations', () => {
        it('refuses a leg that the party doesn’t send', async () => {
            const tokenService = await signedIn()

            const error: unknown = await tokenService.token.allocation
                .create({
                    partyId: wallet.partyId,
                    allocationSpecification:
                        allocationSpecification('bob::1220'),
                })
                .catch((cause: unknown) => cause)

            expect(isNotSubmitted(error)).toBe(true)
            expect(
                sdk.token.v1.allocation.instruction.create
            ).not.toHaveBeenCalled()
            expect(prepare).not.toHaveBeenCalled()
        })

        it.each([
            [
                'an unowned party naming itself the sender',
                (service: TokenService) =>
                    service.token.allocation.create({
                        partyId: 'mallory::1220',
                        allocationSpecification:
                            allocationSpecification('mallory::1220'),
                    }),
            ],
            [
                'an instrument not in the registries',
                (service: TokenService) =>
                    service.token.allocation.create({
                        partyId: wallet.partyId,
                        allocationSpecification: {
                            ...allocationSpecification(wallet.partyId),
                            transferLeg: {
                                ...allocationSpecification(wallet.partyId)
                                    .transferLeg,
                                instrumentId: {
                                    admin: 'dso::1220',
                                    id: 'Gold',
                                },
                            },
                        },
                    }),
            ],
            [
                'a null specification',
                (service: TokenService) =>
                    service.token.allocation.create({
                        partyId: wallet.partyId,
                        allocationSpecification: null as never,
                    }),
            ],
            [
                'a withdrawal without an instrumentId',
                (service: TokenService) =>
                    service.token.allocation.withdraw({
                        partyId: wallet.partyId,
                        contractId: 'allocation-1',
                    } as never),
            ],
            [
                'an allocation without parameters',
                (service: TokenService) =>
                    service.token.allocation.create(undefined as never),
            ],
            [
                'a withdrawal with null parameters',
                (service: TokenService) =>
                    service.token.allocation.withdraw(null as never),
            ],
            [
                'a transfer choice with null parameters',
                (service: TokenService) =>
                    service.token.transfer.accept(null as never),
            ],
        ])('refuses %s before preparing', async (_, call) => {
            const tokenService = await signedIn()

            const error: unknown = await call(tokenService).catch(
                (cause: unknown) => cause
            )

            expect(isNotSubmitted(error)).toBe(true)
            expect(prepare).not.toHaveBeenCalled()
        })

        it('tells a signed allocation whose outcome is unknown from a failed one', async () => {
            const tokenService = await signedIn()
            const create = () =>
                tokenService.token.allocation
                    .create({
                        partyId: wallet.partyId,
                        allocationSpecification: allocationSpecification(
                            wallet.partyId
                        ),
                    })
                    .catch((cause: unknown) => cause)

            sign.mockRejectedValueOnce(new Error('signer unavailable'))
            const notSigned = await create()
            expect(notSigned).toMatchObject({ data: NOT_SUBMITTED })
            expect(isNotSubmitted(notSigned)).toBe(true)

            execute.mockRejectedValueOnce(new Error('connection lost'))
            const unknown = await create()
            expect(unknown).toMatchObject({ code: errorCodes.rpc.internal })
            expect(isNotSubmitted(unknown)).toBe(false)
        })

        it('sends create and withdraw to their own SDK call', async () => {
            const tokenService = await signedIn()
            const spec = allocationSpecification(wallet.partyId)
            const asset = expect.objectContaining({ ...amulet, registryUrl })

            await tokenService.token.allocation.create({
                partyId: wallet.partyId,
                allocationSpecification: spec,
            })
            expect(
                sdk.token.v1.allocation.instruction.create
            ).toHaveBeenCalledWith({
                allocationSpecification: spec,
                asset,
            })
            expect(sdk.token.v1.allocation.withdraw).not.toHaveBeenCalled()

            await tokenService.token.allocation.withdraw({
                partyId: wallet.partyId,
                contractId: 'allocation-1',
                instrumentId: amulet,
            })
            expect(sdk.token.v1.allocation.withdraw).toHaveBeenCalledWith({
                allocationCid: 'allocation-1',
                asset,
            })
            expect(
                sdk.token.v1.allocation.instruction.create
            ).toHaveBeenCalledTimes(1)
            expect(execute).toHaveBeenCalledTimes(2)
        })
    })

    describe('amulet', () => {
        const gold = {
            admin: 'gold::1220',
            id: 'GLD',
            displayName: 'Gold',
            symbol: 'GLD',
            registryUrl: new URL('https://gold.example'),
            capabilities: { transferInstruction: ['v1'] },
        }

        it('refuses a party that isn’t the user’s', async () => {
            const tokenService = await signedIn()
            const partyId = 'mallory::1220'

            await expect(
                tokenService.amulet.tap({ partyId, amount: '100' })
            ).rejects.toThrow('does not belong to user')
            await expect(
                tokenService.amulet.preapproval.status(partyId)
            ).rejects.toThrow('does not belong to user')
            await expect(
                tokenService.amulet.preapproval.enable({
                    partyId,
                    kind: 'amulet',
                    registryPartyId: amulet.admin,
                    instrumentId: amulet.id,
                    registryUrl: registryUrl.href,
                })
            ).rejects.toThrow('does not belong to user')
            expect(createAmuletSdk).not.toHaveBeenCalled()
            expect(prepare).not.toHaveBeenCalled()
        })

        it('refuses a tap when the network isn’t a DevNet', async () => {
            amuletSdk = fakeAmuletSdk({ isDevNet: false })
            const tokenService = await signedIn()

            const error = await tokenService.amulet
                .tap({ partyId: wallet.partyId, amount: '100' })
                .catch((cause: unknown) => cause)

            expect(error).toHaveProperty(
                'message',
                expect.stringContaining("isn't a DevNet")
            )
            expect(isNotSubmitted(error)).toBe(true)
            expect(amuletSdk.amulet.tap).not.toHaveBeenCalled()
            expect(prepare).not.toHaveBeenCalled()
        })

        it('refuses an instrument outside the network’s registries, and Amulet from another registry', async () => {
            const tokenService = await signedIn()
            sdk.token.assets.mockResolvedValue([
                { ...gold, id: 'Amulet', displayName: 'Amulet' },
            ])
            const enable = (
                instrument: { admin: string; id: string },
                url: URL
            ) =>
                tokenService.amulet.preapproval.enable({
                    partyId: wallet.partyId,
                    kind: 'amulet',
                    registryPartyId: instrument.admin,
                    instrumentId: instrument.id,
                    registryUrl: url.href,
                })

            await expect(enable(amulet, registryUrl)).rejects.toThrow(
                "is not in the network's registries"
            )
            await expect(
                enable({ admin: gold.admin, id: 'Amulet' }, registryUrl)
            ).rejects.toThrow("is not in the network's registries")
            await expect(
                enable({ admin: gold.admin, id: 'Amulet' }, gold.registryUrl)
            ).rejects.toThrow("isn't Amulet from the network's Amulet registry")
            expect(
                amuletSdk.amulet.preapproval.command.create
            ).not.toHaveBeenCalled()
            expect(prepare).not.toHaveBeenCalled()
        })

        it('reports a failed read on its row and reads the other rows', async () => {
            const tokenService = await signedIn()
            sdk.token.assets.mockResolvedValue([
                ...(await sdk.token.assets()),
                gold,
            ])
            // The SDK swallows a scan error as `undefined`.
            amuletSdk.amulet.preapproval.fetchQuick.mockResolvedValue(undefined)
            utility.list.mockResolvedValue([
                {
                    contractId: 'preapproval-1',
                    templateId: 'template',
                    synchronizerId: 'global::1220',
                    payload: {
                        operator: 'operator::1220',
                        receiver: wallet.partyId,
                        instrumentAdmin: gold.admin,
                        instrumentAllowances: [],
                    },
                },
            ])

            const rows = await tokenService.amulet.preapproval.status(
                wallet.partyId
            )

            expect(rows).toEqual([
                expect.objectContaining({
                    key: 'http://scan.localhost:4000#dso::1220:Amulet',
                    kind: 'amulet',
                    error: expect.stringContaining('scan'),
                }),
                expect.objectContaining({
                    key: 'https://gold.example#gold::1220:GLD',
                    kind: 'utility',
                    enabled: true,
                    coversOtherInstruments: true,
                }),
            ])
        })
    })

    describe('history.page', () => {
        it('refuses a party that isn’t the user’s', async () => {
            const tokenService = await signedIn()

            await expect(
                tokenService.token.history.page({ partyId: 'mallory::1220' })
            ).rejects.toThrow('Party mallory::1220 does not belong to user')
            expect(fetchHistoryPage).not.toHaveBeenCalled()
        })

        it.each([
            ['negative', -1],
            ['fractional', 1.5],
            ['a string', '300'],
        ])('refuses an endInclusive that is %s', async (_, endInclusive) => {
            const tokenService = await signedIn()

            await expect(
                tokenService.token.history.page({
                    partyId: wallet.partyId,
                    endInclusive: endInclusive as number,
                })
            ).rejects.toThrow('endInclusive must be a non-negative integer')
            expect(fetchHistoryPage).not.toHaveBeenCalled()
        })

        it('refuses when the extension’s session is on another network than the wallet’s', async () => {
            const tokenService = service()
            // The store takes the network from the first session with the
            // token: the dApp's.
            await store.setSession({
                id: 'dapp-session',
                origin: 'https://dapp.example',
                network: 'canton:local-oauth',
                accessToken: context.accessToken,
            })
            await store.setSession({
                id: 'session-1',
                origin: EXTENSION_ORIGIN,
                network: networkId,
                accessToken: context.accessToken,
            })
            await store.addWallet({ ...wallet })
            await store.addWallet({
                ...wallet,
                networkId: 'canton:local-oauth',
            })

            await expect(
                tokenService.token.history.page({ partyId: wallet.partyId })
            ).rejects.toThrow('The extension is connected to canton:localnet')
            expect(fetchHistoryPage).not.toHaveBeenCalled()
        })

        it('turns the ledger’s JSON rejection into an Error', async () => {
            const tokenService = await signedIn()
            fetchHistoryPage.mockRejectedValueOnce({
                code: 'PARTY_NOT_KNOWN',
                cause: 'unknown party',
            })

            const error = await tokenService.token.history
                .page({ partyId: wallet.partyId })
                .catch((cause: unknown) => cause)

            expect(error).toBeInstanceOf(Error)
            expect(error).toHaveProperty(
                'message',
                'PARTY_NOT_KNOWN: unknown party'
            )
        })
    })
})
