// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { Idp } from '@canton-network/core-wallet-auth'

import type { Network } from './config/schema.ts'

export enum AddressType {
    PaperAddress = 'PaperAddress',
    CCSPAddress = 'CCSPAddress',
}

export type PartyId = string

export interface SigningDriver {
    signingDriverId: string
}

export interface SigningProvider {
    signingProviderId: string
    privateKey?: string
    addressType: AddressType
}

export interface WalletFilter {
    networkIds?: string[]
    signingProviderIds?: string[]
}

export type CurrentNetworkWalletFilter = Omit<WalletFilter, 'networkIds'>

export enum PartyLevelRight {
    CanActAs = 'CanActAs',
    CanReadAs = 'CanReadAs',
    CanExecuteAs = 'CanExecuteAs',
}

export enum UserLevelRight {
    CanReadAsAnyParty = 'CanReadAsAnyParty',
    CanExecuteAsAnyParty = 'CanExecuteAsAnyParty',
}

export type WalletStatus = 'initialized' | 'allocated' | 'removed'

export interface Wallet {
    primary: boolean
    status: WalletStatus
    partyId: PartyId
    hint: string
    publicKey: string
    namespace: string
    networkId: string
    signingProviderId: string
    externalTxId?: string
    topologyTransactions?: string
    disabled?: boolean
    reason?: string
    isAuthParty?: boolean
    rights: PartyLevelRight[]
    userId: string
    // hosted: [network]
}

export type WalletUniqueConstraint = Pick<
    Wallet,
    'networkId' | 'partyId' | 'userId'
>

export type UpdateWallet =
    // Required items
    Pick<Wallet, 'partyId'> &
        // Optional items
        Partial<
            Pick<
                Wallet,
                | 'networkId'
                | 'status'
                | 'externalTxId'
                | 'topologyTransactions'
                | 'disabled'
                | 'reason'
                | 'primary'
                | 'rights'
                | 'signingProviderId'
                | 'publicKey'
                | 'namespace'
                | 'isAuthParty'
            >
        >

// Session management

export interface Session {
    id: string
    origin: string
    network: string
    /**
     * SHA-256 digest of the access token (see hashAccessToken). Stores keep
     * and return only this digest, so a session read back from a store can't
     * be used as a credential.
     * Absent only while self-issued onboarding is in progress.
     */
    accessTokenHash?: string
    userId?: string
}

/**
 * What setSession takes: the raw token, which the store hashes.
 * accessTokenHash is forbidden so a session read back from a store can't be
 * passed in and hashed twice. userId is set by the store from the
 * authenticated context.
 */
export type NewSession = Omit<Session, 'accessTokenHash' | 'userId'> & {
    accessToken?: string
    accessTokenHash?: never
}

export interface Transaction {
    id: string
    status: 'pending' | 'signed' | 'executed' | 'failed' | 'awaiting-signature'
    commandId: string
    preparedTransaction: string
    preparedTransactionHash: string
    payload?: unknown
    origin: string | null
    createdAt?: Date
    signedAt?: Date
    externalTxId?: string
    userId?: string
    networkId?: string
    failureReason?: string
}

export interface TransactionStatusUpdate {
    payload?: unknown
    signedAt?: Date
    externalTxId?: string
    failureReason?: string
}

export interface ListTransactionsOptions {
    cursor?: string
    limit?: number
}

export type MessageRawKind = 'regular' | 'self-issued-token'

export interface MessageRaw {
    id: string
    kind: MessageRawKind
    status: 'pending' | 'awaiting-signature' | 'signed' | 'failed'
    userId: string
    partyId: PartyId
    publicKey: string
    message: string
    origin: string | null
    createdAt: Date
    signedAt?: Date
    signature?: string
    externalTxId?: string
    failureReason?: string
}

export interface MessageRawStatusUpdate {
    signedAt?: Date
    /** null clears the stored signature. */
    signature?: string | null
    externalTxId?: string
    failureReason?: string
}

// API keys
export interface ApiKey {
    id: string
    name: string
    digest: string
    createdAt: Date
    lastUsedAt?: Date | undefined
    userId: string
    email: string | null
    networkId: string
}

// Store interface for managing wallets, sessions, networks, and transactions

export interface Store {
    // Wallet methods
    getWallets(filter?: CurrentNetworkWalletFilter): Promise<Array<Wallet>>
    getWallet(partyId: PartyId): Promise<Wallet | null>
    /**
     * Looks up a wallet for self-issued JWT verification, before there is a session.
     * Resolves exactly one `self_issued` network whose audience is in `audiences`,
     * then the wallet by userId, partyId, and that networkId.
     * Throws if more than one self-issued network matches.
     */
    getWalletByJwt(
        userId: string,
        partyId: PartyId,
        audiences: string[]
    ): Promise<Wallet | undefined>
    getAllWallets(filter?: WalletFilter): Promise<Array<Wallet>>
    getPrimaryWallet(): Promise<Wallet | undefined>
    setPrimaryWallet(partyId: PartyId): Promise<void>
    /** Sets isAuthParty true for selected wallet and sets to false for others. Null sets to false for all wallets */
    setAuthPartyWallet(partyId: PartyId | null): Promise<void>
    addWallet(wallet: Wallet): Promise<void>
    updateWallet(params: UpdateWallet): Promise<void>
    removeWallet(partyId: PartyId): Promise<void>
    getUserRights(networkId?: string): Promise<Array<UserLevelRight>>
    setUserRights(
        networkId: string,
        rights: Array<UserLevelRight>
    ): Promise<void>

