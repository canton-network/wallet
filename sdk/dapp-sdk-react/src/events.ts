// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type {
    AccountsChangedEvent,
    StatusEvent,
    TxChangedEvent,
    dappAPI,
} from '@canton-network/dapp-sdk'
import { useEffect, useRef } from 'react'

import type { DappSdk } from './types.ts'
import { useDappSdk } from './useDappSdk.ts'

type Subscribe<T> = (sdk: DappSdk, listener: (event: T) => void) => () => void

/**
 * Calls the latest `listener` on every event. Changing `listener` doesn't
 * subscribe again, so an inline function is fine.
 */
function useSdkEvent<T>(subscribe: Subscribe<T>, listener: (event: T) => void) {
    const sdk = useDappSdk()
    const latest = useRef(listener)
    useEffect(() => {
        latest.current = listener
    })
    useEffect(
        () => subscribe(sdk, (event) => latest.current(event)),
        [sdk, subscribe]
    )
}

const statusChanged: Subscribe<StatusEvent> = (sdk, listener) => {
    void sdk.onStatusChanged(listener)
    return () => void sdk.removeOnStatusChanged(listener)
}

const accountsChanged: Subscribe<AccountsChangedEvent> = (sdk, listener) => {
    void sdk.onAccountsChanged(listener)
    return () => void sdk.removeOnAccountsChanged(listener)
}

const connected: Subscribe<StatusEvent> = (sdk, listener) => {
    void sdk.onConnected(listener)
    return () => void sdk.removeOnConnected(listener)
}

const txChanged: Subscribe<TxChangedEvent> = (sdk, listener) => {
    void sdk.onTxChanged(listener)
    return () => void sdk.removeOnTxChanged(listener)
}

const messageSignature: Subscribe<dappAPI.MessageSignatureEvent> = (
    sdk,
    listener
) => {
    void sdk.onMessageSignature(listener)
    return () => void sdk.removeOnMessageSignature(listener)
}

/** Calls `listener` when the wallet's status changes, including when a session ends. */
export function useStatusChanged(listener: (event: StatusEvent) => void) {
    useSdkEvent(statusChanged, listener)
}

/** Calls `listener` when the session's accounts change. */
export function useAccountsChanged(
    listener: (event: AccountsChangedEvent) => void
) {
    useSdkEvent(accountsChanged, listener)
}

/** Calls `listener` when the wallet reports a new connection. */
export function useConnected(listener: (event: StatusEvent) => void) {
    useSdkEvent(connected, listener)
}

/** Calls `listener` when a transaction is pending, signed, executed or failed. */
export function useTxChanged(listener: (event: TxChangedEvent) => void) {
    useSdkEvent(txChanged, listener)
}

/** Calls `listener` when a message signature request changes. */
export function useMessageSignature(
    listener: (event: dappAPI.MessageSignatureEvent) => void
) {
    useSdkEvent(messageSignature, listener)
}
