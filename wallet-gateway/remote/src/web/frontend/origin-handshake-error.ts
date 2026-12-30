// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/** The opener didn't complete the origin handshake in time. Shown to the user. */
export class OriginHandshakeError extends Error {
    constructor() {
        super(
            'Could not connect to the dApp that opened this window. Close it and connect again from the dApp.'
        )
        this.name = 'OriginHandshakeError'
    }
}
