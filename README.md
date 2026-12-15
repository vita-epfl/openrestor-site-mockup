# OpenRestor site mockup

Standalone visual prototype created for the local-evaluation redesign. Open `index.html` in a browser. It uses fictional data and does not connect to OpenRestor, create accounts, upload audio, calculate metrics, publish scores or implement the API. All interactions are simulated. Google Fonts are optional; the interface falls back to system fonts when offline.

Pages: public home, workspace overview, model cards, a private model version, datasets, leaderboard with model/track/version filters, anonymous listening simulation, private studies, and API overview. This folder is separate from the OpenRestor project.

The listening page and model card use three credited Free Music Archive excerpts, each with a noisy input and two FFmpeg denoising examples (`afftdn` and `afwtdn`). The listening page displays the restorations as A and B and records a simulated preference or tie. See `audio/attribution.json` for tracks, licenses and processing details.

The Datasets page offers a single paired Validation excerpt as a sample ZIP for each synthetic dataset, plus full dataset download launchers. Train, Validation and Evaluation include clean and degraded audio. Test supplies degraded inputs for listening. The Python launcher downloads and verifies the existing TAR archives listed in its manifest. Each ZIP includes a helper that prepares the selected subset for local inference with the existing model template. The Live Real page provides reconstruction instructions, script and manifests. The script fetches source recordings directly from Internet Archive.

The Datasets page and dataset details offer credited 30-second MP3 previews for the two synthetic datasets. The examples use paired Train and Validation files and share a seek position when switching between Clean and Degraded. The previews preserve the original timing and level and are encoded from the released WAVs. See `audio/datasets/examples.js` for clip IDs, source links and licenses. The Live Real examples open two full recordings on Internet Archive. Use the reconstruction workflow above to obtain the dataset clips.
