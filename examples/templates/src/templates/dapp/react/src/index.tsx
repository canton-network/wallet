// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { DappProvider } from '@canton-network/dapp-sdk-react'
import { createRoot } from 'react-dom/client'

import { App } from './App.tsx'

import './index.css'

createRoot(document.getElementById('root')!).render(
    <DappProvider>
        <App />
    </DappProvider>
)
