# Splice Portfolio

The Splice Portfolio is a dApp for managing token standard assets and allocations. The app is a static single-page application that can be hosted anywhere. It allows you to connect to your own Wallet Gateway, or any CIP-103 compatible wallet, to sign transactions.

**NOTE:** You currently need to supply `amulet.validatorUrl` for Canton Coin (Amulet) operations.

There are two supported ways of running an instance the app UI:

1. Docker: `ghcr.io/digital-asset/splice-portfolio/docker/splice-portfolio`
2. Helm: `ghcr.io/digital-asset/splice-portfolio/helm/splice-portfolio`

The official images are hosted on GitHub Container Registry. We don't use latest tags, so check the release pages to see the latest tag:

- https://github.com/digital-asset/wallet-gateway/pkgs/container/splice-portfolio%2Fdocker%2Fsplice-portfolio
- https://github.com/digital-asset/wallet-gateway/pkgs/container/splice-portfolio%2Fhelm%2Fsplice-portfolio

It is also possible to host the UI directly on any webserver by downloading the NPM package (`@canton-network/example-portfolio`) and serving the files from `dist/`.

## Configuration

The app uses a simple configuration file, `config.json`. `amulet.validatorUrl` must point to a Validator API accessible to your browser using the same authentication setup as the Wallet Gateway user.

```json
{
    "amulet": {
        "validatorUrl": "http://localhost:2000/api/validator",
        "registry": "http://scan.localhost:4000/registry/"
    },
    "token": {
        "validatorUrl": "http://localhost:2000/api/validator",
        "registries": [
            {
                "name": "DA Registry",
                "partyId": "operator::1234567890",
                "url": "https://apps.da.com/registrar/operator::1234567890/"
            }
        ]
    }
}
```

- `amulet.registry` points to the Amulet/Scan registry endpoint.
- `token.validatorUrl` points to the Validator API used for token-standard operations.
- `token.registries` points to Token Standard registry APIs.
    - Registry names are optional.
    - Registry `partyId` values are optional.
    - When a registry omits `partyId`, the app discovers the registry admin party from the registry metadata endpoint.
- Configured registries from `amulet.registry` and `token.registries` are combined with registries saved in browser storage, with saved entries overriding matching configured parties.

## Network defaults

[config.json](config.json) is one file for DevNet, TestNet, and MainNet. It has placeholder URLs and an empty registry list, so the defaults do not name Canton Coin or any other asset. Copy it to the `config.json` you mount, set both `validatorUrl` values to your Validator API, and set `amulet.registry` to the Scan URL for the network you use. `https://validator.example.invalid` does not resolve.

Add registries in Settings. The UI lists every configured registry, and you can remove any you do not need. This repo does not publish validator URLs or asset registries for these networks.

## Deployment

### Docker

To start the UI with Docker, copy [config.json](config.json) into your chosen directory and set both `validatorUrl` values. Then, run the container:

```sh
docker run --rm \
    -p 3333:8080 \
    -v "config.json:/usr/share/nginx/html/config.json:ro" \
    ghcr.io/digital-asset/splice-portfolio/docker/splice-portfolio:v1.17.0
```

### Helm

With Helm, the configuration can be set directly as Helm chart values:

```yaml
# values.yaml

image:
    repo: ghcr.io/digital-asset/splice-portfolio/docker
    tag: 'v1.17.0'

config:
    amulet:
        validatorUrl: 'http://localhost:2000/api/validator' # @schema required
        registry: 'http://scan.localhost:4000/registry/' # @schema required
    token:
        validatorUrl: 'http://localhost:2000/api/validator' # @schema required
        registries:
            - url: 'https://registry.example.com' # @schema required
              name: '' # (optional)
              partyId: 'party-hint::fingerprint' # (optional)
```

For DevNet, TestNet, or MainNet, start from [config.json](config.json) instead of the localhost values, then delete any registry you do not need in Settings.

```sh
helm upgrade --install portfolio ghcr.io/digital-asset/splice-portfolio/helm/splice-portfolio:1.17.0 -f values.yaml
```

## Use

The UI is accessible on http://localhost:3333.

Registries from the mounted `config.json` show up in Settings. A registry saved in the browser overrides a configured party with the same id.
