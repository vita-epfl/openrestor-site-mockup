# OpenRestor site mockup

Standalone visual prototype created for the local-evaluation redesign. Open `index.html` in a browser. It uses fictional data and does not connect to OpenRestor, create accounts, upload audio, calculate metrics, publish scores or implement the API. All interactions are simulated. Google Fonts are optional; the interface falls back to system fonts when offline.

Pages: public home, workspace overview, model cards, a private model version, datasets, leaderboard with model/track/version filters, anonymous listening simulation, private studies, and API overview. This folder is separate from the OpenRestor project.

The model card’s **Restored audio** tab includes three credited CC BY Free Music Archive excerpts, synthetic noise examples, and actual FFmpeg `afftdn` denoising examples. These are DSP demonstrations and are not outputs of the fictional model. See `audio/attribution.json` for source links, licences and modifications.

## Reworked app (`designs/`)

`designs/` holds the same app as the mockup above, with the same features, in one simpler look. Every page uses `designs/app.css` and `designs/core.js`: the left sidebar of the original mockup (Home; Community: Arena, Leaderboard; Resources: Datasets; Workspace: My models, Listening studies; Account & tools), a slim bar above the page with where you are, a Download data button that picks a dataset, then its files, and your account, tinted pads that choose what to hear, and one common player that plays it and names it. In the arena the vote is the player's first row; on the bench a dark band shows where the model stands. Below 980 px wide the sidebar becomes a drawer behind the menu button. Pages are kept short. The home page, the workspace and the datasets page add a research layer from `app.css`: sections under an ink rule, a strip of key numbers, hairline tables and captioned figures, with monospace labels.

Public pages:

- `designs/index.html`: home, one short page: the question, the way into the arena (Fig. 1) and a button to download the datasets, the benchmark in numbers, then two numbered sections side by side: 01 current standings (top of the leaderboard as a table) and 02 how to take part.
- `designs/about.html`: the project: what you can do on the site, who makes it, funding, data and licences, contact and how to cite it (BibTeX).
- `designs/privacy.html`: draft privacy notice (what is kept, why, who sees it, how long, cookies, your rights).
- `designs/versus.html`: the arena, and the page listening study links open. Blind A/B. The A and B pads only choose what the player plays; the vote buttons are the first row of the player, right under the pads and away from the bottom edge. A plum pad above A and B, with its own listen disc, plays the degraded input, the damaged recording both models restored (optional, key D). The arena never plays the clean reference, so the clean set does not have to be published. Under the pads, the player shows the track like a music player: cover, title and artist, "30 s excerpt", the licence and the source, with the loudness-match and setup switches at its right. The site footer sits under the player.
- `designs/leaderboard.html`: published models ranked by blind preference, with search, a track filter and "Latest version only". Models without enough votes show "Pending". Every row (and every name in the home page's standings) opens that version's public card.
- `designs/model.html?id=<key>`: the public card of one published version. Team, track and class, preference rank, votes, mean SI-SDR and log-mel distance, then a named listening block: the degraded input and this model as two pads on one player, with the per-clip metrics on the model's pad. Below: source code, weights and paper links, and every published version of the model. Your own published version adds "Open in my workspace". Blind voting stays in the arena.
- `designs/datasets.html`: one card per dataset, each on its own: key facts (audio, size, training pairs, clip length), its tracks, its degradations (the 19 classes for Synthetic Simple; hidden combinations for Multiple Blind; real, unlabelled damage for Live Real), direct sample and full-downloader ZIPs for the synthetic datasets, separate archive links per split, and Live Real manifests, credits and reconstruction script and a figure showing how its test inputs are made. Synthetic Simple's figure adds a real mel spectrogram of one degraded test input. No clean reference is shown. Each synthetic dataset has two credited 30-second Train and Validation listening pairs with synchronized Clean and Degraded playback. Live Real’s listening examples link to two full recordings on Internet Archive.
- `designs/signin.html`: sign in or create an account, or "Try it with a demo account". Preview only: the password is never read or stored.

Workspace pages (they send you to sign in first):

- `designs/workspace.html`: the user's own view. A row of numbers (model versions, complete results, listener votes, best preference), then one card per model version, tinted by who can hear it. The top half (track, name, status, clips, metrics, votes) opens the model card. Under it, Open comes first, then Share result and Create listening study (or Upload results when results are missing), then quiet links (update results, download files, new version, card details). Publish and Delete sit apart at the far end, each behind a confirmation, because neither can be taken back; a published card shows Unpublish there. New model card sits in the page head. Datasets and studies have their own pages in the sidebar.
- `designs/bench.html?card=<id>`: one model card. Before an upload it asks for the results. After it, four pads (yours and three others) plus the degraded input, all on one player; the clean audio is never played; switching pad is the comparison. "Spectrogram" grows the timeline into the spectrogram of whatever is playing. On a short screen the pads go compact (score and name) while the spectrogram is open. Reviewer notes are pins on the timeline. The player and site footer are the same as the arena's. The row under the top bar holds Card details, Upload results, Share result, Create listening study and Publish (source code required, weights and paper optional).
- `designs/studies.html`: create a blind A/B study, share its preview link, and follow choices until a study preference score appears. The demo needs three choices, one per clip. Its score is the percentage of preference points for the selected model, with half credit for a tie.
- `designs/tools.html`: API and CLI, API keys, what stays manual.
- `designs/account.html`: profile, password, shared links (revoke), download my data, unpublish, delete data, delete account, sign out.

Every page ends with a one-line footer: "OpenRestor · made by VITA, EPFL", linked to the lab's website. About, contact and the privacy notice are reached from the sidebar's About link. Facts not known yet (funder, team, contact, hosting location) are marked as dashed placeholders on About.

Rules the blind view follows:

- The clean test audio is never published or played. Participants upload only their restored audio; OpenRestor computes SI-SDR and log-mel distance against the clean set it keeps, so metrics are not self-reported. Live Real has no matched clean version, so only listening counts there.
- Nothing on screen is drawn from the audio, and no names, metrics, ratings or listener splits are shown, until the session is finished.
- The comparison setup has three independent switches: the degraded input, "It's a tie", and a short listen before voting (3 seconds of A and of B). With the first two off, listeners get A and B and must choose. There is no "Both are bad". The study keeps the setup chosen at creation. The arena and the private comparison bench accept `?input=0&tie=0&listen=0`.

The account, model cards, studies, links and your own blind picks are kept for the browser tab only (`sessionStorage`), so creating a card, uploading and publishing carry from page to page and a published card appears on the leaderboard. Share result opens a read-only model card with the audio and metrics. Share listening study opens the blind voting page. Both demo links use the state in the current browser tab.

They load `designs/data.js` and `designs/core.js` as scripts, so serve the folder over HTTP rather than opening the files directly:

```bash
python3 -m http.server 4173 --bind 127.0.0.1
```

Then open `http://localhost:4173/designs/`.

`scripts/create_design_assets.mjs` (Node, needs FFmpeg) generates the extra audio and `designs/data.js`. For each excerpt it renders three more FFmpeg stand-ins (`afftdn` at 40 dB, `afwtdn`, a 4 kHz low-pass), then measures every version: SI-SDR and log-mel distance against the reference, integrated loudness, alignment lag, a mel spectrogram and waveform peaks. Those numbers, the audio and the spectrograms are real. Model names, ratings, listener votes, reviewers and their notes are fictional, and nothing is uploaded or saved.
