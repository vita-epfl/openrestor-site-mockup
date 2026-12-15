# OpenRestor site mockup

Standalone visual prototype created for the local-evaluation redesign. Open `index.html` in a browser. It uses fictional data and does not connect to OpenRestor, create accounts, upload audio, calculate metrics, publish scores or implement the API. All interactions are simulated. Google Fonts are optional; the interface falls back to system fonts when offline.

Pages: public home, workspace overview, model cards, a private model version, datasets, leaderboard with model/track/version filters, anonymous listening simulation, private studies, and API overview. This folder is separate from the OpenRestor project.

The model card’s **Restored audio** tab includes three credited CC BY Free Music Archive excerpts, synthetic noise examples, and actual FFmpeg `afftdn` denoising examples. These are DSP demonstrations and are not outputs of the fictional model. See `audio/attribution.json` for source links, licences and modifications.

## Reworked app (`designs/`)

`designs/` holds the same app as the mockup above, with the same features, in one simpler look. Every page uses `designs/app.css` and `designs/core.js`: the left sidebar of the original mockup (Home; Community: Arena, Leaderboard; Resources: Datasets; Workspace: My models, Listening studies; Account & tools), a slim bar above the page with where you are, a Download data button that picks a dataset, then its files, and your account, tinted pads that choose what to hear, and one common player that plays it and names it. In the arena the vote is the player's first row; on the bench a dark band shows where the model stands. Below 980 px wide the sidebar becomes a drawer behind the menu button. Pages are kept short. The home page, the workspace and the datasets page add a research layer from `app.css`: sections under an ink rule, a strip of key numbers, hairline tables and captioned figures, with monospace labels.

Public pages:

- `designs/index.html`: home, with a spectral artwork link into the arena, dataset downloads, benchmark figures, current standings and participation steps.
- `designs/about.html`: the project: what you can do on the site, who makes it, funding, data and licences, contact and how to cite it (BibTeX).
- `designs/privacy.html`: draft privacy notice (what is kept, why, who sees it, how long, cookies, your rights).
- `designs/versus.html`: the arena and listening-study player. The source cards select Degraded input, A or B. The degraded plot is centered above the two restoration plots. All three plots have the same width and cover the same time span. To vote, select a restoration and confirm it, or choose a tie. During blind voting the restoration cards share an illustrative plot. When the identities are visible, the cards use each restoration's own mel spectrogram. The shared player lists the clip's title, artist, licence and source.
- `designs/leaderboard.html`: a wide sortable table of published versions with search, track and model filters. It starts with Preference, Zimtohrli, RMMSNR, SI-SDR, Log-mel distance, MAD, KAD, ViSQOL, Audiobox PQ and FADTK vs. clean. Up to 14 metric columns can be shown. On smaller screens the model column stays visible during horizontal scrolling. Best values are bold within comparable groups.
- `designs/leaderboard.html?view=workspace`: My leaderboard uses the same filters for results in the signed-in browser workspace. It includes private and published versions, marks pilot and demo results, and links to each card's selected degradation.
- `designs/model.html?id=<key>`: the public model card, focused on fixed paired audio and available model resources, with all metrics available through a separate dialog. Result previews use the same layout, with identifying details omitted when anonymized.
- `designs/datasets.html`: three cards explain the audio contents. Synthetic Simple pairs clean excerpts with 19 separate classes, Synthetic Multiple Blind pairs clean excerpts with one set of combined degradations, and Live Real contains only naturally degraded recordings. The synthetic cards include sample and full-downloader ZIPs, links by split and credited clean/degraded listening examples. Live Real links to Internet Archive examples, manifests, credits and a reconstruction script.
- `designs/signin.html`: sign in or create an account, or "Try it with a demo account". Preview only: the password is never read or stored.

Workspace pages (they send you to sign in first):

