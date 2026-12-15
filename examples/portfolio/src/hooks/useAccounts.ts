// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type * as sdk from '@canton-network/dapp-sdk'
import { useAccounts as useDappAccounts } from '@canton-network/dapp-sdk-react'

export const useAccounts = (): sdk.dappAPI.Wallet[] =>
    useDappAccounts().accounts

export const usePrimaryAccount = (): sdk.dappAPI.Wallet | null =>
    useDappAccounts().primaryAccount ?? null
