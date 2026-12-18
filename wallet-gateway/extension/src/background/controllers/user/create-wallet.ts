// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

// TODO(#2498): temporary wallet-kernel party creation. Replace with the
// HD-wallet allocator (#2164, #2401, #2406) and delete this file.

import type { LedgerClient } from '@canton-network/core-ledger-client'
import {
    isRpcError,
    SigningProvider,
    type SigningDriverInterface,
} from '@canton-network/core-signing-lib'
import {
    cantonSigningSpecs,
    fingerprint,
    signingAlgorithmOf,
} from '@canton-network/core-signing-scheme'
import type { AuthContext } from '@canton-network/core-wallet-auth'
import { getSigningController } from '@canton-network/core-wallet-services'
import {
    PartyLevelRight,
    type Store,
    type Wallet,
} from '@canton-network/core-wallet-store'

function signingError(operation: string, description: string): Error {
    return new Error(`Signing driver failed to ${operation}: ${description}`)
}

/** Rejects with `VaultLockedError` if the vault has locked since `store` was loaded. */
async function assertStoreOpen(store: Store): Promise<void> {
    await store.listNetworks()
}

// TODO: Combine with PartyAllocationService once its external-party allocation logic is extracted
export async function createKernelWallet({
    authContext,
    keyName,
    ledgerClient,
    networkId,
    partyHint,
    primary,
    signingDriver,
    store,
    synchronizerId,
}: {
    authContext: AuthContext
    keyName?: string
    ledgerClient: LedgerClient
    networkId: string
    partyHint: string
    primary: boolean
    signingDriver: SigningDriverInterface
    store: Store
    synchronizerId?: string
}): Promise<Wallet> {
    const driver = getSigningController(signingDriver, authContext)
    const key = await driver.createKey({
        name: keyName ?? partyHint,
        signingAlgorithm: 'ed25519',
    })
    if (isRpcError(key)) {
        throw signingError('create key', key.error_description)
    }
    if (!key.publicKey) {
        throw new Error('Signing driver returned no public key')
    }

    // throws for an unsupported key before anything is signed
    const { signatureFormat, signingAlgorithmSpec } =
        cantonSigningSpecs[signingAlgorithmOf(key.publicKey)]
    const resolvedSynchronizerId =
        synchronizerId ?? (await ledgerClient.getSynchronizerId())
    const namespace = await fingerprint(key.publicKey)
    const topology = await ledgerClient.generateTopology(
        resolvedSynchronizerId,
        key.publicKey,
        partyHint
    )
    if (!topology.multiHash) {
        throw new Error('Ledger returned no topology hash')
    }
    if (!topology.topologyTransactions?.length) {
        throw new Error('Ledger returned no topology transactions')
    }

    // Lock checkpoint. Steps already started still finish.
    await assertStoreOpen(store)
    const signed = await driver.signTransaction({
        tx: '',
        txHash: topology.multiHash,
        keyIdentifier: { publicKey: key.publicKey },
    })
    if (isRpcError(signed)) {
        throw signingError(
            'sign topology transaction',
            signed.error_description
        )
    }
    if (!signed.signature) {
        throw new Error('Signing driver returned no signature')
    }

    // Last checkpoint: allocation can't be undone.
    await assertStoreOpen(store)
    const allocatedParty = await ledgerClient.allocateExternalParty(
        resolvedSynchronizerId,
        topology.topologyTransactions.map((transaction) => ({ transaction })),
        [
            {
                format: signatureFormat,
                signature: signed.signature,
                signedBy: namespace,
                signingAlgorithmSpec,
            },
        ]
    )
    await ledgerClient.waitForPartyAndGrantUserRights(
        authContext.userId,
        allocatedParty.partyId
    )

    const wallet: Wallet = {
        partyId: allocatedParty.partyId,
        hint: partyHint,
        namespace,
        signingProviderId: SigningProvider.WALLET_KERNEL,
        networkId,
        status: 'allocated',
        primary,
        publicKey: key.publicKey,
        externalTxId: '',
        topologyTransactions: '',
        rights: [PartyLevelRight.CanActAs],
        userId: authContext.userId,
    }
    await store.addWallet(wallet)

    return wallet
}
