# OpenRestor site mockup

Standalone visual prototype created for the local-evaluation redesign. Open `index.html` in a browser. It uses fictional data and does not connect to OpenRestor, create accounts, upload audio, calculate metrics, publish scores or implement the API. All interactions are simulated. Google Fonts are optional; the interface falls back to system fonts when offline.

Pages: public home, workspace overview, model cards, a private model version, datasets, leaderboard with model/track/version filters, anonymous listening simulation, private studies, and API overview. This folder is separate from the OpenRestor project.

The model card’s **Restored audio** tab includes three credited CC BY Free Music Archive excerpts, synthetic noise examples, and actual FFmpeg `afftdn` denoising examples. These are DSP demonstrations and are not outputs of the fictional model. See `audio/attribution.json` for source links, licences and modifications.

## Reworked app (`designs/`)

`designs/` holds the same app as the mockup above, with the same features, in one simpler look. Every page uses `designs/app.css` and `designs/core.js`: one top bar (Arena, Leaderboard, Datasets, Workspace), tinted pads that choose what to hear, one common player that plays it and names it, and a dark band for the decision or the summary.

Public pages:

- `designs/index.html`: home, how it works, and what the website is, who makes it and who funds it.
- `designs/about.html`: the project: what you can do on the site, who makes it, funding, data and licences, contact.
- `designs/privacy.html`: draft privacy notice (what is kept, why, who sees it, how long, cookies, your rights).
- `designs/versus.html`: the arena, and the page every study or review link opens. Blind A/B. The A and B pads only choose what the player plays; the vote buttons are in the dark band. An optional "Target audio" button (the clean original) sits under A and B.
- `designs/leaderboard.html`: published models ranked by blind preference, with search, a track filter and "Latest version only". It is a page to read: listening happens only in the arena and on your own model card. Models without enough votes show "Pending".
- `designs/datasets.html`: the three datasets with a Download button each (test inputs, manifest, evaluation kit, training pairs), the four tracks and the 19 degradation classes.
- `designs/signin.html`: sign in or create an account, or "Try it with a demo account". Preview only: the password is never read or stored.

Workspace pages (they send you to sign in first):

- `designs/workspace.html`: the user's own view. A dark panel says in plain words where the latest unpublished model is (get the data, run your model, upload results, share or publish) and what each choice does. Each model version is a pad with who can hear it, its restored clips, metrics file and votes, one main action and the others in a quiet row: upload or update results, share for review, publish or unpublish, download files, new version, card details. Each dataset has its tracks, the user's models on it and a Download button.
- `designs/bench.html?card=<id>`: one model card. Before an upload it asks for the results. After it, four pads (yours and three others) plus the noisy input and the target audio, all on one player; switching pad is the comparison. "Spectrogram" grows the timeline into the spectrogram of whatever is playing. Reviewer notes are pins on the timeline. The row under the top bar holds Card details, Upload results, Share result, Share for review and Publish (source code required, weights and paper optional).
- `designs/studies.html`: listening studies: create, share the link, open as a listener, close.
- `designs/tools.html`: API and CLI, API keys, what stays manual.
- `designs/account.html`: profile, password, shared links (revoke), download my data, unpublish, delete data, delete account, sign out.

The reading pages end with one footer: who makes OpenRestor, who funds it, the privacy notice and the last-updated date. Facts not known yet (funder, team, contact, hosting location) are marked as dashed placeholders.

Rules the blind view follows:

- Nothing on screen is drawn from the audio, and no names, metrics, ratings or listener splits are shown, until the session is finished.
- The comparison setup has four independent switches: target audio, "It's a tie", "Both are bad", and a short listen before voting (3 seconds of A and of B). With the first three off, listeners get A and B and must choose. The setup is chosen when creating a study or sharing for review, and `versus.html` accepts it as `?target=0&tie=0&bad=0&listen=0`.

The account, model cards, studies, links and your own blind picks are kept for the browser tab only (`sessionStorage`), so creating a card, uploading and publishing carry from page to page and a published card appears on the leaderboard. Nothing is sent anywhere.

They load `designs/data.js` and `designs/core.js` as scripts, so serve the folder over HTTP rather than opening the files directly:

```bash
python3 -m http.server 4173 --bind 127.0.0.1
```

Then open `http://localhost:4173/designs/`.

`scripts/create_design_assets.mjs` (Node, needs FFmpeg) generates the extra audio and `designs/data.js`. For each excerpt it renders three more FFmpeg stand-ins (`afftdn` at 40 dB, `afwtdn`, a 4 kHz low-pass), then measures every version: SI-SDR and log-mel distance against the reference, integrated loudness, alignment lag, a mel spectrogram and waveform peaks. Those numbers, the audio and the spectrograms are real. Model names, ratings, listener votes, reviewers and their notes are fictional, and nothing is uploaded or saved.
