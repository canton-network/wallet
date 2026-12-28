// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

// Runs the driver over a stand-in for Privy that holds a real Ed25519 key, so
// hashes and signatures are checked for real.

import { generateKeyPairSync, sign, verify } from 'node:crypto'

import {
    CryptoKeyFormat,
    PreparedTransaction,
    SigningKeySpec,
    SigningKeyUsage,
    SigningPublicKey,
    UntypedVersionedMessage,
    v30_topology,
    v31_topology,
} from '@canton-network/core-ledger-proto'
import {
    isRpcError,
    type Methods,
    PartyMode,
    SigningProvider,
} from '@canton-network/core-signing-lib'
import {
    fingerprint,
    toSpkiPublicKey,
} from '@canton-network/core-signing-scheme'
import {
    connection,
    migrator,
    StoreSql,
} from '@canton-network/core-signing-store-sql'
import {
    computePreparedTransactionHash,
    computeTopologyMultiHash,
    type HashingScheme,
} from '@canton-network/core-tx-hashing'
import type { PrivyNodeClient } from '@fairmint/canton-privy-sdk/privy-node'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import PrivySigningDriver, { type PrivyConfig } from './index.ts'

type CreateInput = {
    external_id: string
    display_name: string
    policy_ids: string[]
}

const POLICY_ID = 'policy-1'
const PARTICIPANT_ID = `participant1::1220${'ab'.repeat(32)}`

const p256 = generateKeyPairSync('ec', { namedCurve: 'P-256' })
const authorizationKey = p256.privateKey
    .export({ type: 'pkcs8', format: 'der' })
    .toString('base64')
const authorizationPublicKey = p256.publicKey
    .export({ type: 'spki', format: 'der' })
    .toString('base64')

/** Privy with one key: every wallet it creates holds that key */
async function fakePrivy() {
    const key = generateKeyPairSync('ed25519')
    const rawKey = key.publicKey
        .export({ type: 'spki', format: 'der' })
        .subarray(-32)
    const publicKey = rawKey.toString('base64')
    const address = await fingerprint(publicKey)
    const wallets: Array<Record<string, unknown> & { id: string }> = []

    const rawSign = vi.fn(
        async (_id: string, input: { params: { hash: string } }) => ({
            encoding: 'hex',
            signature: sign(
                null,
                Buffer.from(input.params.hash.replace(/^0x/, ''), 'hex'),
                key.privateKey
            ).toString('hex'),
        })
    )
    const create = vi.fn(async (input: CreateInput) => {
        const wallet = {
            id: `wallet-${wallets.length + 1}`,
            address,
            chain_type: 'canton',
            // Privy prefixes Canton public keys with a zero byte
            public_key: `00${rawKey.toString('hex')}`,
            external_id: input.external_id,
            display_name: input.display_name,
            policy_ids: input.policy_ids,
            owner_id: 'quorum-1',
            additional_signers: [],
        }
        wallets.push(wallet)
        return wallet
    })
    const client = {
        wallets: () => ({
            create,
            rawSign,
            get: async (id: string) => wallets.find((w) => w.id === id),
            list: async (query: { external_id?: string }) => ({
                data: wallets.filter(
                    (w) =>
                        query.external_id === undefined ||
                        w.external_id === query.external_id
                ),
                next_cursor: null,
            }),
        }),
        keyQuorums: () => ({
            get: async (id: string) => ({
                id,
                authorization_keys: [{ public_key: authorizationPublicKey }],
                authorization_threshold: 1,
                user_ids: null,
            }),
        }),
        intents: () => ({}),
    } as unknown as PrivyNodeClient

    return {
        client,
        create,
        rawSign,
        publicKey,
        verifyKey: key.publicKey,
        partyId: `alice::${address}`,
    }
}

