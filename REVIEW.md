# Review guidance

## What counts as important

Mark a finding important only when this PR's change breaks something for a
real user of the code, and you can name the input or sequence that triggers it.

Who the real users are:

- The Wallet SDK and dApp SDK (`sdk/`) are public: external developers build
  on their documented APIs, so a break in documented usage is important.
- The Wallet Gateway (`wallet-gateway/`) is a product that users and dApps run
  against: breaks in its APIs, UI and stored data are important.
- `core/` packages are used mostly, but not only, by our own packages. Judge
  them by our own usage and their exported, documented API, not by every call
  the types would allow.

These count as breaking a real user, so keep them important:

- Ordinary states that normal use reaches: zero, empty or first-time values,
  a fresh or empty ledger, reconnecting, logging in again.
- Leaks that grow with normal use, or old handlers that keep firing after they
  should have stopped.
- Deleting or overwriting data the code doesn't own, even when its owner is
  outside this repo.

## Trust the types

We trust TypeScript. Don't worry about hypothetical callers passing input that
the types forbid or that no sensible caller would pass. If a type could be
tightened to rule a bad combination out, say so as a nit.

The exception is data that crosses a trust boundary (network, window messages,
tokens, config files): there, missing validation matters. Prefer a zod schema,
as docs/CLEANCODING.md describes.

## Security hardening

Hardening ideas are welcome. Always report them, as a nit at least. Mark one
important only when the PR itself opens a hole that someone can exploit today.

## Races and resilience

A race, or a missing retry on a transient error, is important only if the
damage is real: lost or corrupted data, a wrong party or user, a stuck flow.
If the worst case is a harmless retry or a brief stale read, it is a nit.

## Stacked PRs and follow-ups

We split larger features into stacked PRs, so a PR may be one step of several.
Don't report something as missing when the PR, a commit message, a TODO with an
issue number or a linked issue shows that it is tracked as a follow-up, such as
examples that are not yet updated for a new requirement. If nothing tracks it,
report it.
