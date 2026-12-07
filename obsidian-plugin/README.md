# jshaw.dev paper — Obsidian plugin

Sends the notes in your learning folder(s) to the jsh4w.dev backend, so the
morning paper's **course** section ("GPU modelling and verification") can
build on what you are studying. It uses Obsidian's
[Vault API](https://docs.obsidian.md/Reference/TypeScript+API/Vault): notes
are sent on start-up if they changed since last time, and ten seconds after you
edit, rename or delete one. Only notes inside the folders you choose leave the
vault.

## Set up

1. Make a long random token and give it to the Worker:
   `cd backend && npx wrangler secret put OBSIDIAN_PUSH_TOKEN`
2. Copy this folder (`manifest.json` and `main.js`) into your vault as
   `.obsidian/plugins/jshaw-paper/`.
3. In Obsidian: Settings → Community plugins → turn on **jshaw.dev paper**.
4. In its settings, enter the backend address, the same token, and your
   learning folder(s), e.g. `Learning, Courses/GPU`. Press **Resend all**.

`/paper` then shows how many notes the paper has. It works on mobile too, as
long as the plugin folder syncs to the phone's vault.