/** A prepared transaction that creates one contract signed by `partyId` */
async function prepare(
    partyId: string,
    scheme: HashingScheme = 'HASHING_SCHEME_VERSION_V3'
) {
    const templateId = {
        packageId: 'ab'.repeat(32),
        moduleName: 'Test',
        entityName: 'Note',
    }
    const bytes = PreparedTransaction.toBinary(
        PreparedTransaction.create({
            transaction: {
                version: '2.1',
                roots: ['0'],
                nodes: [
                    {
                        nodeId: '0',
                        versionedNode: {
                            oneofKind: 'v1',
                            v1: {
                                nodeType: {
                                    oneofKind: 'create',
                                    create: {
                                        lfVersion: '2.1',
                                        contractId: `00${'cd'.repeat(33)}`,
                                        packageName: 'test',
                                        templateId,
                                        argument: {
                                            sum: {
                                                oneofKind: 'party',
                                                party: partyId,
                                            },
                                        },
                                        signatories: [partyId],
                                        stakeholders: [partyId],
                                    },
                                },
                            },
                        },
                    },
                ],
                nodeSeeds: [{ nodeId: 0, seed: new Uint8Array(32).fill(1) }],
            },
            metadata: {
                submitterInfo: { actAs: [partyId], commandId: 'command-1' },
                synchronizerId: `sync::1220${'ef'.repeat(32)}`,
                transactionUuid: '53a00b41-b390-4313-80eb-f3ae2f7112e1',
                preparationTime: BigInt(Date.now()) * 1_000n,
                inputContracts: [],
            },
        })
    )
    const hash = await computePreparedTransactionHash(bytes, scheme)
    return {
        tx: Buffer.from(bytes).toString('base64'),
        txHash: Buffer.from(hash).toString('base64'),
    }
}

/** The topology that onboards `partyId`, as the Wallet Gateway passes it on */
async function prepareTopology(
    partyId: string,
    publicKey: string,
    participantUid = PARTICIPANT_ID
) {
    const data = v31_topology.TopologyTransaction.toBinary({
        operation: v30_topology.Enums_TopologyChangeOp.ADD_REPLACE,
        serial: 1,
        mapping: {
            mapping: {
                oneofKind: 'partyToParticipant',
                partyToParticipant: {
                    party: partyId,
                    threshold: 1,
                    participants: [
                        {
                            participantUid,
                            permission:
                                v30_topology.Enums_ParticipantPermission
                                    .CONFIRMATION,
                            state: v31_topology
                                .PartyToParticipant_HostingParticipant_HostingState
                                .ACTIVE,
                        },
                    ],
                    partySigningKeys: {
                        keys: [
                            SigningPublicKey.create({
                                format: CryptoKeyFormat.DER_X509_SUBJECT_PUBLIC_KEY_INFO,
                                publicKey: Buffer.from(
                                    toSpkiPublicKey(publicKey),
                                    'base64'
                                ),
                                usage: [
                                    SigningKeyUsage.NAMESPACE,
                                    SigningKeyUsage.PROOF_OF_OWNERSHIP,
                                    SigningKeyUsage.PROTOCOL,
                                ],
                                keySpec: SigningKeySpec.EC_CURVE25519,
                            }),
                        ],
                        threshold: 1,
                    },
                },
            },
        },
    })
    const transactions = [
        Buffer.from(
            UntypedVersionedMessage.toBinary({
                wrapper: { oneofKind: 'data', data },
                version: 31,
            })
        ).toString('base64'),
    ]
    return {
        tx: Buffer.from(JSON.stringify(transactions)).toString('base64'),
        txHash: await computeTopologyMultiHash(transactions),
        extraParams: { txPurpose: 'topology' },
    }
}

function assertNotRpcError<T>(
    value: T
): asserts value is Exclude<T, { error: string }> {
    if (isRpcError(value)) {
        throw new Error(`${value.error}: ${value.error_description}`)
    }
}

