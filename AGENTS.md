# Agent notes

- This is a DeepSeek Harness client plugin. `client.js` is the browser bundle
  and has no build step; `index.js` is a deliberately empty host half.
- Before changing what the plugin reads from the host, or when a host API looks
  missing, read `docs/dsh-client-api.md` first.
- `npm test` runs the whole suite and needs no install.
