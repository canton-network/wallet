// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { useDappStore } from './context.ts'
import type { DappSdk } from './types.ts'

/** Returns the SDK of the nearest `DappProvider`, e.g. to call `getConnectedProvider()`. */
export function useDappSdk(): DappSdk {
    return useDappStore().sdk
}