describe('PrivySigningDriver', () => {
    let privy: Awaited<ReturnType<typeof fakePrivy>>
    let store: StoreSql
    let alice: Methods

    const driver = (overrides: Partial<PrivyConfig> = {}) =>
        new PrivySigningDriver(
            {
                appId: 'app-id',
                appSecret: 'app-secret',
                authorizationKey,
                participantId: PARTICIPANT_ID,
                privyPolicyIds: [POLICY_ID],
                ...overrides,
            },
            store,
            privy.client
        )

    const expectSignature = (txHash: string, signature = '') =>
        expect(
            verify(
                null,
                Buffer.from(txHash, 'base64'),
                privy.verifyKey,
                Buffer.from(signature, 'base64')
            )
        ).toBe(true)

    beforeEach(async () => {
        const db = connection({ connection: { type: 'memory' } })
        await migrator(db).up()
        store = new StoreSql(db)
        privy = await fakePrivy()
        alice = driver().controller({ sub: 'alice' })
        assertNotRpcError(await alice.createKey({ name: 'main' }))
    })

    test('is an external-party driver that needs the user', () => {
        expect(driver()).toMatchObject({
            partyMode: PartyMode.EXTERNAL,
            signingProvider: SigningProvider.PRIVY,
            requiredClaims: ['sub'],
        })
    })

    test.each([
        ['participantId', { participantId: 'participant1::1220abcd' }],
        ['authorization key', { authorizationKey: 'not-a-key' }],
        ['privyPolicyIds', { privyPolicyIds: [] }],
    ])('refuses a malformed %s when built', (name, overrides) => {
        expect(() => driver(overrides)).toThrow(name)
    })

    test('creates a canton key with the policies, without naming the user to Privy', async () => {
        expect(await alice.getKeys()).toEqual({
            keys: [
                { id: 'wallet-1', name: 'main', publicKey: privy.publicKey },
            ],
        })
        expect(privy.create).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                chain_type: 'canton',
                policy_ids: [POLICY_ID],
            })
        )
        expect(JSON.stringify(privy.create.mock.calls)).not.toContain('alice')
    })

    test('returns the same key for the same name, and lists it for its user only', async () => {
        expect(await alice.createKey({ name: 'main' })).toMatchObject({
            id: 'wallet-1',
        })
        expect(privy.create).toHaveBeenCalledOnce()
        expect(await driver().controller({ sub: 'bob' }).getKeys()).toEqual({
            keys: [],
        })
    })

    test.each<[string, HashingScheme, (key: string) => string]>([
        ['V3 transaction', 'HASHING_SCHEME_VERSION_V3', (key) => key],
        ['V2 transaction', 'HASHING_SCHEME_VERSION_V2', (key) => key],
        [
            'transaction for an SPKI public key',
            'HASHING_SCHEME_VERSION_V3',
            toSpkiPublicKey,
        ],
    ])('signs a %s', async (_name, scheme, format) => {
        const prepared = await prepare(privy.partyId, scheme)

        const signed = await alice.signTransaction({
            ...prepared,
            keyIdentifier: { publicKey: format(privy.publicKey) },
        })

        assertNotRpcError(signed)
        expect(signed).toMatchObject({
            status: 'signed',
            publicKey: privy.publicKey,
        })
        expectSignature(prepared.txHash, signed.signature)
    })

    test("signs the topology of the key's party on the configured participant", async () => {
        const topology = await prepareTopology(privy.partyId, privy.publicKey)

        const signed = await alice.signTransaction({
            ...topology,
            keyIdentifier: { publicKey: privy.publicKey },
        })

        assertNotRpcError(signed)
        expectSignature(topology.txHash, signed.signature)
    })

    test('finds a signed transaction after a restart, for its user only', async () => {
        const signed = await alice.signTransaction({
            ...(await prepare(privy.partyId)),
            keyIdentifier: { publicKey: privy.publicKey },
            internalTxId: 'tx-1',
        })
        const restarted = driver()
        const again = restarted.controller({ sub: 'alice' })
        const bob = restarted.controller({ sub: 'bob' })
        const byKey = { publicKeys: [toSpkiPublicKey(privy.publicKey)] }

        expect(signed).toMatchObject({ txId: 'tx-1', status: 'signed' })
        expect(await again.getTransaction({ txId: 'tx-1' })).toEqual(signed)
        expect(await again.getTransactions({ txIds: ['tx-1'] })).toEqual({
            transactions: [signed],
        })
        expect(await again.getTransactions(byKey)).toEqual({
            transactions: [signed],
        })
        expect(await again.subscribeTransactions({ txIds: ['tx-1'] })).toEqual(
            signed
        )

        expect(await bob.getTransaction({ txId: 'tx-1' })).toMatchObject({
            error: 'transaction_not_found',
        })
        expect(await bob.getTransactions(byKey)).toEqual({ transactions: [] })
        expect(
            await bob.subscribeTransactions({ txIds: ['tx-1'] })
        ).toMatchObject({ txId: 'tx-1', status: 'failed' })
    })

    test.each([{}, { publicKeys: ['not-a-key'] }])(
        'refuses to list the transactions of %j',
        async (params) => {
            expect(await alice.getTransactions(params)).toMatchObject({
                error: 'bad_arguments',
            })
        }
    )

    describe('refuses to sign', () => {
        const other = `1220${'cd'.repeat(32)}`

        test.each([
            [
                'a hash that is not the hash of the transaction',
                'HASH_MISMATCH',
                async () => ({
                    ...(await prepare(privy.partyId)),
                    txHash: Buffer.alloc(32, 1).toString('base64'),
                }),
            ],
            [
                'a hash that is not the hash of the topology',
                'HASH_MISMATCH',
                async () => ({
                    ...(await prepareTopology(privy.partyId, privy.publicKey)),
                    txHash: Buffer.concat([
                        Buffer.from([0x12, 0x20]),
                        Buffer.alloc(32, 1),
                    ]).toString('base64'),
                }),
            ],
            [
                "a transaction of a party that is not the key's",
                'SIGNER_PARTY_MISMATCH',
                () => prepare(`bob::${other}`),
            ],
            [
                'a topology on another participant',
                'HASH_MISMATCH',
                () =>
                    prepareTopology(
                        privy.partyId,
                        privy.publicKey,
                        `participant2::${other}`
                    ),
            ],
        ])('%s', async (_name, error, request) => {
            const result = await alice.signTransaction({
                ...(await request()),
                keyIdentifier: { publicKey: privy.publicKey },
            })

            expect(result).toMatchObject({ error })
            expect(privy.rawSign).not.toHaveBeenCalled()
        })

        // The SDK alone reads `did:privy:alice` and `alice` as one user
        test.each(['bob', 'did:privy:alice'])(
            "with alice's key for %s",
            async (sub) => {
                const result = await driver()
                    .controller({ sub })
                    .signTransaction({
                        ...(await prepare(privy.partyId)),
                        keyIdentifier: { publicKey: privy.publicKey },
                    })

                expect(result).toMatchObject({ error: 'NO_CANTON_WALLET' })
                expect(privy.rawSign).not.toHaveBeenCalled()
            }
        )

        test('a message', async () => {
            expect(
                await alice.signMessage({
                    message: 'hello',
                    keyIdentifier: { publicKey: privy.publicKey },
                })
            ).toMatchObject({ error: 'not_allowed' })
            expect(privy.rawSign).not.toHaveBeenCalled()
        })
    })

    test('answers a Privy failure with an error that leaks nothing', async () => {
        privy.create.mockRejectedValueOnce(
            new Error('response body with app-secret')
        )

        const result = await alice.createKey({ name: 'second' })

        expect(isRpcError(result)).toBe(true)
        expect(JSON.stringify(result)).not.toContain('app-secret')
    })

    test('reports its configuration without the secrets', async () => {
        expect(await alice.getConfiguration()).toEqual({
            signingProvider: 'privy',
            partyMode: 'external',
            participantId: PARTICIPANT_ID,
            policyId: 'wallet-gateway',
        })
    })
})