    // Session methods
    /**
     * getSession is keyed by the accessToken, which is unique per session. It retrieves the session associated with the provided accessToken.
     * @param accessToken The raw access token associated with the session to retrieve; the store hashes it before the lookup.
     * @returns A Promise that resolves to the Session object if found, or undefined if no session exists for the given accessToken.
     */
    getSession(accessToken: string): Promise<Session | undefined>

    /**
     * listSessions retrieves all active sessions for the authenticated user.
     * @returns A Promise that resolves to an array of Session objects representing the active sessions.
     */
    listSessions(): Promise<Array<Session>>

    setSession(session: NewSession): Promise<void>

    /**
     * removeSession is keyed by the accessToken, which is unique per session. It removes the session associated with the provided accessToken.
     * @param accessToken The access token associated with the session to remove.
     * @returns A Promise that resolves when the session has been removed.
     */
    removeSession(accessToken: string): Promise<void>

    /**
     * Looks up a tokenless self-issued login session by id without scoping
     * to the authenticated user, because the session is what identifies the user.
     * Returns undefined once the session has been upgraded with an access token.
     */
    getSelfIssuedLoginSession(sessionId: string): Promise<Session | undefined>

    /** Deletes a tokenless self-issued login session. */
    removeSelfIssuedLoginSession(sessionId: string): Promise<void>

    /**
     * Sets the access token on the authenticated user's tokenless self-issued login session,
     * keeping its id, and removes the user's other sessions for the same origin.
     * In the same write it deletes the signed message the token was built from,
     * so the raw token isn't left behind.
     */
    upgradeSelfIssuedLoginSession(
        sessionId: string,
        accessToken: string,
        signedMessageId: string
    ): Promise<Session>

    // IDP methods
    getIdp(idpId: string): Promise<Idp>
    listIdps(): Promise<Array<Idp>>
    updateIdp(idp: Idp): Promise<void>
    addIdp(idp: Idp): Promise<void>
    removeIdp(idpId: string): Promise<void>

    // Network methods
    getNetwork(networkId: string): Promise<Network>
    getCurrentNetwork(): Promise<Network>
    /**
     * Looks up a self_signed network without scoping to the authenticated user,
     * because this runs during token verification, before there is one.
     * Returns undefined for unknown networks and for networks using any other
     * auth method.
     */
    getNetworkForTokenVerification(
        networkId: string
    ): Promise<Network | undefined>
    listNetworks(): Promise<Array<Network>>
    updateNetwork(network: Network): Promise<void>
    addNetwork(network: Network): Promise<void>
    removeNetwork(networkId: string): Promise<void>

    // Transaction methods
    setTransaction(tx: Transaction): Promise<void>
    setTransactionSigned(
        transactionId: string,
        signedAt: Date,
        externalTxId?: string,
        opts?: { expectedStatus: Transaction['status'] }
    ): Promise<boolean>
    setTransactionStatus(
        transactionId: string,
        status: Transaction['status'],
        updates?: TransactionStatusUpdate,
        opts?: { expectedStatus: Transaction['status'] }
    ): Promise<boolean>
    getTransaction(transactionId: string): Promise<Transaction | undefined>
    getLatestTransactionByCommandId(
        commandId: string
    ): Promise<Transaction | undefined>
    listTransactions(
        options?: ListTransactionsOptions
    ): Promise<{ transactions: Array<Transaction>; nextCursor: string | null }>
    listAllPendingTransactions(): Promise<Array<Transaction>>
    removeTransaction(transactionId: string): Promise<void>
    transactionsCount(): Promise<number>

    // Message signing request methods
    setMessageRaw(message: MessageRaw): Promise<void>
    setMessageRawStatus(
        messageId: string,
        status: MessageRaw['status'],
        updates?: MessageRawStatusUpdate
    ): Promise<void>
    getMessageRaw(messageId: string): Promise<MessageRaw | undefined>
    listMessageRaws(kind: MessageRawKind): Promise<Array<MessageRaw>>
    removeMessageRaw(messageId: string): Promise<void>

    // API Key methods
    addApiKey(apiKey: ApiKey): Promise<void>
    listApiKeys(): Promise<Array<ApiKey>>
    getApiKey(digest: string): Promise<ApiKey | undefined>
    removeApiKey(apiKeyId: string): Promise<void>

    // Clear-signing descriptors. One row per kind and binding key, so the descriptors for several
    // payload kinds share one list.
    listClearSigningDescriptors(
        kind?: string
    ): Promise<Array<ClearSigningDescriptor>>
    setClearSigningDescriptor(descriptor: ClearSigningDescriptor): Promise<void>
    removeClearSigningDescriptor(key: ClearSigningDescriptorKey): Promise<void>
}

/**
 * What a stored clear-signing descriptor is bound to: the payload kind it applies to, and the
 * binding key its describer names. For `canton-prepared-transaction` that is
 * `packageId:moduleName:entityName`, so the same module and entity can be stored again when the
 * package id differs.
 */
export interface ClearSigningDescriptorKey {
    kind: string
    bindingKey: string
}

/** A clear-signing descriptor document stored for one kind and binding key. */
export interface ClearSigningDescriptor extends ClearSigningDescriptorKey {
    /** The descriptor JSON text, exactly as it was uploaded. */
    descriptor: string
}
