// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { dappSDK } from '@canton-network/dapp-sdk'
import { useEffect, useMemo, useState, type ReactNode } from 'react'

import { DappContext } from './context.ts'
import { createDappStore } from './store.ts'
import type { DappInitOptions, DappSdk } from './types.ts'

export interface DappProviderProps {
    /** The SDK the hooks use. Defaults to the `dappSDK` singleton. */
    sdk?: DappSdk | undefined
    /** Passed to `sdk.init()` on mount. Later changes have no effect. */
    options?: DappInitOptions | undefined
    children: ReactNode
}

/** Initialises the dApp SDK and gives the hooks below it access to it. */
export function DappProvider({
    sdk = dappSDK,
    options,
    children,
}: DappProviderProps) {
    const [initOptions] = useState(options)
    const store = useMemo(() => createDappStore(sdk), [sdk])
    useEffect(() => store.start(initOptions), [store, initOptions])

    return <DappContext value={store}>{children}</DappContext>
}
