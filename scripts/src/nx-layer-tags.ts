// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

// Nx plugin that tags every project with `layer:<layer>` based on its folder, for
// the enforce-project-boundaries conformance rule in nx.json.

import { dirname } from 'node:path'

import type { CreateNodes } from 'nx/src/devkit-exports.js'

/** Project folder (or `parent/*` for all its subfolders) to layer */
type Options = { layers: Record<string, string> }

const layerOf = (root: string, layers: Options['layers']) =>
    layers[root] ?? layers[`${dirname(root)}/*`]

export const createNodes: CreateNodes<Options> = [
    '**/package.json',
    (files, options) =>
        files.flatMap((file) => {
            const root = dirname(file)
            const layer = options && layerOf(root, options.layers)
            return layer
                ? [
                      [
                          file,
                          {
                              projects: {
                                  [root]: { tags: [`layer:${layer}`] },
                              },
                          },
                      ],
                  ]
                : []
        }),
]
