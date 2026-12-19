# signing-scheme

Key generation, signing and verification for Ed25519 and ML-DSA-65, and Canton fingerprints for these and ECDSA keys. Keys and signatures are base64. The scheme creates DER SPKI public keys and DER PKCS#8 private keys (RFC 8410 for Ed25519, the seed-only form of RFC 9881 for ML-DSA), the formats Canton uses. It also accepts raw Ed25519 public keys, 32-byte Ed25519 seeds and the 64-byte Ed25519 private keys of the synchronous API.

```typescript
import { fingerprint, signingScheme } from '@canton-network/core-signing-scheme'

const scheme = signingScheme('ml-dsa-65') // or 'ed25519'
const { publicKey, privateKey } = await scheme.createKeyPair()
const signature = await scheme.signTransactionHash(txHash, privateKey)
await scheme.verifySignedTxHash(txHash, publicKey, signature)
await fingerprint(publicKey) // also the namespace of a party the key owns
```

`cantonSigningSpecs` gives Canton's names for each algorithm, as its crypto protos and LAPI use them:

```typescript
import {
    cantonSigningSpecs,
    signingAlgorithmOf,
} from '@canton-network/core-signing-scheme'

const { keySpec, signingAlgorithmSpec, signatureFormat } =
    cantonSigningSpecs[signingAlgorithmOf(publicKey)]
```

Each algorithm uses the platform's WebCrypto API if it supports the algorithm, and a pure-JS implementation (tweetnacl, `@noble/post-quantum`) otherwise.

ECDSA keys (P-256, P-384, secp256k1) are only recognised, because signing providers such as KMSs hold them. `signingAlgorithmOf`, `fingerprint`, `toSpkiPublicKey` and `cantonSigningSpecs` accept their SPKI public keys with uncompressed points. `signingScheme` takes only a `LocalSigningAlgorithm` (Ed25519 or ML-DSA-65).

The synchronous functions `createKeyPair`, `getPublicKeyFromPrivate`, `signTransactionHash`, `signMessage` and `verifySignedTxHash` cover Ed25519 only.

Signing drivers implement the interface in [core/signing-lib](../signing-lib); this package is independent of it.
