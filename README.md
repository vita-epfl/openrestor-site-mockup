# OpenRestor site mockup

Standalone visual prototype created for the local-evaluation redesign. Open `index.html` in a browser. It uses fictional data and does not connect to OpenRestor, create accounts, upload audio, calculate metrics, publish scores or implement the API. All interactions are simulated. Google Fonts are optional; the interface falls back to system fonts when offline.

Pages: public home, workspace overview, model cards, a private model version, datasets, leaderboard with model/track/version filters, anonymous listening simulation, private studies, and API overview. This folder is separate from the OpenRestor project.

The model card’s **Restored audio** tab includes three credited CC BY Free Music Archive excerpts, synthetic noise examples, and actual FFmpeg `afftdn` denoising examples. These are DSP demonstrations and are not outputs of the fictional model. See `audio/attribution.json` for source links, licences and modifications.
