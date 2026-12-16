// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type {
    DappLedgerApiCallParams,
    PrepareExecuteAndWaitResult,
    PrepareExecuteParams,
    SignMessageParams,
    SignMessageResult,
} from '@canton-network/dapp-sdk'
import { useCallback } from 'react'

import type { DappSdk } from './types.ts'
import { useAsyncAction, type AsyncAction } from './useAsyncAction.ts'
import { useDappSdk } from './useDappSdk.ts'

/**
 * Asks the wallet to sign and submit commands. Resolves once the wallet
 * accepts the request; follow the transaction with `useTxChanged`.
 */
export function usePrepareExecute(): AsyncAction<PrepareExecuteParams, null> {
    const sdk = useDappSdk()
    return useAsyncAction(
        useCallback(
            (params: PrepareExecuteParams) => sdk.prepareExecute(params),
            [sdk]
        )
    )
}

/**
 * Asks the wallet to sign and submit commands. Resolves once the
 * transaction executes, and rejects with the wallet's `JsonRpcError` if
 * the user declines it or it fails.
 */
export function usePrepareExecuteAndWait(): AsyncAction<
    PrepareExecuteParams,
    PrepareExecuteAndWaitResult
> {
    const sdk = useDappSdk()
    return useAsyncAction(
        useCallback(
            (params: PrepareExecuteParams) => sdk.prepareExecuteAndWait(params),
            [sdk]
        )
    )
}

/**
 * Asks the wallet to sign a message. Rejects with the wallet's
 * `JsonRpcError` if the user declines.
 */
export function useSignMessage(): AsyncAction<
    SignMessageParams,
    SignMessageResult
> {
    const sdk = useDappSdk()
    return useAsyncAction(
        useCallback(
            (params: SignMessageParams) => sdk.signMessage(params),
            [sdk]
        )
    )
}

export interface LedgerApiAction extends Omit<
    AsyncAction<DappLedgerApiCallParams, unknown>,
    'mutateAsync'
> {
    /**
     * Calls the Ledger API through the wallet. Like `DappSDK.ledgerApi`,
     * the result is typed by the `resource` and `requestMethod` of
     * `params`.
     */
    mutateAsync: DappSdk['ledgerApi']
}

/** Calls the Ledger API through the wallet. */
export function useLedgerApi(): LedgerApiAction {
    const sdk = useDappSdk()
    const action = useAsyncAction(
        useCallback(
            (params: DappLedgerApiCallParams): Promise<unknown> =>
                sdk.ledgerApi(params),
            [sdk]
        )
    )
    // The same function, with the SDK's per-endpoint overloads
    return action as unknown as LedgerApiAction
}
