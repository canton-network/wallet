// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import manifest from '../../../docs/docs-sync.json' with { type: 'json' }
import type { DOCS_PAGES } from './docs-pages.ts'

const DOCS_SITE = 'https://docs.canton.network'

/** A path on docs.canton.network, e.g. /appdev/deep-dives/authorization */
type DocsSitePath = `/${string}`

/** A docs page in this repo that the UI links to */
export type DocsPage = keyof typeof DOCS_PAGES

/** The slug of a heading on `page` that the UI links to */
export type DocsAnchor<P extends DocsPage> = (typeof DOCS_PAGES)[P][number]

// Doesn't compile if a page above isn't published through docs-sync.json
const publishedPages = manifest satisfies Record<DocsPage, string>

/** URL of a page on docs.canton.network. `anchor` is the slug of a heading. */
export const docsSiteUrl = (path: DocsSitePath, anchor?: string): string =>
    DOCS_SITE + path + (anchor ? `#${anchor}` : '')

/** The site path of a page that docs-sync.json publishes to `published` */
const docsSitePath = (published: string): DocsSitePath =>
    `/${published.replace(/^docs-main\//, '').replace(/\.mdx$/, '')}`

/**
 * URL of a docs page in this repo, with its path on the site taken from
 * docs-sync.json so the links follow when a page moves
 */
export const docsUrl = <P extends DocsPage>(
    page: P,
    anchor?: DocsAnchor<P>
): string => docsSiteUrl(docsSitePath(publishedPages[page]), anchor)
