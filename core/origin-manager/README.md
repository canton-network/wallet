# @canton-network/core-origin-manager

Origin handshake and guarded `postMessage` helpers for cross-window communication in the browser. Two windows exchange a handshake to learn each other's origin, and afterwards only post messages addressed to origins they trust.

## Installation

```sh
pnpm add @canton-network/core-origin-manager
```

## Handshake flow

1. The parent calls `postMessage(message, childOrigin)` for an origin it doesn't trust yet. It queues the message and posts `SPLICE_WALLET_BROADCAST_ORIGIN` every 500 ms to **its own window**, addressed to `childOrigin`, for up to 10 seconds by default (see `handshakeTimeoutMs` under [Shared options](#shared-options)).
2. The child accepts the handshake only if it comes from its parent window and, when `isOriginAllowed` is set, from an origin that passes it. It trusts the parent's origin, replies with `SPLICE_WALLET_BROADCAST_ORIGIN_ACK` through the parent window, stops listening and delivers any queued messages.
3. The parent accepts the ACK only from an origin it is polling (or already trusts), trusts it, stops polling and sends the queued messages in order.
4. From then on both sides only post messages addressed to trusted origins.

Because the parent posts to its own window, the child must receive messages on that window, e.g. a content script on the same page created with `parentWindow: window`. The parent holds no reference to a popup or iframe, so a child in another window never receives the handshake.

The browser only delivers a `postMessage` whose target origin matches the receiving window's origin. The handshake is posted to the parent's own window, so `childOrigin` must be the parent page's own origin (`window.location.origin`). With any other origin the handshake is dropped, and the parent polls until the handshake timeout passes. A content script already has the page's origin as its `location.origin`, so this is the origin it ACKs with.

```mermaid
sequenceDiagram
    participant Parent as Parent<br/>(ParentWindowOriginManager)
    participant Win as Parent's window
    participant Child as Child<br/>(ChildWindowOriginManager)

    Parent->>Parent: postMessage(message, childOrigin)<br/>childOrigin not trusted yet
    loop Every 500 ms until ACK (at most 10 s by default)
        Parent->>Win: postMessage({ type: BROADCAST_ORIGIN, origin: parentOrigin }, childOrigin)
    end
    Win-->>Child: message event
    Child->>Child: check schema, event.origin === payload origin,<br/>event.source === parentWindow, isOriginAllowed(origin)
    Child->>Child: trust parentOrigin
    Child->>Win: parentWindow.postMessage({ type: BROADCAST_ORIGIN_ACK, origin: childOrigin }, parentOrigin)
    Child->>Child: removeListener(), send queued messages
    Win-->>Parent: message event
    Parent->>Parent: check schema, event.origin === payload origin,<br/>origin expected or already trusted
    Parent->>Parent: trust childOrigin, stop polling
    Parent->>Win: postMessage(queued messages in order, childOrigin)
```

## API

### Shared options

Both managers accept:

- `trustedOrigins`: origins trusted up front without a handshake, e.g. the page's own origin. Empty strings are ignored.
- `handshakeTimeoutMs`: how long, in milliseconds, the parent polls an origin for an ACK, and the child queues messages waiting for the handshake, before giving up. Defaults to `10_000` (10 seconds). The parent sends its first handshake after 500 ms, so it needs a longer timeout than that. Parent and child each use their own value.
- `logger`: a [LogTape](https://logtape.org) `Logger`. Defaults to `getLogger(['core', 'origin-manager'])`, which logs nothing until your app configures LogTape.
- `userHandshakeCallback(event)`: called with the event of every handshake message the manager accepts, after it trusts the sender's origin. The parent accepts every ACK from an origin it is polling or already trusts, repeats included; the child accepts one handshake.

Both managers provide:

- `assert(origin)`: whether the origin is trusted, either from `trustedOrigins` or from a completed handshake.
- `postMessage(message, origin?)`: send a message (see below).
- `removeListener()`: stop listening for handshakes. The parent also stops polling and discards its queued messages, after which a late ACK is ignored; the child discards its queued messages.

Trust is kept in memory only, so a reload needs a new handshake.

### [ParentWindowOriginManager](./src/parent.ts)

`postMessage(message, origin?)`:

- `origin` trusted: posts the message to this window, addressed to `origin`.
- No `origin`: posts the message to every trusted origin, or skips it with a warning if none is trusted.
- `origin` not trusted: starts the handshake and sends the message once the origin ACKs. Further messages to the same origin while it is being polled are queued and sent in order after the ACK. Messages are cloned when queued. If no ACK arrives within the handshake timeout, polling stops, the queued messages are discarded and a late ACK is ignored. `removeListener()` also discards them.
- `origin` is `'null'` (opaque): refused with a warning. A handshake can't name an opaque origin, and a `'null'` passed in `trustedOrigins` can't be addressed by `postMessage` either.

### [ChildWindowOriginManager](./src/child.ts)

Extra constructor options:

- `parentWindow`: the only window allowed to complete the handshake, and the one messages are sent to. Defaults to `window.opener`. With `null` there is no parent: the manager doesn't listen for a handshake and drops messages.
- `isOriginAllowed(origin)`: decides which parent origins may complete the handshake. **Without it, any page that opens this window can complete the handshake and receive its messages.**

`postMessage(message, origin?)`:

- No `origin` and nothing trusted yet: the message is cloned and queued. Queued messages are sent in order after the handshake. The queue is discarded if no handshake completes within the handshake timeout, counted from the first message, and when `removeListener()` is called.
- No `origin` once an origin is trusted: sent to every trusted origin through the parent window.
- `origin` given: sent only if that origin is trusted. Untrusted targets are rejected with a warning, not queued.

## Usage

### Parent

```typescript
import { ParentWindowOriginManager } from '@canton-network/core-origin-manager'

const originManager = new ParentWindowOriginManager()

// The child runs on this page (e.g. a content script), so its origin is the
// page's own. Starts the handshake if the origin isn't trusted yet and sends
// the message once it completes.
originManager.postMessage({ type: 'greeting' }, window.location.origin)
```

### Child

```typescript
import { ChildWindowOriginManager } from '@canton-network/core-origin-manager'

// Pages allowed to complete the handshake, e.g. the dApps an extension
// trusts. The parent's origin is the page's own origin.
const allowedOrigins = ['https://dapp.example.com']

const originManager = new ChildWindowOriginManager({
    // Defaults to window.opener; a content script on the parent's page
    // passes the page's window instead.
    parentWindow: window,
    isOriginAllowed: (origin) => allowedOrigins.includes(origin),
})

// Queued until the handshake completes, then sent to the parent.
originManager.postMessage({ type: 'response' })
```

## Security considerations

- **Set `isOriginAllowed` on the child.** The handshake only proves which origin the parent window has, not that it should be trusted.
- **The handshake doesn't authenticate the child to the parent.** Parent and child share the page's origin, so any script on the page can send an ACK the parent accepts. What protects the child is `isOriginAllowed` and the check that the handshake comes from `parentWindow`, which stops other windows from completing it.
- **Incoming messages are not checked for you.** The managers guard outgoing messages and handshakes only. In your own `message` listeners, check `assert(event.origin)`, and where possible `event.source`, before acting on a message.
- **Don't trust `'null'`.** Every sandboxed frame, `data:` URL and `file:` page shares the opaque origin `'null'`, so trusting it trusts all of them. Messages can't be sent to it anyway.
- Messages are only posted with a specific target origin, never `'*'`, so a window that navigates elsewhere doesn't receive them.
- Call `removeListener()` when a manager is no longer needed.
