// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { act, StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'

import { DappProvider } from '../DappProvider.tsx'
import type { DappInitOptions, DappSdk } from '../types.ts'
import { flush } from './fake-sdk.ts'

// Tells React that updates run inside act()
;(
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true

export interface RenderHookOptions {
    /** Renders the hook in a `DappProvider` with this SDK. */
    sdk?: DappSdk
    options?: DappInitOptions
    strict?: boolean
}

/** Renders `hook` in a component, and keeps its last result in `result.current`. */
export async function renderHook<T>(
    hook: () => T,
    { sdk, options, strict = false }: RenderHookOptions = {}
) {
    const result = { current: undefined as T }
    function Probe() {
        result.current = hook()
        return null
    }

    let element: ReactNode = <Probe />
    if (sdk) {
        element = (
            <DappProvider sdk={sdk} options={options}>
                {element}
            </DappProvider>
        )
    }
    if (strict) element = <StrictMode>{element}</StrictMode>

    const root = createRoot(document.createElement('div'))
    await act(async () => {
        root.render(element)
        await flush()
    })

    return {
        result,
        unmount: () =>
            act(async () => {
                root.unmount()
            }),
    }
}

/** Runs `callback` in act(), and lets the promises it starts settle. */
export async function settle(callback: () => unknown = () => {}) {
    await act(async () => {
        await callback()
        await flush()
    })
}
