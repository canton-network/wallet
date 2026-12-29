# signing-lib

This library provides:

- The OpenRPC typing and controller code generated from [api-specs/openrpc-signing-api.json](../../api-specs/openrpc-signing-api.json)
- A standard `interface` for signing drivers to implement:

```typescript
export interface SigningDriverInterface<C extends ClaimName = ClaimName> {
    partyMode: PartyMode
    signingProvider: SigningProvider
    /** Name of the provider to show to people, instead of its configuration id */
    label: string
    requiredClaims: ReadonlyArray<C>
    controller: (claims: ClaimsFor<C>) => Methods
    /** Only for providers where users link their own account */
    status?: (claims: ClaimsFor<C>) => Promise<LinkStatus | RpcError>
    /** Links the account with a code from the provider. A wrong code gives `invalid_code` */
    connect?: (
        claims: ClaimsFor<C>,
        code: string
    ) => Promise<LinkStatus | RpcError>
}
```

The `controller` function should return an implementation of `buildController` from [./src/rpc-gen/index.ts](./src/rpc-gen/index.ts). It receives the identity claims listed in `requiredClaims` (`sub`, `iss`, `email`) of the user the Wallet Gateway calls it for; the gateway refuses the call if one is missing.

Implement `status` if users have to link their own account with the provider before it creates keys for them. While it returns `{ status: 'not-linked', linkUrl, acceptsCode }`, the create wallet form asks the user to connect first and shows them `linkUrl`. Return it as well when the user has to go back to that page before the next key, for example to approve more keys. When `createKey` fails for that reason, put `linkUrl` in its `error_description`, so the form shows the step instead of the error. If that page gives the user a code, return `acceptsCode: true` and implement `connect`, which gets the code the user enters in the form. The form shows them the `message` in its result, for example to say which account was linked.

To see a simple example of a signing driver, see [core/signing-internal](../signing-internal).

### Data Encodings

When implementing a signing driver, note that the Wallet Gateway expects all keys and signatures to be base64-encoded. If the signing provider represents keys in some other format (i.e. hex-encoded strings), then the driver is responsible for converting between the formats. This provides a consistent and predictible interface to the Wallet Gateway.

### Important Note

Other than the optional `internalTxId` parameter in `signTransaction`, ALL instances of `txId` refer to the TransactionID given by the **signing provider**, not the Wallet Gateway.

While some signing providers allow an external transaction to be stored with the transaction, this _cannot_ be relied upon, therefore in order to lookup specific transactions, the Wallet Gateway must store and use the transaction ID given by the signing provider (which is returned by the `signTransaction` method).
