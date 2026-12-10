// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { reset } from '@logtape/logtape'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
    createAccessTokenProvider,
    createLedgerClient,
    getRequestHeaders,
    getRequestMethod,
    grpcError,
    jsonResponse,
    initializeLogRecorder,
} from './__tests__/test-utils.ts'
import { isValidGetEndpoint, isValidPostEndpoint } from './ledger-client.ts'

function versionResponse(version = '3.7.6') {
    return jsonResponse({ version })
}

let recorder: Awaited<ReturnType<typeof initializeLogRecorder>>

describe('LedgerClient', () => {
    let fetchMock: ReturnType<typeof vi.fn>

    beforeEach(async () => {
        recorder = await initializeLogRecorder()
        fetchMock = vi.fn()
        vi.stubGlobal('fetch', fetchMock)
    })

    afterEach(async () => {
        await reset()
        vi.unstubAllGlobals()
        vi.restoreAllMocks()
        recorder.clear()
    })

    describe('parseSupportedVersions', () => {
        it('matches, defaults, or throws for version strings', async () => {
            const client = createLedgerClient(undefined, '3.7')

            expect(() => client.parseSupportedVersions(undefined)).toThrow(
                'Client version missing from response'
            )
            expect(client.parseSupportedVersions('3.7.6')).toBe('3.7')
            expect(client.parseSupportedVersions('9.9.9')).toBe('3.7')

            recorder.assertLogged({
                level: 'warning',
            })
        })
    })

    describe('init', () => {
        it('negotiates version once', async () => {
            fetchMock
                .mockResolvedValueOnce(versionResponse('3.7.6'))
                .mockResolvedValueOnce(
                    jsonResponse({
                        connectedSynchronizers: [{ synchronizerId: 'sync-1' }],
                    })
                )

            const client = createLedgerClient(undefined, '3.7')
            await client.init()
            await client.get('/v2/state/connected-synchronizers')

            expect(client.getCurrentClientVersion()).toBe('3.7')
            expect(fetchMock).toHaveBeenCalledTimes(2)
        })

        it('reports the HTTP status of a failed version request', async () => {
            fetchMock.mockResolvedValueOnce(
                new Response('upstream unavailable', { status: 503 })
            )

            await expect(createLedgerClient().init()).rejects.toThrow(
                expect.objectContaining({
                    message: 'GET /v2/version failed with HTTP 503',
                    cause: 'upstream unavailable',
                })
            )
        })

        it('reports a successful response without a version', async () => {
            fetchMock.mockResolvedValueOnce(jsonResponse({}))

            await expect(createLedgerClient().init()).rejects.toThrow(
                'Client version missing from response'
            )
        })
    })

    describe('HTTP helpers', () => {
        it('adds Authorization when token is present', async () => {
            fetchMock
                .mockResolvedValueOnce(versionResponse())
                .mockResolvedValueOnce(
                    jsonResponse({
                        connectedSynchronizers: [{ synchronizerId: 'sync-1' }],
                    })
                )

            const accessTokenProvider =
                createAccessTokenProvider('ledger-token')
            await createLedgerClient(accessTokenProvider).get(
                '/v2/state/connected-synchronizers'
            )

            expect(accessTokenProvider.getAccessToken).toHaveBeenCalled()
            expect(
                getRequestHeaders(
                    fetchMock,
                    '/v2/state/connected-synchronizers'
                ).authorization
            ).toBe('Bearer ledger-token')
        })

        it('supports get, post, and patch', async () => {
            fetchMock
                .mockResolvedValueOnce(versionResponse())
                .mockResolvedValueOnce(
                    jsonResponse({
                        connectedSynchronizers: [
                            { synchronizerId: 'sync-abc' },
                        ],
                    })
                )
                .mockResolvedValueOnce(
                    jsonResponse({ newlyGrantedRights: [{ kind: 'CanActAs' }] })
                )
                .mockResolvedValueOnce(jsonResponse({ user: { id: 'alice' } }))

            const client = createLedgerClient()
            await expect(
                client.get('/v2/state/connected-synchronizers')
            ).resolves.toEqual({
                connectedSynchronizers: [{ synchronizerId: 'sync-abc' }],
            })

            await expect(
                client.post(
                    '/v2/users/{user-id}/rights',
                    {
                        identityProviderId: '',
                        userId: 'alice',
                        rights: [],
                    },
                    { path: { 'user-id': 'alice' } }
                )
            ).resolves.toEqual({ newlyGrantedRights: [{ kind: 'CanActAs' }] })
            expect(getRequestMethod(fetchMock, '/v2/users/')).toBe('POST')

            await expect(
                client.patch(
                    '/v2/users/{user-id}',
                    {
                        user: {
                            id: 'alice',
                            identityProviderId: '',
                            isDeactivated: false,
                            primaryParty: 'alice::namespace',
                        },
                        updateMask: {
                            paths: ['primaryParty'],
                            unknownFields: { fields: [] as never },
                        },
                    },
                    { path: { 'user-id': 'alice' } }
                )
            ).resolves.toEqual({ user: { id: 'alice' } })
        })

        it('rejects API errors from get', async () => {
            fetchMock
                .mockResolvedValueOnce(versionResponse())
                .mockResolvedValueOnce(
                    jsonResponse({ message: 'not found' }, 404)
                )

            await expect(
                createLedgerClient().get('/v2/parties/{party}', {
                    path: { party: 'missing::namespace' },
                })
            ).rejects.toBeDefined()
        })
    })

    describe('checkIfPartyExists', () => {
        it('returns true when party is found and false on lookup failure', async () => {
            fetchMock
                .mockResolvedValueOnce(versionResponse())
                .mockResolvedValueOnce(
                    jsonResponse({
                        partyDetails: [{ party: 'alice::namespace' }],
                    })
                )
            await expect(
                createLedgerClient().checkIfPartyExists('alice::namespace')
            ).resolves.toBe(true)

            fetchMock
                .mockResolvedValueOnce(versionResponse())
                .mockResolvedValueOnce(
                    jsonResponse({ message: 'not found' }, 404)
                )
            await expect(
                createLedgerClient().checkIfPartyExists('missing::namespace')
            ).resolves.toBe(false)
        })
    })

    describe('grantRights', () => {
        it('posts rights and throws when none are granted', async () => {
            fetchMock
                .mockResolvedValueOnce(versionResponse())
                .mockResolvedValueOnce(
                    jsonResponse({
                        newlyGrantedRights: [{ kind: 'CanActAs' }],
                    })
                )

            await expect(
                createLedgerClient().grantRights('alice', {
                    actAs: ['alice::namespace'],
                    readAs: ['bob::namespace'],
                })
            ).resolves.toMatchObject({
                newlyGrantedRights: [{ kind: 'CanActAs' }],
            })

            fetchMock
                .mockResolvedValueOnce(versionResponse())
                .mockResolvedValueOnce(jsonResponse({}))
            await expect(
                createLedgerClient().grantRights('alice', {
                    actAs: ['alice::namespace'],
                })
            ).rejects.toThrow('Failed to grant user rights')
        })
    })

    describe('grantMasterUserRights', () => {
        it('posts master user rights', async () => {
            fetchMock.mockResolvedValueOnce(
                jsonResponse({
                    newlyGrantedRights: [{ kind: 'CanReadAsAnyParty' }],
                })
            )

            await expect(
                createLedgerClient().grantMasterUserRights(
                    'master-user',
                    true,
                    true
                )
            ).resolves.toBeUndefined()
            expect(getRequestMethod(fetchMock, '/v2/users/')).toBe('POST')
        })
    })

    describe('createUser', () => {
        const existingUser = {
            id: 'alice',
            identityProviderId: '',
            isDeactivated: false,
            primaryParty: 'alice::namespace',
        }

        it('returns existing user when lookup succeeds', async () => {
            fetchMock
                .mockResolvedValueOnce(versionResponse())
                .mockResolvedValueOnce(jsonResponse({ user: existingUser }))

            await expect(
                createLedgerClient().createUser('alice', 'alice::namespace')
            ).resolves.toEqual(existingUser)
        })

        it('creates user when lookup fails', async () => {
            fetchMock
                .mockResolvedValueOnce(versionResponse())
                .mockResolvedValueOnce(
                    jsonResponse({ message: 'not found' }, 404)
                )
                .mockResolvedValueOnce(jsonResponse({ user: existingUser }))

            await expect(
                createLedgerClient().createUser('alice', 'alice::namespace')
            ).resolves.toEqual(existingUser)
            expect(fetchMock).toHaveBeenCalledTimes(3)
        })
    })

    describe('getSynchronizerId', () => {
        it('caches synchronizer id and warns when multiple exist', async () => {
            fetchMock
                .mockResolvedValueOnce(versionResponse())
                .mockResolvedValueOnce(
                    jsonResponse({
                        connectedSynchronizers: [
                            { synchronizerId: 'sync-primary' },
                            { synchronizerId: 'sync-secondary' },
                        ],
                    })
                )

            const client = createLedgerClient()
            expect(await client.getSynchronizerId()).toBe('sync-primary')
            expect(await client.getSynchronizerId()).toBe('sync-primary')
            recorder.assertLogged({
                level: 'warning',
            })
            expect(fetchMock).toHaveBeenCalledTimes(2)
        })

        it('throws when no synchronizers are connected', async () => {
            fetchMock
                .mockResolvedValueOnce(versionResponse())
                .mockResolvedValueOnce(
                    jsonResponse({ connectedSynchronizers: [] })
                )

            await expect(
                createLedgerClient().getSynchronizerId()
            ).rejects.toThrow('No connected synchronizers found')
        })
    })

    describe('external party helpers', () => {
        it('generateTopology and allocateExternalParty return API responses', async () => {
            fetchMock
                .mockResolvedValueOnce(versionResponse())
                .mockResolvedValueOnce(
                    jsonResponse({ partyId: 'generated::namespace' })
                )
                .mockResolvedValueOnce(
                    jsonResponse({ partyId: 'external::namespace' })
                )

            const client = createLedgerClient()
            await expect(
                client.generateTopology(
                    'sync-1',
                    'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=',
                    'alice'
                )
            ).resolves.toEqual({ partyId: 'generated::namespace' })
            const generateRequest = fetchMock.mock.calls[1][0] as Request
            expect(
                JSON.parse(await generateRequest.clone().text()).publicKey
            ).toEqual({
                format: 'CRYPTO_KEY_FORMAT_DER_X509_SUBJECT_PUBLIC_KEY_INFO',
                keyData:
                    'MCowBQYDK2VwAyEAAAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=',
                keySpec: 'SIGNING_KEY_SPEC_EC_CURVE25519',
            })

            const onboardingTransactions = [{ hash: 'tx-hash' }] as never
            const multiHashSignatures = [{ format: 'signature' }] as never
            await expect(
                client.allocateExternalParty(
                    'sync-1',
                    onboardingTransactions,
                    multiHashSignatures
                )
            ).resolves.toEqual({ partyId: 'external::namespace' })
        })
    })

    describe('waitForParty', () => {
        it('resolves once the party appears without granting rights', async () => {
            fetchMock
                .mockResolvedValueOnce(versionResponse())
                .mockResolvedValueOnce(
                    jsonResponse({ message: 'not found' }, 404)
                )
                .mockResolvedValueOnce(
                    jsonResponse({
                        partyDetails: [{ party: 'alice::namespace' }],
                    })
                )

            await expect(
                createLedgerClient().waitForParty('alice::namespace', 5, 1)
            ).resolves.toBeUndefined()
            expect(fetchMock).toHaveBeenCalledTimes(3)
        })

        it('throws when the party never appears', async () => {
            fetchMock
                .mockResolvedValueOnce(versionResponse())
                .mockResolvedValueOnce(
                    jsonResponse({ message: 'not found' }, 404)
                )
                .mockResolvedValueOnce(
                    jsonResponse({ message: 'not found' }, 404)
                )

            await expect(
                createLedgerClient().waitForParty('alice::namespace', 2, 1)
            ).rejects.toThrow(
                'timed out waiting for new party to appear after 2 tries'
            )
        })
    })

    describe('waitForPartyAndGrantUserRights', () => {
        it('waits for party then grants rights', async () => {
            fetchMock
                .mockResolvedValueOnce(versionResponse())
                .mockResolvedValueOnce(
                    jsonResponse({ message: 'not found' }, 404)
                )
                .mockResolvedValueOnce(
                    jsonResponse({
                        partyDetails: [{ party: 'alice::namespace' }],
                    })
                )
                .mockResolvedValueOnce(
                    jsonResponse({
                        newlyGrantedRights: [{ kind: 'CanActAs' }],
                    })
                )

            await expect(
                createLedgerClient().waitForPartyAndGrantUserRights(
                    'alice',
                    'alice::namespace',
                    5,
                    1
                )
            ).resolves.toBeUndefined()
        })

        it('throws when party never appears', async () => {
            fetchMock
                .mockResolvedValueOnce(versionResponse())
                .mockResolvedValueOnce(
                    jsonResponse({ message: 'not found' }, 404)
                )
                .mockResolvedValueOnce(
                    jsonResponse({ message: 'not found' }, 404)
                )

            await expect(
                createLedgerClient().waitForPartyAndGrantUserRights(
                    'alice',
                    'alice::namespace',
                    2,
                    1
                )
            ).rejects.toThrow(
                'timed out waiting for new party to appear after 2 tries'
            )
        })
    })

    describe('retry wrappers', () => {
        it('retries get, post, and patch helpers', async () => {
            fetchMock
                .mockResolvedValueOnce(versionResponse())
                .mockResolvedValueOnce(
                    jsonResponse(grpcError('SEQUENCER_REQUEST_FAILED'), 503)
                )
                .mockResolvedValueOnce(
                    jsonResponse({
                        connectedSynchronizers: [{ synchronizerId: 'sync-1' }],
                    })
                )

            const client = createLedgerClient()
            await expect(
                client.getWithRetry('/v2/state/connected-synchronizers', {
                    retries: 2,
                    delayMs: 1,
                    cantonErrorKeys: [],
                })
            ).resolves.toMatchObject({
                connectedSynchronizers: [{ synchronizerId: 'sync-1' }],
            })

            fetchMock
                .mockResolvedValueOnce(
                    jsonResponse(grpcError('SEQUENCER_REQUEST_FAILED'), 503)
                )
                .mockResolvedValueOnce(
                    jsonResponse({
                        newlyGrantedRights: [{ kind: 'CanActAs' }],
                    })
                )
            await expect(
                client.postWithRetry(
                    '/v2/users/{user-id}/rights',
                    {
                        identityProviderId: '',
                        userId: 'alice',
                        rights: [],
                    },
                    { retries: 2, delayMs: 1, cantonErrorKeys: [] },
                    { path: { 'user-id': 'alice' } }
                )
            ).resolves.toMatchObject({ newlyGrantedRights: expect.any(Array) })

            fetchMock
                .mockResolvedValueOnce(
                    jsonResponse(grpcError('SEQUENCER_REQUEST_FAILED'), 503)
                )
                .mockResolvedValueOnce(jsonResponse({ user: { id: 'alice' } }))
            await expect(
                client.patchWithRetry(
                    '/v2/users/{user-id}',
                    {
                        user: {
                            id: 'alice',
                            identityProviderId: '',
                            isDeactivated: false,
                            primaryParty: 'alice::namespace',
                        },
                        updateMask: {
                            paths: ['primaryParty'],
                            unknownFields: { fields: [] as never },
                        },
                    },
                    { retries: 2, delayMs: 1, cantonErrorKeys: [] },
                    { path: { 'user-id': 'alice' } }
                )
            ).resolves.toMatchObject({ user: { id: 'alice' } })
        })

        it('postWithRetry rebuilds a lazy body on every attempt', async () => {
            fetchMock
                .mockResolvedValueOnce(
                    jsonResponse(grpcError('SEQUENCER_REQUEST_FAILED'), 503)
                )
                .mockResolvedValueOnce(
                    jsonResponse(grpcError('SEQUENCER_REQUEST_FAILED'), 503)
                )
                .mockResolvedValueOnce(
                    jsonResponse({
                        newlyGrantedRights: [{ kind: 'CanActAs' }],
                    })
                )

            let attempt = 0
            const buildBody = vi.fn(() => ({
                identityProviderId: `idp-${++attempt}`,
                userId: 'alice',
                rights: [],
            }))

            await expect(
                createLedgerClient().postWithRetry(
                    '/v2/users/{user-id}/rights',
                    buildBody,
                    { retries: 3, delayMs: 1, cantonErrorKeys: [] },
                    { path: { 'user-id': 'alice' } }
                )
            ).resolves.toMatchObject({ newlyGrantedRights: expect.any(Array) })

            expect(buildBody).toHaveBeenCalledTimes(3)
            const sentBodies = await Promise.all(
                fetchMock.mock.calls.map(async ([request]) =>
                    JSON.parse(await (request as Request).text())
                )
            )
            expect(sentBodies.map((b) => b.identityProviderId)).toEqual([
                'idp-1',
                'idp-2',
                'idp-3',
            ])
        })

        it('logs that an error matching no retryable key was not retried', async () => {
            const rejectedToken = {
                code: 'NA',
                cause: 'A security-sensitive error has been received',
                context: {},
                errorCategory: -1,
                grpcCodeValue: 16,
            }
            fetchMock
                .mockResolvedValueOnce(versionResponse())
                .mockResolvedValueOnce(jsonResponse(rejectedToken, 401))

            await expect(
                createLedgerClient().getWithRetry(
                    '/v2/users/{user-id}/rights',
                    undefined,
                    { path: { 'user-id': 'alice' } }
                )
            ).rejects.toEqual(rejectedToken)

            expect(fetchMock).toHaveBeenCalledTimes(2)
            recorder.assertLogged({
                level: 'warning',
                rawMessage: '{request} failed and was not retried: {error}',
                properties: {
                    request: 'GET /v2/users/{user-id}/rights',
                    attempts: 1,
                },
            })
        })

        it('logs how often a retried request was tried', async () => {
            fetchMock
                .mockResolvedValueOnce(versionResponse())
                .mockResolvedValueOnce(
                    jsonResponse(grpcError('SEQUENCER_REQUEST_FAILED'), 503)
                )
                .mockResolvedValueOnce(
                    jsonResponse(grpcError('SEQUENCER_REQUEST_FAILED'), 503)
                )

            await expect(
                createLedgerClient().getWithRetry(
                    '/v2/state/connected-synchronizers',
                    { retries: 2, delayMs: 1, cantonErrorKeys: [] }
                )
            ).rejects.toMatchObject({ message: 'SEQUENCER_REQUEST_FAILED' })

            recorder.assertLogged({
                level: 'warning',
                rawMessage:
                    '{request} failed after {attempts} attempts: {error}',
                properties: {
                    request: 'GET /v2/state/connected-synchronizers',
                    attempts: 2,
                },
            })
        })
    })

    describe('is valid get endpoint', () => {
        it('should return true if endpoint is in get endpoint set', () => {
            expect(isValidGetEndpoint('/v2/state/ledger-end')).toBe(true)
        })

        it('should return false if not in the get endpoint set', () => {
            expect(isValidGetEndpoint('/v4/state/ledger-end')).toBe(false)
        })
    })

    describe('is valid post endpoint', () => {
        it('should return true if endpoint is in post endpoint set', () => {
            expect(isValidPostEndpoint('/v2/commands/submit-and-wait')).toBe(
                true
            )
        })

        it('should return false if not in the post endpoint set', () => {
            expect(isValidPostEndpoint('/v2/state/ledger-end')).toBe(false)
        })
    })
})
