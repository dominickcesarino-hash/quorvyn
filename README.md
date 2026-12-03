# Quorvyn

A free personal AI assistant website, powered by Google's free Gemini API.

- `index.html` is the chat page.
- `netlify/functions/chat.mjs` is the small server piece that keeps your API key secret.

## Setup ($0, no credit card)

1. Get a free Gemini API key at aistudio.google.com (don't add billing).
2. Upload this folder to a GitHub repository.
3. In Netlify, choose "Import an existing project", pick the repository, and deploy.
4. In Netlify, go to Site configuration > Environment variables and add `GEMINI_API_KEY`.
5. Redeploy. Rename the site to `quorvyn` to get quorvyn.netlify.app.

Settings such as the model and the reply length are at the top of `chat.mjs`.
To use a different model, add a `GEMINI_MODEL` environment variable in Netlify.
Updated

## Quorvyn is now a downloadable file

- `index.html` is the download page shown at quorvyn.pages.dev.
- `app/quorvyn.html` is the app's source. Run `node scripts/build-file.mjs` after changing it (or `lib/prompt.js`) to rebuild `download/Quorvyn.html`, the file people download.
- `lib/prompt.js` is Quorvyn's "brain" (instructions and features), shared by the server and the file's own-key mode.
- The server (`functions/api/`) still runs at quorvyn.pages.dev: it keeps the Gemini key secret, makes voice clips, and sends new-account alerts. The file talks to it by its full address.

### Daily AI allowances

Set in `lib/limits.js` (per day, midnight Eastern): guests 15 AI chat messages, 5 extras, 5 voice replies; signed-in members 40 / 20 / 20. The admin is unlimited. Messages and group chats with people never count.
Counts are kept in a free Cloudflare D1 database bound to the Pages project as `DB`. Until it's added, nobody is limited.
People who run out can paste their own free Gemini key in the app (⚡ AI left today & your own key). It stays on their device, calls Google directly, and keeps half of its daily allowance for chat.

### Accounts: username and password

People sign up with a name, a username and a password, and stay signed in on that device until they sign out.
Behind the scenes a username becomes the private login address `username@quorvyn.invalid` (`.invalid` can never be a real domain, so no email can ever reach it).
Older accounts made with a real email still sign in by typing their email. Username accounts can't reset a forgotten password, and their username can't be changed because it's their login.

### Chat (💬): #everyone, group chats and DMs

A Discord-style chat: a sidebar with **#everyone** (a live public chat for all signed-in members), group chats (up to 20 people) and DMs.
Safety for #everyone: 5-second slow mode and 500-character messages (enforced by Firebase rules), banned users can't post, nobody can post under someone else's username, 🚩 report, 🚫 block (hides that person on your device), and the admin can delete any message and handle reports in the admin panel.
#everyone, slow mode and reports need the extra rules at the bottom of `firebase-chat-rules.txt` (with your user ID filled in).

### Midnight design: Home, Chat, AI, Study, Browse

Quorvyn opens on **Home** with a left icon bar (a bottom tab bar on phones): Home (live #general, your to-dos and countdowns, DMs, study decks), Chat (#general, groups, DMs), AI (the assistant), Study (all study tools) and Browse.
Browse shows Wikipedia articles inside Quorvyn (links between articles stay inside), opens websites inside Quorvyn when the site allows it, and sends web searches to Google, DuckDuckGo or Bing in a new tab. Pages are never routed through Quorvyn's server.