- `designs/workspace.html`: the user's own view. A row of numbers (model versions, complete results, listener votes, best preference), then one card per model version, tinted by who can hear it. The top half (track, name, status, clips, metrics, votes) opens the model card. Under it, Open comes first, then Share result and Create listening study (or Upload results when results are missing), then quiet links (update results, download files, new version, card details). Publish and Delete sit apart at the far end, each behind a confirmation, because neither can be taken back; a published card shows Unpublish there. New model card sits in the page head. Datasets and studies have their own pages in the sidebar.
- `designs/bench.html?card=<id>`: the private model card, focused on the fixed list of Test audio pairs, with all metrics in a separate dialog. Share result offers a named or anonymized read-only preview. Download results covers the card files.
- `designs/studies.html`: create a blind A/B study, share its preview link, and follow choices until a study preference score appears. The demo needs three choices, one per clip. Its score is the percentage of preference points for the selected model, with half credit for a tie.
- `designs/tools.html`: API and CLI, API keys, what stays manual.
- `designs/account.html`: profile, password, shared links (revoke), download my data, unpublish, delete data, delete account, sign out.

Every page ends with a one-line footer: "OpenRestor · made by VITA, EPFL", linked to the lab's website. About, contact and the privacy notice are reached from the sidebar's About link. Facts not known yet (funder, team, contact, hosting location) are marked as dashed placeholders on About.

Rules the blind view follows:

- The clean test audio is never published or played. Participants upload only their restored audio; OpenRestor computes SI-SDR and log-mel distance against the clean set it keeps, so metrics are not self-reported. Live Real has no matched clean version, so only listening counts there.
- Nothing on screen is drawn from the audio, and no names, metrics, ratings or listener splits are shown, until the session is finished.
- The comparison setup has three independent switches: the degraded input, "It's a tie", and a short listen before voting (one second each for A and B). With the first two off, listeners get A and B and must choose. There is no "Both are bad". The study keeps the setup chosen at creation. The arena and the private comparison bench accept `?input=0&tie=0&listen=0`.

The account, model cards, studies, links and your own blind picks are kept for the browser tab only (`sessionStorage`), so creating a card, uploading and publishing carry from page to page and a published card appears on the leaderboard. Share result opens a read-only model card with the audio and metrics. Share listening study opens the blind voting page. Both demo links use the state in the current browser tab.

They load `designs/data.js` and `designs/core.js` as scripts, so serve the folder over HTTP rather than opening the files directly:

```bash
python3 -m http.server 4173 --bind 127.0.0.1
```

Then open `http://localhost:4173/designs/`.

`scripts/create_design_assets.mjs` (Node, needs FFmpeg) generates the extra audio and `designs/data.js`. For each excerpt it renders three more FFmpeg stand-ins (`afftdn` at 40 dB, `afwtdn`, a 4 kHz low-pass), then measures every version: SI-SDR and log-mel distance against the reference, integrated loudness, alignment lag, a mel spectrogram and waveform peaks. Those numbers, the audio and the spectrograms are real. Model names, ratings, listener votes, reviewers and their notes are fictional, and nothing is uploaded or saved.

## Spectral artwork

