// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * Returns `error` if it is an `Error`, so a `JsonRpcError` keeps its `code`.
 * Wraps anything else, and keeps it as the `cause`.
 */
export function toError(error: unknown): Error {
    if (error instanceof Error) return error
    const message =
        typeof error === 'object' &&
        error !== null &&
        'message' in error &&
        typeof error.message === 'string'
            ? error.message
            : String(error)
    return new Error(message, { cause: error })
}
