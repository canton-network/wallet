// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    ChildWindowOriginManager,
    ParentWindowOriginManager,
} from '@canton-network/core-origin-manager'

export const childOriginManager = new ChildWindowOriginManager()

export const parentOriginManager = (() => new ParentWindowOriginManager())()
