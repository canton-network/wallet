// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    type TestProvider,
    UserInteractionWrapper,
    WindowEventWrapper,
    WebhookWrapper,
    type InteractionHandler,
    abortable,
} from '@canton-network/core-provider-conformance'
import {
    DappSDK,
    type DappSDKConnectOptions,
    ExtensionAdapter,
    RemoteAdapter,
} from '@canton-network/dapp-sdk'

import type { Config } from './config.ts'

/** Connects to the configured wallet directly, or lets the tester pick one. */
function connectOptions(
    provider: Config['provider']
): DappSDKConnectOptions | undefined {
    switch (provider.type) {
        case 'extension':
            return {
                defaultAdapters: [
                    new ExtensionAdapter({
                        providerId: `browser:ext:${provider.target}`,
                        name: provider.target,
                        target: provider.target,
                    }),
                ],
                skipPicker: true,
            }
        case 'remote':
            return {
                defaultAdapters: [
                    new RemoteAdapter({
                        name: provider.url,
                        rpcUrl: provider.url,
                    }),
                ],
                skipPicker: true,
            }
        case 'picker':
            return undefined
    }
}

export async function createSession(
    config: Config,
    manual: InteractionHandler,
    signal: AbortSignal = new AbortController().signal
): Promise<TestProvider> {
    signal.throwIfAborted()
    const sdk = new DappSDK()
    await sdk.init(connectOptions(config.provider))

    signal.throwIfAborted()
    const connection = await abortable(sdk.connect(), signal)
    const connectedProvider = sdk.getConnectedProvider()
    if (!connection.isConnected || !connectedProvider) {
        throw new Error('Wallet setup did not establish a connection')
    }

    switch (config.wrapper.type) {
        case 'manual':
            return new UserInteractionWrapper(connectedProvider, manual, signal)
        case 'window':
            return new WindowEventWrapper(connectedProvider, window, signal)
        case 'webhook':
            return new WebhookWrapper(
                connectedProvider,
                config.wrapper.url,
                signal
            )
    }
}
