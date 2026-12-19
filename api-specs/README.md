# API specifications

This folder holds the machine-readable specifications: OpenRPC APIs (dApp, user and signing), the Canton Clear Signing JSON Schema, and the Ledger API and Splice specs.

| Path                                                    | What it is                                                                    |
| ------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `openrpc-dapp-api.json`, `openrpc-dapp-remote-api.json` | OpenRPC spec of the dApp API (CIP-103) and its remote variant                 |
| `openrpc-user-api.json`                                 | OpenRPC spec of the user API                                                  |
| `openrpc-signing-api.json`                              | OpenRPC spec of the signing API                                               |
| [`clear-signing/`](clear-signing/)                      | JSON Schema of the Canton Clear Signing descriptor, one directory per version |
| `ledger-api/`, `splice/`                                | Ledger API and Splice specs, one directory per version                        |

The dApp API, `openrpc-dapp-api.json`, is the official OpenRPC specification of [CIP-103](https://github.com/canton-foundation/cips/blob/main/cip-0103/cip-0103.md), the standard interface between dApps and wallet providers on the Canton Network.

## Contribute

You can contribute to the API specs using the following steps.

1. Edit the API specs in the relevant `openrpc-*.json` file. (See the [OpenRPC](https://open-rpc.org/) docs for more information on how to format the specs).
2. `pnpm install` if you haven't previously set up the repository.
3. To view the result, paste the spec file's contents into the [OpenRPC playground](https://playground.open-rpc.org/) or use the [VSCode extension](https://marketplace.visualstudio.com/items?itemName=OPEN-RPC.OPEN-RPC).

## Mock Server

This project comes with an OpenRPC Mock Server to test against the Wallet Gateway API.

Start either of the servers (from the repository root):

```sh
pnpm --filter @canton-network/api-specs dapp-mock-server
pnpm --filter @canton-network/api-specs dapp-remote-mock-server
pnpm --filter @canton-network/api-specs user-mock-server
pnpm --filter @canton-network/api-specs signing-mock-server
```

The server now runs on [localhost:3333](http://localhost:3333/).

Use Postman (or similar) to submit a request agains this endpoint with application/json body, e.g.:

```json
{
    "id": 1,
    "jsonrpc": "2.0",
    "method": "connect",
    "params": []
}
```

## Ledger API specs

To get a new version of the Ledger API specs, run the following command:

```sh
. pnpm script:fetch:ledger
```

It will download the latest ledger API specs used in the splice repo, if splice is not using the desired version then a manual copy is required.
You can change the target branch in the script if needed to generate for an older version.

If new generation of clients are needed then run the following command:

```sh
. pnpm script:generate:ledger
```

## Clear signing schema

[clear-signing/](clear-signing/) holds the JSON Schema (2020-12) that a Canton Clear Signing descriptor is validated against. The meaning of a descriptor, including the rules the schema does not check, is specified in the README of [`@canton-network/core-clear-signing-lib`](../core/clear-signing-lib/README.md).

- **Layout.** Each version has its own directory, `clear-signing/<version>/canton-clear-signing.schema.json`.
- **Immutable.** A published version is never edited or moved. A change is a new version directory with a new `$id`, because descriptors in circulation still name the old ones.
- **Identity.** The schema's `$id` is the raw GitHub URL of the file on `main`, e.g. `https://raw.githubusercontent.com/canton-network/wallet/main/api-specs/clear-signing/0.1.0/canton-clear-signing.schema.json`. A descriptor names it in `$schema`. The `$id` and `version` must match the file's directory; the package's tests check this.
- **Adding a version.** Add the new directory, then list the version in `SUPPORTED_SCHEMA_VERSIONS` in the package.
