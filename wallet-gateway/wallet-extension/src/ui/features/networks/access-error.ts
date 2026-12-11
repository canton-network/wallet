// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

const messageOf = (error: unknown) =>
    error instanceof Error ? error.message : String(error)

/** Why saving stopped at the host access prompt. `what` is e.g. "network". */
export const accessErrorMessage = (what: string, error?: unknown) =>
    error === undefined
        ? `You didn't allow access to the host, so the ${what} wasn't saved.`
        : `The wallet can't ask for access to this host, so the ${what} wasn't saved. It can reach HTTPS hosts, localhost and 127.0.0.1. ${messageOf(error)}`
