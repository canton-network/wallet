# Wallet extension

The wallet extension runs in Chrome and Firefox. It uses [WXT](https://wxt.dev) for browser entrypoints, React and MUI for the extension pages, TanStack Router for navigation, and TanStack Query for remote data.

## Installation Instructions

To install a packaged build of the extension, first download and unzip the archive for your browser, then follow the steps for your browser.

We publish pre-release snapshots of the extension to GitHub. You can look for the latest release here: https://github.com/canton-network/wallet/releases?q=Extension+snapshot&expanded=true

Direct download links for the latest snapshot (`0.0.1-09283b0b`, published Dec 18th 2026) are below.

| Browser | Download                                                                                                                                                                                                |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chrome  | [canton-wallet-extension-chrome-0.0.1-09283b0b.zip](https://github.com/canton-network/wallet/releases/download/extension-snapshot%2F0.0.1-09283b0b/canton-wallet-extension-chrome-0.0.1-09283b0b.zip)   |
| Firefox | [canton-wallet-extension-firefox-0.0.1-09283b0b.zip](https://github.com/canton-network/wallet/releases/download/extension-snapshot%2F0.0.1-09283b0b/canton-wallet-extension-firefox-0.0.1-09283b0b.zip) |

It is also possible to build the latest extension from the repository codebase. To get a current build, run `pnpm --filter @canton-network/extension zip` (Chrome) or `pnpm --filter @canton-network/extension zip:firefox` (Firefox) from the repository root after [workspace setup](../../README.md#getting-started).

### Chrome

1. Open Chrome.
2. Navigate to `chrome://extensions`.
3. Enable **Developer mode** (top-right corner).
4. Click **Load unpacked**.
5. Select the unzipped extension directory.
6. The extension is now installed and enabled.

Official guide: [Load an unpacked extension](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world).

### Mozilla Firefox

1. Open Firefox.
2. Navigate to `about:debugging`.
3. Select **This Firefox** in the sidebar.
4. Click **Load Temporary Add-on**.
5. Navigate to the unzipped extension directory.
6. Select `manifest.json`.
7. The extension is now installed.

Official guide: [Temporary installation in Firefox](https://www.extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/).

> **Note:** The "LocalNet" and "Local (OAuth IDP)" networks are loaded for development purposes. To access your own validator, you need to load a new network.

## Development commands

These commands run from the repository root after [workspace setup](../../README.md#getting-started).

| Task                                                   | Command                                                                      |
| ------------------------------------------------------ | ---------------------------------------------------------------------------- |
| Run in Chrome with hot reload                          | `pnpm --filter @canton-network/extension dev`                                |
| Run in Firefox with hot reload                         | `pnpm --filter @canton-network/extension dev:firefox`                        |
| Run unit tests                                         | `pnpm nx test @canton-network/extension`                                     |
| Type-check, lint, test, and build the Chrome extension | `pnpm nx run-many -t typecheck lint test build -p @canton-network/extension` |
| Build the Firefox extension                            | `pnpm --filter @canton-network/extension build:firefox`                      |

WXT writes builds to `.output/` in this package. The root route loads the TanStack Router and Query devtools only in development builds.

## Runtime layout

The service worker, content script, popup, and full-page tab do not share memory. WXT entrypoints start each runtime:

| Source                                 | Role                                                                                                                           |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| [`src/entrypoints/`](src/entrypoints/) | `background.ts` calls `startBackground()`. `content.ts` calls `startContent()`. The popup and full-page tab call `mountApp()`. |
| [`src/background/`](src/background/)   | The service worker manages the vault, sessions, approvals, and ledger calls.                                                   |
| [`src/content/`](src/content/)         | The content script relays dApp JSON-RPC requests and notifications.                                                            |
| [`src/ui/`](src/ui/)                   | The popup and full-page tab share the React app, routes, and theme.                                                            |
| [`src/shared/`](src/shared/)           | Runtimes share protocol types, service keys, port names, storage items, and the logger.                                        |

Chrome can stop an idle worker and restart it for an incoming message or port connection. [`startBackground()`](src/background/index.ts) registers listeners before any `await` so the browser can deliver the event that wakes the worker. Vault guards wait for `vault.ready`. Code that needs the wallet store gets it through `getStore()`.

While a prompt needs the worker, [`keep-alive.ts`](src/background/keep-alive.ts) calls `browser.runtime.getPlatformInfo()` every 20 seconds to keep the worker running. [`brand.ts`](src/shared/brand.ts) defines `WALLET_NAME` for the browser manifest and the provider name that dApps see.

### Runtime messages

The extension pages use `vaultMessenger` and `authMessenger` for the [vault protocol](src/shared/vault-protocol.ts) and [sign-in protocol](src/shared/auth-protocol.ts). The background accepts both types of message only from `popup.html` and `app.html`.

The other background services use [proxy-service](https://webext-core.aklinker1.dev/proxy-service/installation) messages. [`service-keys.ts`](src/shared/service-keys.ts) defines their keys:

| Key                     | Caller                          | Service                                       |
| ----------------------- | ------------------------------- | --------------------------------------------- |
| `USER_RPC_KEY`          | Extension pages                 | User API                                      |
| `TOKEN_RPC_KEY`         | Extension pages                 | [Token service](#token-service)               |
| `SITE_APPROVAL_RPC_KEY` | Extension pages                 | [Site approval](#site-approval)               |
| `TX_APPROVAL_RPC_KEY`   | Extension pages                 | [Transaction approval](#transaction-approval) |
| `DAPP_RPC_KEY`          | Content script, extension pages | dApp JSON-RPC dispatcher                      |

The extension uses [`registerTrustedService`](src/background/trusted-service.ts) instead of `registerService` because `registerService` ignores the sender. `registerTrustedService` accepts only the two extension pages and verifies that each part of the method path is an own property. `requireUnlocked` guards every method, including nested methods, with `VaultLockedError`.

[`registerDappService`](src/background/dapp-service.ts) takes the site origin from the browser sender, not the request. It falls back to the origin of `sender.url` when Firefox omits `sender.origin`. It attributes the popup and app page to `EXTENSION_ORIGIN` (`dappSenderOrigin`), a content script always to its page, and rejects any other origin than HTTP or HTTPS, such as `file:` pages. The content script skips pages with opaque origins because their URLs do not identify their actual origins.

The dApp dispatcher calls only the controller's own methods and converts exceptions to JSON-RPC errors. If the content script cannot reach the background, it returns a JSON-RPC error for requests with an ID.

## Vault and sign-in

The [vault](src/background/vault/) stores encrypted data in `local:vault`. It derives the key from the user's password with PBKDF2-SHA-256 and encrypts the data with AES-256-GCM. The decrypted data stays in worker memory. The vault caches the key in `session:vaultSession` so a restarted worker can unlock the vault without the password. Closing the browser, reloading the extension, or selecting **Lock** clears the cached key.

The vault uses `vault.defineItem(key, { fallback })` for persisted data:

| Item            | Contents                                                                                    |
| --------------- | ------------------------------------------------------------------------------------------- |
| `walletStore`   | Networks, identity providers, wallets, sessions, and transactions in one versioned snapshot |
| `authContext`   | The signed-in user's access token, user ID, and identity provider ID                        |
| `signingStore`  | The signing driver's keys and signing transactions                                          |
| `registries`    | Token registry URLs by network                                                              |
| `amulet`        | Amulet settings by network                                                                  |
| `approvedSites` | Site approvals by user and origin                                                           |

[`createWalletStore(vault)`](src/background/store/wallet-store.ts) loads the snapshot on the first request after unlock and drops the in-memory store on lock. Each write replaces the snapshot. The auth context and wallet store reject reads and writes with `VaultLockedError` while the vault is locked. Locking does not sign the user out. Resetting the vault deletes the encrypted data, including the access token and signing keys.

The extension pages use `vault.getStatus`, `vault.create`, `vault.unlock`, and `vault.lock`. Errors cross the message boundary as plain `Error` objects. The UI compares `error.name` with `VaultErrorName`.

### Network authentication

[`auth.connect`](src/background/auth-service.ts) signs in to the network's identity provider, saves the token in the vault, and creates a session for `EXTENSION_ORIGIN`. The extension pages do not receive the token. `auth.getStatus` reports a connection only when the token has not expired and the extension has a session for that token. `auth.disconnect`, the **Sign out** menu item, removes that session and the token so the user can pick another network. Approved sites lose their connection too.

- `authorization_code` uses [`browser.identity.launchWebAuthFlow`](src/background/oauth.ts) with PKCE. The identity provider must allow `browser.identity.getRedirectURL()` for the network's client. Chrome uses `https://<extension-id>.chromiumapp.org/`.
- `self_signed` is for development ledgers that accept HS256 tokens. The background checks the supplied secret against `auth.clientSecret` and returns `InvalidCredentialsError` if the secrets differ. The token uses the supplied client ID as the user ID, or the configured client ID if none is supplied.

### Network settings

The **Networks** and **Identity providers** pages work while the user is signed out. Whoever unlocks the vault can edit every entry. [`persistent-store.ts`](src/background/store/persistent-store.ts) writes these changes to the snapshot without a session, because `StoreInternal` requires one.

Deleting a network also deletes its parties, transactions, registries, and Amulet settings. Deleting the connected network signs the user out. Changing the connected network's identity provider also signs the user out. Other edits keep the session. An identity provider that a network uses can't be deleted. The add pages refuse an ID that already exists, because saving replaces the entry with that ID.

Saving asks for host access to the ledger API URL, or to the config URL of an OAuth identity provider. The request must run before any `await` in the submit handler, because Chrome only allows it during a user gesture.

### Local networks

[`default-config.ts`](src/background/store/default-config.ts) seeds the wallet store for a new vault. Changes to the file do not update snapshots in existing vaults.

| Network              | Ledger API              | Authentication                                     |
| -------------------- | ----------------------- | -------------------------------------------------- |
| `canton:localnet`    | `http://localhost:2975` | `self_signed` with the development secret `unsafe` |
| `canton:local-oauth` | `http://127.0.0.1:5003` | Mock OAuth at `http://127.0.0.1:8889`              |

LocalNet has a default token registry at `http://scan.localhost:4000`. It is also the only network with [default Amulet settings](src/background/store/amulet.ts). The validator URL is `http://localhost:2000/api/validator`, and the scan URL is `http://scan.localhost:4000/api/scan`. The extension has no form for changing Amulet settings.

## dApp approvals

### Site approval

The vault indexes [site approvals](src/background/store/approved-sites.ts) by site origin, user ID, and identity provider ID. When an unapproved site calls `connect` while the user is signed in, the extension adds a badge to the toolbar icon for that tab. The icon opens the approval prompt. The extension does not open a window. If the vault is locked, the icon opens the unlock page instead.

Before site approval, the dispatcher permits only `connect`, `isConnected`, `disconnect`, and `status`. Other supported methods return error `4100`. For an unapproved site, the `status` response omits the user and token. While the vault is locked, `connect`, `isConnected`, and `status` report that the site is not connected and give `Locked` as the reason. `disconnect` requires an unlocked vault and a signed-in user.

Approved sites can call `ledgerApi`, which forwards requests to the current network's ledger with the user's token. The extension sends each site's token and events only to that site. `disconnect` removes only that site's approval. A token the site already received remains valid until it expires.

### Transaction approval

A dApp transaction request gets a prompt on the toolbar icon for the requesting tab. [`tx-approval.ts`](src/background/tx-approval.ts) manages the prompt and sends its events only to the requesting site. `prepareExecuteAndWait` returns the execution result or the error that ended the request.

An unanswered prompt expires after 4 minutes. Locking the vault, signing out, disconnecting the site, or leaving the page can also cancel the request until signing begins. The timeout applies only before approval.

If the extension signs a transaction but cannot confirm execution, `txChanged` reports `failed` with error `-32603`. The transaction can still reach the ledger. If a dApp retries, it should reuse the `commandId` so the ledger can reject a duplicate.

## Token service

[`TokenService`](src/background/token/service.ts) exposes the operations the extension pages use for instruments, registries, balances, transfers, allocations, history, and Amulet. The full wallet SDK and the token stay in the background. Calls require a signed-in user. Methods that take a `partyId` accept only a party that belongs to one of the user's wallets.

[`sdk.ts`](src/background/token/sdk.ts) builds the wallet SDK for the user and network. If the network has no `synchronizerId`, the SDK uses the connected synchronizer with the alias `global`, or the first connected synchronizer. The token and Amulet SDKs use `registryAuth: 'none'` so registry requests do not include the user's ledger token. Values sent to the extension pages must survive runtime serialization. For example, `token.instruments()` returns `registryUrl` as a string rather than a `URL`.

### Transfers and allocations

The send page reviews the transaction returned by `token.transfer.prepare()`. **Confirm** signs and submits that same transaction in the extension session, without a dApp prompt. A review expires after 4 minutes. Transfer choices and allocation writes prepare, sign, and execute in one call. The allocation service accepts only a transfer leg that the acting party sends.

The background checks that the user's session and the extension's session use the same network before a write. Only error `-32003` with data `{ outcome: 'not-submitted' }` confirms that the transaction did not execute. Other failures, including a lost reply, leave the outcome unknown. The UI checks this with [`isNotSubmitted`](src/shared/transfer-errors.ts).

### History and preapprovals

[`token.history.page()`](src/background/token/history.ts) uses a ledger provider rather than the SDK and reads from the extension session's network. The first page reads back from the ledger end. **Load more** passes the last page's `beginExclusive` as the next call's `endInclusive`. The worker does not keep a cursor between calls.

**Settings** lists transfer preapprovals by instrument and offers an Amulet tap when scan reports a DevNet. The Amulet row uses Splice's `TransferPreapproval`. The validator accepts the proposal automatically. Other rows use the utility registry's `TransferPreapproval`. The registry identifies its operator at `/api/utilities/v0/operator`.

`amulet.preapproval.status()` reads the rows in one call and reports failures per row. The service refuses to disable a utility preapproval that also covers other assets. It tracks pending changes in session storage by network and party, so they survive a closed popup or a worker restart. The page [polls every 5 seconds](../../core/wallet-ui-components/src/react/token/usePreapprovals.ts) while a change is pending. After 3 minutes, a successful read that still shows the previous state displays **Not visible yet** once.

## Controllers and generated code

[`core/rpc-generator`](../../core/rpc-generator/) generates the controllers' `rpc-gen/` files from the [OpenRPC specs](../../api-specs/). Changes belong in the specs, not the generated files. The regeneration commands run from the repository root:

```sh
pnpm generate:user && pnpm generate:dapp
pnpm exec oxfmt wallet-gateway/extension/src/background/controllers
```

Each [user controller module](src/background/controllers/user/) returns a `Pick<Methods, ...>` for one API area. The generated `buildController` checks that the assembled controller implements every method. Methods the extension does not implement go in [`unsupported.ts`](src/background/controllers/user/unsupported.ts).

## Extension pages

[Route files](src/ui/routes/) define the path, search validation, guards, and data loaders where needed. Page components live in [feature folders](src/ui/features/). The pathless `_unlocked` layout renders `AppShell` and redirects to `/onboarding/password` if no vault exists or to `/unlock` if the vault is locked. The `_connected` layout guards routes that also require a network session. TanStack Router generates `src/ui/routeTree.gen.ts` and splits route code into separate chunks.

A feature exposes its pages and hooks through its `index.ts`. Its `api.ts` holds query options and mutations when the feature needs them. Components shared across features live in [`src/ui/components/`](src/ui/components/). Components usable in both wallet UIs live in [`core/wallet-ui-components/src/react/`](../../core/wallet-ui-components/src/react/).

- TanStack Query holds remote data. [`queryKeys`](src/ui/lib/query/keys.ts) defines the key factories. Mutations invalidate the affected key's `all` prefix.
- WXT storage holds persisted state. [`storage.ts`](src/shared/storage.ts) defines shared items with stable keys. Each page watches `session:vaultStatus` so it can clear its query cache and rerun route guards on lock.
- React state holds local UI state.

### Import rules

[`@/`](tsconfig.json) resolves to `src/`. [Oxlint](.oxlintrc.json) checks static imports, including imports from the WXT entrypoints:

| Source         | Restricted imports                                                   |
| -------------- | -------------------------------------------------------------------- |
| UI             | Values from the background or content script                         |
| Background     | Anything from the UI or values from the content script               |
| Content script | Anything from the UI or values from the background                   |
| Shared code    | Anything from the UI or values from the background or content script |

Use MUI subpaths such as `@mui/material/Button`. The `@canton-network/core-wallet-ui-components` root loads Lit and Bootstrap CSS, so the extension uses the `/react` and `/logic` subpaths. The React wrappers assign props as element properties. Passing `undefined` overrides the element's default. Event props use camel case, such as `onWalletAllocate`. [`lit-bridge.ts`](src/ui/theme/lit-bridge.ts) sets the `--wg-theme-*` variables so the Lit components use the MUI colour scheme.

## Tests

Unit tests live beside the code as `*.test.ts`. [`vitest.config.ts`](vitest.config.ts) uses `WxtVitest` in Node to replace `wxt/browser` and the global `chrome` with an in-memory fake browser. Tests reset the fake browser with `fakeBrowser.reset()` in `beforeEach` and stub missing APIs such as `runtime.onConnect` with `vi.spyOn`. Shared helpers live in [`src/__tests__/`](src/__tests__/). Coverage excludes the helpers, generated routes, and generated controllers.

## Logging

[`logger.ts`](src/shared/logger.ts) configures a LogTape console sink in each runtime for extension and core library records. Tests disable logging. Do not log request or response payloads, notification arguments, or tokens.
