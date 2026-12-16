// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    AuthTokenProvider,
    type AccessTokenProvider,
} from '@canton-network/core-wallet-auth'

import type { RegistryAuth } from './types/index.ts'

const noAuthProvider: AccessTokenProvider = {
    async getAccessToken() {
        return ''
    },
    async getAuthContext() {
        return { accessToken: '', userId: '' }
    },
}

export const resolveAuth = (
    registryAuth: RegistryAuth | undefined,
    auth: AuthTokenProvider
): AccessTokenProvider => {
    if (registryAuth === 'none') {
        return noAuthProvider
    }
    if (registryAuth) {
        return new AuthTokenProvider(registryAuth)
    }
    return auth
}
