# dApp SDK for React

`@canton-network/dapp-sdk-react` is a React provider and hooks for [`@canton-network/dapp-sdk`](https://www.npmjs.com/package/@canton-network/dapp-sdk). Every SDK method has a hook, so a React app doesn't call the SDK or remove listeners itself.

The package needs React 19 or later and runs only in the browser. Its build starts with `'use client'`.

## Install

```shell
npm install @canton-network/dapp-sdk-react @canton-network/dapp-sdk
```

## Use

```tsx
import {
    DappProvider,
    useAccounts,
    useConnection,
    usePrepareExecuteAndWait,
} from '@canton-network/dapp-sdk-react'

export function Root() {
    return (
        <DappProvider>
            <App />
        </DappProvider>
    )
}

function App() {
    const { isConnected, connect, disconnect } = useConnection()
    const { primaryAccount } = useAccounts()
    const { mutate, isPending } = usePrepareExecuteAndWait()

    if (!isConnected) {
        return <button onClick={() => void connect()}>Connect</button>
    }

    return (
        <>
            <p>{primaryAccount?.partyId}</p>
            <button
                disabled={isPending}
                onClick={() => mutate({ commands: [/* Daml commands */] })}
            >
                Submit
            </button>
            <button onClick={() => void disconnect()}>Disconnect</button>
        </>
    )
}
```

`DappProvider` calls `init()` on mount. It uses the `dappSDK` singleton unless you pass your own instance as `sdk`.

## API

| SDK method                                               | Hook                                    |
| -------------------------------------------------------- | --------------------------------------- |
| `init`                                                   | `DappProvider`                          |
| `connect`, `disconnect`, `open`, `status`, `isConnected` | `useConnection()`                       |
| `listAccounts`                                           | `useAccounts()`                         |
| `prepareExecute`                                         | `usePrepareExecute()`                   |
| `prepareExecuteAndWait`                                  | `usePrepareExecuteAndWait()`            |
| `signMessage`                                            | `useSignMessage()`                      |
| `ledgerApi`                                              | `useLedgerApi()`                        |
| `onStatusChanged` and `removeOnStatusChanged`            | `useStatusChanged()`                    |
| `onAccountsChanged` and `removeOnAccountsChanged`        | `useAccountsChanged()`                  |
| `onConnected` and `removeOnConnected`                    | `useConnected()`                        |
| `onTxChanged` and `removeOnTxChanged`                    | `useTxChanged()`                        |
| `onMessageSignature` and `removeOnMessageSignature`      | `useMessageSignature()`                 |
| `getConnectedProvider`                                   | `useDappSdk()` returns the SDK instance |

The action hooks return `mutate`, `mutateAsync`, `data`, `error`, `isPending` and `reset`.

For a walkthrough, see [Use the dApp SDK in React](https://github.com/canton-network/wallet/blob/main/docs/dapp-sdk/guides/react.mdx).

## License

Apache-2.0
