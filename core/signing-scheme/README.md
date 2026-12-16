# signing-scheme

Key generation, signing, verification and Canton fingerprints for the signing algorithms Canton supports (Ed25519, ML-DSA-65, ECDSA on P-256 and P-384). Keys and signatures are base64. The scheme creates DER X.509 SubjectPublicKeyInfo (SPKI) public keys and DER PKCS#8 private keys, the formats Canton uses. As input it also accepts raw Ed25519 public keys, and the 32-byte seeds and 64-byte private keys of the synchronous Ed25519 API.

```typescript
import { fingerprint, signingScheme } from '@canton-network/core-signing-scheme'

const scheme = signingScheme('ml-dsa-65') // or 'ed25519', 'ecdsa-p256', 'ecdsa-p384'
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

Ed25519 and ML-DSA use the platform's WebCrypto API if it supports the algorithm, and a pure-JS implementation (tweetnacl, `@noble/post-quantum`) otherwise. ECDSA uses WebCrypto, which every browser and Node support for the NIST curves; its signatures are DER, as Canton's `SIGNATURE_FORMAT_DER` expects.

WebCrypto lacks secp256k1, so `ecdsa-secp256k1` is only recognised: `signingAlgorithmOf`, `fingerprint` and `cantonSigningSpecs` handle its SPKI public keys, for keys a signing provider holds, but `signingScheme` takes only a `LocalSigningAlgorithm`, the algorithms this package creates keys and signs with.

The synchronous functions `createKeyPair`, `getPublicKeyFromPrivate`, `signTransactionHash`, `signMessage` and `verifySignedTxHash` cover Ed25519 only.

Signing drivers implement the interface in [core/signing-lib](../signing-lib); this package is independent of it.
