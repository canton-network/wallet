// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { createContext, useContext } from 'react'

/**
 * Changes whenever the wallet issues a new session token, so queries that
 * hold the token can key on it without storing the token itself.
 */
export const SessionTokenContext = createContext<number | undefined>(undefined)

export const useSessionTokenVersion = (): number => {
    const version = useContext(SessionTokenContext)
    if (version === undefined)
        throw new Error(
            'useSessionTokenVersion must be used within ConnectionProvider'
        )
    return version
}
