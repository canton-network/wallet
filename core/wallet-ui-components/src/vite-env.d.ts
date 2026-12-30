// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/// <reference types="vite/client" />

/** Source of a self-contained script, see `vite.bundled-script.ts` */
declare module '*?bundled-script' {
    const script: string
    export default script
}