The home artwork is adapted from a 30-second excerpt of [Cantiga 99 Poor Widow by CHASMA](https://www.jamendo.com/track/1425687), licensed [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). The three inputs are the xband degradation, its ACE-Step 1.5 SFT restoration at 30 steps, and its Stable Audio 3 restoration at one step. The colors, grid, and frequency scaling are illustrative.

Regenerate the WebP textures with FFmpeg, NumPy, SciPy and Pillow installed:

```bash
python scripts/create_spectral_art.py degraded.flac ace-step-restored.flac stable-audio-restored.flac
```

The Arena uses the 400-frame, 64-band mel data already computed from its demo audio by `scripts/create_design_assets.mjs`. The Inferno palette shows relative energy on a shared −45 to 0 dB scale. For a production upload service, start with precomputing the official degraded clips once and generating the restored previews after WAV validation. Use a fixed time and frequency grid and power scale within a comparison. Cache results by audio content hash and renderer version.

## Model-card listening and metrics

Each model name and version has one workspace card per track. Its title includes SSI, SSB, SMB or LR. Simple tracks collect results by degradation on that card. Create a card with an export, then add or update results from the same card. Select one ZIP and JSON per class, several pairs, or the folder containing the exports. The uploader matches batches by run ID. SSB exports with recorded fingerprints must agree on the model adapter and declared checkpoint. SSI can report a different expert for each class.

The leaderboard adds a degradation filter after selecting SSI or SSB. A class result can be listed once its Test outputs and full Evaluation report are available. Overall requires 19 complete classes with the same release and metric pack. It reports equal-weight means for metrics present in every class, with distributional metrics and preference left blank unless globally evaluated. Demo rows illustrate the supported scopes with fictional values. The SonicFlow SSB v1.4 demo includes 10 fixed Test listening pairs in each of the 19 classes, with the same FFmpeg denoiser throughout. Participant listening previews in this browser still cover Noise and SMB.

To rebuild SonicFlow’s class audio, run `python scripts/create_model_listening_examples.py --complete-sonicflow` with FFmpeg installed. The script reads only the selected degraded excerpts from the official Test TARs, checks their published hashes, and attributes each excerpt using the existing CC BY catalog. It retains the existing Noise MP3s and uses stereo Opus for the additional classes.

Legacy class cards keep their state, links and audio. Additional results can be added to an existing card. Cards created under the older class-level grouping stay separate when their provenance cannot establish that they belong to the same model system.

All metric values on the built-in model cards and leaderboard rows are fictional. The preference score illustrates the arena's rating based on blind A/B choices. Listening studies show the number of responses and their own preference score. The model-card player shares the arena's transport styles and keeps the playback position when switching between versions of the same clip.

New workspace cards use a structured `v0.0` to `v9.9` version list. A model may reuse the same version across tracks or classes, with one card per model, version, track and class.

The fixed listening list uses ten attributed CC BY Test IDs from the December 14 synthetic release. Synthetic Simple uses Noise and Synthetic Multiple Blind uses its own degraded renders of the same IDs. The list and verified source hashes are recorded in `designs/test-listening-data.js`. The previews are 30-second MP3s. Each source link and license is listed next to the clip, and the generated restorations are identified as DSP stand-ins. Clean Test audio is absent from the new assets. Other tracks and classes have no fixed listening list in this preview.

Model owners select `restored_test.zip` and `evaluation_metrics.json` from the same export when creating a card or updating its results. The uploader detects the track and class from the file metadata, checks the run ID and model fingerprint, checks coverage against the released Test and Evaluation IDs, and streams the ZIP SHA-256. It rejects track or class changes to an existing card. Reports explicitly marked as pilots can create private cards and are blocked from publication. The mockup stores only the selected listening excerpts in this browser's IndexedDB. The native scorer validates the PCM WAV format of all Test entries.

`designs/submission-release.js` contains the source IDs for the supported synthetic release. Regenerate both lists from the canonical published split manifests when adding a release. The ZIP checksum runs in the browser using the vendored MIT-licensed `js-sha256` v0.11.1. No external checksum service is used.

A synchronized, unnormalized player switches between the degraded input and the corresponding restoration without resetting playback. Preview links depend on the current tab's saved workspace, including anonymized links. The latter hide names, versions, team and provenance from the result view.

The display metric catalog lives in `designs/evaluation-metrics.js`. Imported summaries retain the release, metric pack and item counts. The display shows restored values, including score-pack fields under `distributional`. The leaderboard marks best values among comparable entries from the same track and class, with demo scores kept apart from imported scores. The native expanded scorer exports MAD as the negative logarithm of the [MAUVE score](https://github.com/i-need-sleep/mad), with lower values preferred. Zimtohrli and KAD are distances, while ViSQOL uses a MOS scale. Unreported values remain blank. To regenerate preview audio, pass the Test attribution JSON to `scripts/create_model_listening_examples.py`.
