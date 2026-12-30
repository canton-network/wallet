// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { ParentWindowOriginManager } from '@canton-network/core-origin-manager'

/**
 * Origin manager for messages posted to the dApp page. The page shares this
 * window, so its origin is trusted up front: there is no other window to
 * complete a handshake with.
 */
export function createParentOriginManager(): ParentWindowOriginManager {
    return new ParentWindowOriginManager({ trustedOrigins: [window.origin] })
}
