// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { providerErrors } from '@canton-network/core-rpc-errors'

/** 4001: the user, or a prompt that ended without them, turned it down. */
export const rejected = (message: string) =>
    providerErrors.userRejectedRequest({ message })

/**
 * 4100: the session that made the request was signed out or replaced
 * before it was answered. `request` names what it asked for.
 */
export const sessionEnded = (request: string) =>
    providerErrors.unauthorized({
        message: `The session that asked for ${request} has ended`,
    })

/** 4100: the site disconnected, which revoked its approval. */
export const siteDisconnected = () =>
    providerErrors.unauthorized({ message: 'The site disconnected' })
