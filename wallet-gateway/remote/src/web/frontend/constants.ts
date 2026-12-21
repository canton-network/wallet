// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { ToastDescriptor } from '@canton-network/core-wallet-ui-components/logic'

export const DEFAULT_PAGE_REDIRECT = '/parties'
export const NOT_FOUND_PAGE_REDIRECT = '/404'
export const LOGIN_PAGE_REDIRECT = '/login'
export const ACTIVITIES_PAGE_REDIRECT = '/activities'
export const NETWORKS_PAGE_REDIRECT = '/networks'
export const IDENTITY_PROVIDERS_PAGE_REDIRECT = '/identity-providers'

/** Set by a form when it returns to its list, so the list confirms the change */
export const CHANGE_STATUS_PARAM = 'status'
export const CHANGE_STATUSES = ['added', 'saved', 'deleted'] as const
export type ChangeStatus = (typeof CHANGE_STATUSES)[number]

/** Set on the login page's URL when an open page logged the user out */
export const SESSION_EXPIRED_PARAM = 'sessionExpired'
export const SESSION_EXPIRED_TOAST: ToastDescriptor = {
    title: 'Session expired',
    message: 'Your session has ended. Log in again to continue.',
    type: 'info',
}

/**
 * How long a popup waits for its opener's origin handshake before falling back
 * to its own origin. Matches how long the origin manager queues messages.
 */
export const ORIGIN_HANDSHAKE_TIMEOUT_MS = 10_000

export const TOKEN_EXPIRED_SKEW_MS = 5000
// UI sets timeout to trigger logout when token expires. It needs capping, because setTimeout stops delaying if timeout exceed ~24 days (unsigned 32bit in ms)
export const TOKEN_EXPIRATION_TIMEOUT_LIMIT_MS = 24 * 60 * 60 * 1000
