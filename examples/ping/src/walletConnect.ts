// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { WalletConnectAdapter } from '@canton-network/dapp-sdk'

const wcProjectId = import.meta.env.VITE_WC_PROJECT_ID as string

/** The WalletConnect adapter, when `VITE_WC_PROJECT_ID` is set. */
export const additionalAdapters = wcProjectId
    ? [
          WalletConnectAdapter.create({
              projectId: wcProjectId,
              signInWithCanton: {
                  domain: 'http://localhost:3000',
                  uri: 'http://localhost:3000/login',
                  version: '1.0.0',
                  nonce: '1234567890', // optional, defaults to a unique UUID
              },
              onSignInWithCanton: (result) => {
                  console.log('onSignInWithCanton:', result)
              },
          }),
      ]
    : []
