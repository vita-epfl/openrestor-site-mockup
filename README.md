# OpenRestor site mockup

Standalone visual prototype created for the local-evaluation redesign. Open `index.html` in a browser. It uses fictional data and does not connect to OpenRestor, create accounts, upload audio, calculate metrics, publish scores or implement the API. All interactions are simulated. Google Fonts are optional; the interface falls back to system fonts when offline.

Pages: public home, workspace overview, model cards, a private model version, datasets, leaderboard with model/track/version filters, anonymous listening simulation, private studies, and API overview. This folder is separate from the OpenRestor project.

The model card’s **Restored audio** tab includes three credited CC BY Free Music Archive excerpts, synthetic noise examples, and actual FFmpeg `afftdn` denoising examples. These are DSP demonstrations and are not outputs of the fictional model. See `audio/attribution.json` for source links, licences and modifications.

## Reworked app (`designs/`)

`designs/` holds a simpler version of the app, separate from the mockup above. Every page uses the same look (`designs/app.css`) and the same parts: tinted pads choose what to hear, one common player plays it and names it, a dark band holds the decision or the summary.

- `designs/index.html`: home.
- `designs/versus.html`: the arena, and the page every review link opens. Blind A/B. The A and B pads only choose what the player plays; the vote buttons are in the dark band. An optional "Target audio" button (the clean original) sits under A and B.
- `designs/leaderboard.html`: published models ranked by blind preference. A row is also a pad: click it to hear that model.
- `designs/bench.html`: the private page after uploading a model. Four pads (yours and three others) plus the noisy input and the target audio, all on one player; switching pad is the comparison. "Spectrogram" grows the timeline into the spectrogram of whatever is playing. Reviewer notes are pins on the timeline. "Judge blind" opens the arena on your model against the last rival you listened to.

Rules the blind view follows:

- Nothing on screen is drawn from the audio, and no names, metrics, ratings or listener splits are shown, until the session is finished.
- The comparison setup has four independent switches: target audio, "It's a tie", "Both are bad", and a short listen before voting (3 seconds of A and of B). With the first three off, listeners get A and B and must choose. The setup is in the Setup button and in the Share for review dialog, and `versus.html` accepts it as `?target=0&tie=0&bad=0&listen=0`.

Sharing, publishing and your own blind picks are kept for the browser tab (`sessionStorage`), so publishing on the bench adds your model to the leaderboard.

They load `designs/data.js` and `designs/core.js` as scripts, so serve the folder over HTTP rather than opening the files directly:

```bash
python3 -m http.server 4173 --bind 127.0.0.1
```

Then open `http://localhost:4173/designs/`.

`scripts/create_design_assets.mjs` (Node, needs FFmpeg) generates the extra audio and `designs/data.js`. For each excerpt it renders three more FFmpeg stand-ins (`afftdn` at 40 dB, `afwtdn`, a 4 kHz low-pass), then measures every version: SI-SDR and log-mel distance against the reference, integrated loudness, alignment lag, a mel spectrogram and waveform peaks. Those numbers, the audio and the spectrograms are real. Model names, ratings, listener votes, reviewers and their notes are fictional, and nothing is uploaded or saved.
