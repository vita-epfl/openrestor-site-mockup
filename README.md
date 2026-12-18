# OpenRestor site mockup

Open `index.html` in a browser for the standalone visual prototype. The static site uses fictional data and simulated workspace actions. Run the local demo below to persist uploaded submissions in private S3 storage. Google Fonts are optional and the interface falls back to system fonts when offline.

## Local S3 workspace demo

Install Python 3.10+ and FFmpeg. Configure AWS CLI profiles `openrestor-private-read` and `openrestor-private-write` with read-only and read/write access to the private bucket. Both profiles are read by the backend process.

```bash
python -m pip install -r demo_backend/requirements.txt
python -m demo_backend.server --bucket YOUR_PRIVATE_BUCKET_NAME
```

Open [the local sign-in page](http://127.0.0.1:8766/designs/signin.html) and choose **Try it with a demo account**. A browser cookie grants access to one isolated demo workspace. Signing out or clearing the cookie ends access to that workspace. The demo has no email login or account recovery. The server binds to loopback. When it runs on a remote workstation, forward its port with SSH before opening the page.

1. Create a card with `restored_test.zip` and `evaluation_metrics.json` from the same template export, or upload `submission.zip` to import a complete class package. The template's shared profile selects one Simple class with `degradation_class = "noise"` or all 19 with `degradation_class = "all"`. The server detects the dataset release, track and degradation from each pair and checks their run metadata, SHA-256, coverage and WAV formats. SSI and SSB cards can include several degradation results. The supported upload tracks are SSI, SSB and SMB. The importer supports ZIP64 packages, preserves other classes and replaces results for a class that is uploaded again.
2. Listen to the ten fixed Test pairs for the selected result. Download the original files from the workspace. The originals and previews are private objects under the `openrestor-demo/` prefix. The backend authorizes and streams each playback request. It stores card metadata, links and study votes in SQLite under `.demo-data/` by default.
3. **Share result** creates a revocable read-only link and can hide the model name and resources. **Publish** adds complete results to the leaderboard and makes their listening pairs accessible without a session on this instance. Pilot reports remain accessible through the workspace and private links. Account revokes result links. Unpublish removes public access. Partner invitations require access to the same running instance.
4. **Create listening study** compares two compatible uploaded results or one upload against the bundled DSP baseline. Choose 10, 25, 50, 100 or a custom number of comparisons per listener, up to the common Test coverage. The bundled baseline has ten excerpts. Each listener gets a random order without repeated excerpts and randomized A/B assignments. Return to the link in the same browser within 30 days to resume. Votes and preference scores stay in the owner's Listening studies page. A tie counts as half a preference point. Close a study to stop access and voting.

The model card keeps its ten fixed listening pairs. Studies can use all 100 submitted Test restorations, including earlier uploads, by reading individual ZIP members through S3 byte ranges. A bounded cache holds recently decoded audio. A degraded reference is offered for the ten excerpts bundled with this demo. Existing studies retain their original three-comparison length.

Generate a synthetic upload fixture with `python -m demo_backend.smoke_test --fixture /path/to/fixture` after installing `httpx`. Its metrics are fabricated and flagged as a private pilot. Run `python -m demo_backend.smoke_test --bucket YOUR_PRIVATE_BUCKET_NAME` to check the full flow with temporary synthetic uploads in S3 and verify their cleanup.

The loopback demo uses browser-scoped workspace credentials. Production identity, public hosting, and participant API keys remain separate integration work.

Pages: public home, workspace overview, model cards, a private model version, datasets, leaderboard with model/track/version filters, anonymous listening simulation, private studies, and API overview. This folder is separate from the OpenRestor project.

The model card’s **Restored audio** tab includes three credited CC BY Free Music Archive excerpts, synthetic noise examples, and actual FFmpeg `afftdn` denoising examples. These are DSP demonstrations and are not outputs of the fictional model. See `audio/attribution.json` for source links, licences and modifications.

## Reworked app (`designs/`)

`designs/` holds the same app as the mockup above, with the same features, in one simpler look. Every page uses `designs/app.css` and `designs/core.js`: the left sidebar of the original mockup (Home; Community: Arena, Leaderboard; Resources: Datasets; Workspace: My models, Listening studies; Account & tools), a slim bar above the page with where you are, a Download data button that picks a dataset, then its files, and your account, tinted pads that choose what to hear, and one common player that plays it and names it. The Arena separates playback from voting. On the bench a dark band shows where the model stands. Below 980 px wide the sidebar becomes a drawer behind the menu button. Pages are kept short. The home page, the workspace and the datasets page add a research layer from `app.css`: sections under an ink rule, a strip of key numbers, hairline tables and captioned figures, with monospace labels.

Public pages:

- `designs/index.html`: home, with a spectral artwork link into the arena, dataset downloads, benchmark figures, current standings and participation steps.
- `designs/about.html`: the project: what you can do on the site, who makes it, funding, data and licences, contact and how to cite it (BibTeX).
- `designs/privacy.html`: draft privacy notice (what is kept, why, who sees it, how long, cookies, your rights).
- `designs/versus.html` is the Arena and listening-study player. Up and Down move through Input, A and B. After one second on each side, the vote highlight follows A or B. Input clears the highlight. Keys 1, 2 and 3 select A, B and Tie. Enter or the matching Confirm button submits the choice.
- Public voting continues until you leave. It starts silent and preserves play or pause across ratings. Results lets you review completed comparisons and return to the unfinished pair. Only a playback error offers a replacement pair without a vote.
- Each confirmed public rating earns 10 points, including ties. The listener badge opens your progress, also visible in Account. Regular starts at 250 points (25 ratings), Specialist at 1,000 (100 ratings) and Expert at 2,500 (250 ratings). Bronze, Silver and Gold badges require 15, 50 and 125 ratings on each dataset. Levels measure participation. They have no effect on the weight of a vote.
- The clip repeats automatically. A and B switch directly to their respective tracks, I plays the optional input and Space pauses or resumes. Clicking the active waveform seeks. Dragging across a waveform repeats a shorter passage and L returns to the full clip. On touchscreens a horizontal swipe switches between A and B.
- `designs/leaderboard.html`: a wide sortable table of published versions with search, track and model filters. It starts with Preference, Zimtohrli, RMMSNR, SI-SDR, Log-mel distance, MAD, KAD, ViSQOL, Audiobox PQ and FADTK vs. clean. Up to 14 metric columns can be shown. On smaller screens the model column stays visible during horizontal scrolling. Best values are bold within comparable groups.
- `designs/leaderboard.html?view=workspace`: My leaderboard uses the same filters for results in the signed-in browser workspace. It includes private and published versions, marks pilot and demo results, and links to each card's selected degradation.
- `designs/model.html?id=<key>`: the public model card, focused on fixed paired audio and available model resources, with all metrics available through a separate dialog. Result previews use the same layout, with identifying details omitted when anonymized.
- `designs/datasets.html`: three cards explain the audio contents. Synthetic Simple pairs clean excerpts with 19 separate classes, Synthetic Multiple Blind pairs clean excerpts with one set of combined degradations, and Live Real contains only naturally degraded recordings. The synthetic cards include sample and full-downloader ZIPs, links by split and credited clean/degraded listening examples. The Live Real card provides local reconstruction commands for Test and Evaluation, along with links to Internet Archive examples, the manifests, credits and the script.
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
- During a blind comparison the waveform is illustrative. Only completed comparisons can reveal model names, audio peaks, metrics, ratings and listener splits.
- The public Arena requires one second of playback on each side before a vote. Hearing the degraded input is optional. The setup can hide that input and disable ties (`?input=0&tie=0`). Private comparisons also support `listen=0`. A listening study keeps the settings chosen at creation.

Account details, model cards, studies, links and guest listening progress are kept for the browser tab (`sessionStorage`). Signing in transfers guest counts to the listening profile. The preview saves signed-in counts by dataset in `localStorage` under a hash of the email address. Deleting the account removes those counts. Individual Arena choices live only on the current page. Share result opens a read-only model card with the audio and metrics. Share listening study opens the blind voting page. Both demo links use the state in the current browser tab.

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

During blind voting, `designs/arena-art.js` draws the same illustrative waveform for all versions of a clip. Review uses each version's measured peaks. The Arena player in `designs/arena-audio.js` decodes the short clips into Web Audio buffers and plays them on one clock, with the measured delays removed. Changing tracks changes the mix without seeking or resetting the loop.

The public Arena alternates the original Synthetic Simple noise demos with the ten Synthetic Multiple Blind examples in `audio/model-cards/multiple-blind`. The latter compare the fixed FFT and wavelet denoising demos. Run `node scripts/create_design_assets.mjs --arena-multiple` to rebuild `designs/arena-multiple.js` from the existing MP3s and attribution catalog. It measures loudness, waveform peaks and delays relative to the input. No reference metrics are shown for these Test clips.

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
