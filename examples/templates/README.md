# @canton-network/create

Starter templates for Canton Network projects.

## Usage

```bash
pnpm create @canton-network [TEMPLATE] [DIRECTORY]
npm create @canton-network [TEMPLATE] [DIRECTORY]
yarn create @canton-network [TEMPLATE] [DIRECTORY]
bun create @canton-network [TEMPLATE] [DIRECTORY]

# Vite+ reads the same manifest without running this package's bin
vp create @canton-network:TEMPLATE --directory DIRECTORY
pnpm create vite-plus @canton-network:TEMPLATE --directory DIRECTORY
```

For example, to copy the React starter and run it:

```bash
pnpm create @canton-network dapp-react my-dapp
cd my-dapp
pnpm install
pnpm dev
```

Use `dapp-vue` for the same wallet example in Vue. Both starters prompt for the
directory if omitted in a terminal. In non-interactive use, they default to
`my-canton-app`. The target directory must be new or empty.

Output goes through [LogTape](https://logtape.org/): progress to stdout, errors
to stderr. Pass `--debug` (`-d`) for more detail.

With npm, flags need a `--` separator: `npm create @canton-network -- --help`.

Yarn 4 by default skips versions published in the last 24 hours
(`npmMinimalAgeGate`), so `yarn create` picks up a new release a day later.

## Reusing the CLI in other tools

The package also exports its [Optique](https://optique.dev/) parsers and the
copy step, so other CLIs offer the same arguments and prompts. The Wallet CLI
(`wallet dapp create`) is built this way:

```ts
import { createDapp, dappDirectory } from '@canton-network/create'
import { object } from '@optique/core'

const parser = object({ directory: dappDirectory() })
// ...
await createDapp('react', value.directory)
```

## How the starters were created

The dApp starters began as [create-vite](https://vite.dev/guide/#scaffolding-your-first-vite-project)
output:

```bash
npm create vite@latest react -- --template react-ts
npm create vite@latest vue -- --template vue-ts
```

They were then trimmed to one `tsconfig.json` instead of `tsconfig.app.json`
and `tsconfig.node.json`, without the demo components, assets, and editor or
lint config, with `src/main.*` renamed to `src/index.*`, and with the wallet
example added and styled with Basecoat on Tailwind CSS, with Lucide icons.

They keep create-vite's TypeScript versions. The React starter uses
TypeScript 7, but the Vue starter stays on TypeScript 6: `vue-tsc`, which
type-checks `.vue` files, needs the compiler API that TypeScript 7.0 doesn't
ship. To update a starter's toolchain, scaffold the same create-vite template
again and compare its `package.json` and TypeScript config with the starter's.

## Adding a template

1. Add the template directory under `src/templates/`, e.g. `src/templates/dapp/react`.
   Name the starter's `.gitignore` file `_gitignore` so npm includes it when
   publishing. The CLI restores its name when copying.
2. Register it in `createConfig.templates` in `package.json`, pointing at its
   built copy under `dist/templates/`:

    ```json
    {
        "name": "dapp-react",
        "description": "React dApp",
        "template": "./dist/templates/dapp/react"
    }
    ```

3. For a dApp starter, add its directory name to `dappTemplates` in
   `src/cli/parser.ts`. This adds the `dapp-<name>` command. Wire any other
   kind of template as a command in `src/cli/`. Vite+ reads
   `createConfig.templates` directly.

The build copies `src/templates/` to `dist/templates/` without build output,
installed dependencies, copyright headers, or the `nx` key in `tsconfig*.json`
files, and only `dist/` is published. The `nx` key stays in the source starters
so `nx sync` doesn't add project references to the workspace SDKs. Headers are
matched for any year, and the build fails if one remains, for
example after its wording changes. Both the CLI and Vite+ copy the starters
from `dist/templates/` without variable substitution, so run the build before
trying a template change locally.
