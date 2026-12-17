// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import * as crypto from 'crypto'
import * as fs from 'fs'
import * as http from 'http'
import type { AddressInfo } from 'net'
import * as path from 'path'

type Manifest = { name: string; version: string }

const defaultUpstream = 'https://registry.npmjs.org'

export type TarballRegistry = Awaited<ReturnType<typeof serveTarball>>

/**
 * Serves a packed package as the only package of a throwaway npm registry.
 * `npm create` and `pnpm create` take a registry name, not a tarball, so this
 * runs them against a build that isn't published. Map the package's scope to
 * the returned URL in an `.npmrc` to keep every other package on its registry.
 * Clients that take no per-scope registry, such as bun, can use it as their
 * only registry instead: other packages' metadata is fetched from `upstream`,
 * and their tarballs keep pointing at it.
 * `lookups` counts the metadata requests, to prove a client resolved the
 * package through this registry. A client may then skip the tarball download
 * when its store already has the same integrity.
 */
export async function serveTarball(
    tarballPath: string,
    manifest: Manifest,
    upstream = defaultUpstream
) {
    const tarball = fs.readFileSync(tarballPath)
    const tarballRoute = `/${manifest.name}/-/${path.basename(tarballPath)}`
    const packumentRoute = `/${manifest.name}`
    let lookups = 0

    const server = http.createServer((req, res) => {
        // Clients encode the scope's slash as %2f
        const route = decodeURIComponent(
            new URL(req.url ?? '/', 'http://localhost').pathname
        )
        if (route === tarballRoute) {
            res.writeHead(200, { 'content-type': 'application/octet-stream' })
            res.end(tarball)
        } else if (route === packumentRoute) {
            lookups++
            res.writeHead(200, { 'content-type': 'application/json' })
            res.end(JSON.stringify(packument))
        } else {
            proxy(upstream, req, res).catch((err: unknown) => {
                res.writeHead(502, { 'content-type': 'application/json' })
                res.end(JSON.stringify({ error: String(err) }))
            })
        }
    })
    await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(0, '127.0.0.1', resolve)
    })
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

    // Published now, as the registry would record it. yarn reads `time` for
    // its minimal age gate.
    const published = new Date().toISOString()
    const packument = {
        name: manifest.name,
        'dist-tags': { latest: manifest.version },
        time: {
            created: published,
            modified: published,
            [manifest.version]: published,
        },
        versions: {
            [manifest.version]: {
                ...manifest,
                dist: {
                    tarball: `${url}${tarballRoute}`,
                    shasum: crypto
                        .createHash('sha1')
                        .update(tarball)
                        .digest('hex'),
                    integrity: `sha512-${crypto.createHash('sha512').update(tarball).digest('base64')}`,
                },
            },
        },
    }

    return {
        url,
        get lookups() {
            return lookups
        },
        close: () =>
            new Promise<void>((resolve) => {
                server.close(() => resolve())
                server.closeAllConnections()
            }),
    }
}

async function proxy(
    upstream: string,
    req: http.IncomingMessage,
    res: http.ServerResponse
) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: 'Read-only registry' }))
        return
    }
    // Only the path and query come from the request: an absolute or `//host`
    // request URL would otherwise send the fetch to another host
    const { pathname, search } = new URL(req.url ?? '/', 'http://localhost')
    const target = new URL(`${pathname}${search}`, upstream)
    if (target.origin !== new URL(upstream).origin) {
        res.writeHead(400, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: 'Invalid path' }))
        return
    }
    const accept = req.headers.accept
    const response = await fetch(target, {
        method: req.method,
        headers: accept ? { accept } : {},
    })
    // fetch decompresses the body, so the upstream encoding and length no
    // longer apply
    res.writeHead(response.status, {
        'content-type':
            response.headers.get('content-type') ?? 'application/json',
    })
    res.end(Buffer.from(await response.arrayBuffer()))
}
