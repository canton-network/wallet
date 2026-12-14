// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

// Signs every bundled descriptor with a new key, and trusts that key. The private key is made
// here and dropped when the script ends, so the repository holds no key that can sign a
// descriptor. A descriptor can therefore not be changed by itself: change it, then run this
// again, which signs all of them again and replaces the trusted key. Run it from the wallet
// repository:
//
//   pnpm exec tsx core/clear-signing/scripts/sign-descriptors.ts

import { readdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { parseJsonStrict } from '../src/json/strict-json.ts'
import {
    ed25519PublicKey,
    SIGNATURE_SCHEME,
    signDescriptor,
} from '../src/signature/signature.ts'

const root = dirname(fileURLToPath(import.meta.url))
const directories = [
    join(root, '..', 'descriptors', 'canton-internal'),
    join(root, '..', 'descriptors', 'splice'),
]
const trustedKeysFile = join(
    root,
    '..',
    'src',
    'signature',
    'trusted-keys.json'
)

const pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, [
    'sign',
    'verify',
])
const privateKey = await crypto.subtle.exportKey('jwk', pair.privateKey)

for (const directory of directories) {
    const names = (await readdir(directory)).filter((name) =>
        name.endsWith('.json')
    )
    for (const name of names) {
        const path = join(directory, name)
        const parsed = parseJsonStrict(await readFile(path, 'utf8'))
        if (
            typeof parsed !== 'object' ||
            parsed === null ||
            Array.isArray(parsed)
        ) {
            throw new Error(`${path} is not a JSON object`)
        }
        const json = parsed as Record<string, unknown>
        delete json.signatures
        const signed = await signDescriptor(json, privateKey)
        await writeFile(path, `${JSON.stringify(signed, null, 4)}\n`)
    }
}

const trusted = {
    $comment:
        "Public keys whose descriptor signatures clearSign accepts. The file is bundled into the module at build time, so changing it means rebuilding. 'examples' signed the bundled descriptors, and its private half was dropped right after, so it cannot sign anything else. A deployment replaces this list with its own keys.",
    trustedKeys: [
        {
            name: 'examples',
            scheme: SIGNATURE_SCHEME,
            publicKey: ed25519PublicKey(privateKey),
        },
    ],
}
await writeFile(trustedKeysFile, `${JSON.stringify(trusted, null, 4)}\n`)
