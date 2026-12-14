# OpenRestor site mockup

Standalone visual prototype created for the local-evaluation redesign. Open `index.html` in a browser. It uses fictional data and does not connect to OpenRestor, create accounts, upload audio, calculate metrics, publish scores or implement the API. All interactions are simulated. Google Fonts are optional; the interface falls back to system fonts when offline.

Pages: public home, workspace overview, model cards, a private model version, datasets, leaderboard with model/track/version filters, anonymous listening simulation, private studies, and API overview. This folder is separate from the OpenRestor project.

The listening page and model card use three credited Free Music Archive excerpts, each with a noisy input and two FFmpeg denoising examples (`afftdn` and `afwtdn`). The listening page displays the restorations as A and B. See `audio/attribution.json` for tracks, licenses and processing details.

The Datasets page offers downloadable sample ZIPs and full download launchers for both synthetic datasets. Train, Validation and Evaluation include clean and degraded audio. Test supplies degraded inputs for listening. The Python launcher downloads and verifies the existing TAR archives listed in its manifest. Live Real links to source reconstruction instructions and split manifests.
