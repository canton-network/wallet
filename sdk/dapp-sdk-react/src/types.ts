// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { DappSDK } from '@canton-network/dapp-sdk'

/**
 * The public methods of `DappSDK`. `DappProvider` takes any object with
 * them, so tests can pass a fake.
 */
export type DappSdk = Pick<DappSDK, keyof DappSDK>

/** The options `DappProvider` passes to `init()`. */
export type DappInitOptions = NonNullable<Parameters<DappSdk['init']>[0]>
