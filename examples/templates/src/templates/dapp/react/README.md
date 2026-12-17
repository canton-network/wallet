# Canton dApp (React)

A [React](https://react.dev/) + [Vite](https://vite.dev/) starter for the
[Canton dApp SDK for React](https://github.com/canton-network/wallet/tree/main/sdk/dapp-sdk-react).

```bash
pnpm install
pnpm dev
```

Open the printed URL and select **Connect wallet**. The app shows the wallet,
network, and shared accounts, each with a button that copies its party ID.
Select **Ping** to submit a Ping for the primary account, then expand a
transaction event to inspect its details. Reloading the page restores the
wallet session if one is available.

Each wallet error appears for five seconds, even if the message repeats.
Select **Dismiss error** to close it sooner.

[`DappProvider`](./src/index.tsx) restores the wallet session. Edit
[the app](./src/App.tsx) to change how `useConnection`, `useAccounts`,
`usePrepareExecute`, and `useTxChanged` drive the wallet interactions. Run
`pnpm build` to type-check and create a production build, or `pnpm preview` to
serve that build locally.

The UI uses [Basecoat](https://basecoatui.com), the shadcn/ui design system as
plain HTML classes on [Tailwind CSS](https://tailwindcss.com). Change the theme
colors in [`index.css`](./src/index.css); any shadcn/ui theme works there. The
page follows the system's light or dark mode. Icons come from
[Lucide](https://lucide.dev).
