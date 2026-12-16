# signing-scheme

Key generation, signing, verification and Canton fingerprints for the signing algorithms Canton supports (Ed25519, ML-DSA-65). Keys and signatures are base64. The scheme creates DER X.509 SubjectPublicKeyInfo (SPKI) public keys and DER PKCS#8 private keys holding only the seed (RFC 8410 for Ed25519, the seed-only form of RFC 9881 for ML-DSA), the formats Canton uses. As input it also accepts raw Ed25519 public keys, and the 32-byte seeds and 64-byte private keys of the synchronous Ed25519 API.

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

The synchronous functions `createKeyPair`, `getPublicKeyFromPrivate`, `signTransactionHash`, `signMessage` and `verifySignedTxHash` cover Ed25519 only.

Signing drivers implement the interface in [core/signing-lib](../signing-lib); this package is independent of it.
