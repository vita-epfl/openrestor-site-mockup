const datasetAudioExamples = {
  "simple": [
    {
      "title": "B SIDE",
      "artist": "Ulrich Janczyk",
      "source": "https://freemusicarchive.org/music/Ulrich_Janczyk/Snap_1549/B_SIDE",
      "license": "https://creativecommons.org/licenses/by-nc-sa/3.0/us/",
      "split": "Validation",
      "degradation": "Noise",
      "clipId": "item-6275474bf437905a3031b091",
      "files": {
        "clean": "audio/datasets/validation-noise-clean.mp3",
        "degraded": "audio/datasets/validation-noise.mp3"
      }
    },
    {
      "title": "Lay On No Bed",
      "artist": "Mr. & Mrs. Smith",
      "source": "https://freemusicarchive.org/music/Mr__Mrs_Smith/INTRO_1454/07_-_Lay_On_No_Bed",
      "license": "https://creativecommons.org/licenses/by-nc-sa/4.0/",
      "split": "Train",
      "degradation": "Low-pass",
      "clipId": "item-f6e47b690d87d141276b7432",
      "files": {
        "clean": "audio/datasets/train-lowpass-clean.mp3",
        "degraded": "audio/datasets/train-lowpass.mp3"
      }
    }
  ],
  "multiple-blind": [
    {
      "title": "B SIDE",
      "artist": "Ulrich Janczyk",
      "source": "https://freemusicarchive.org/music/Ulrich_Janczyk/Snap_1549/B_SIDE",
      "license": "https://creativecommons.org/licenses/by-nc-sa/3.0/us/",
      "split": "Validation",
      "degradation": "Multiple degradations",
      "clipId": "item-6275474bf437905a3031b091",
      "files": {
        "clean": "audio/datasets/validation-noise-clean.mp3",
        "degraded": "audio/datasets/validation-multiple.mp3"
      }
    },
    {
      "title": "Lay On No Bed",
      "artist": "Mr. & Mrs. Smith",
      "source": "https://freemusicarchive.org/music/Mr__Mrs_Smith/INTRO_1454/07_-_Lay_On_No_Bed",
      "license": "https://creativecommons.org/licenses/by-nc-sa/4.0/",
      "split": "Train",
      "degradation": "Multiple degradations",
      "clipId": "item-f6e47b690d87d141276b7432",
      "files": {
        "clean": "audio/datasets/train-lowpass-clean.mp3",
        "degraded": "audio/datasets/train-multiple.mp3"
      }
    }
  ],
  "live-real": [
    {
      "title": "09 Sweet Mary",
      "artist": "Tater Famine",
      "source": "https://archive.org/details/TaterFamine-LiveAtTheCrowsNest2009",
      "license": "https://creativecommons.org/licenses/by/3.0/",
      "split": "Evaluation",
      "clipId": "blind_real--TaterFamine-LiveAtTheCrowsNest2009--00",
      "files": {
        "degraded": "audio/datasets/live-tater-famine.mp3"
      }
    },
    {
      "title": "Tefkemet Live at Clermont Central Florida Annual Reggae Festival 2021 (1Live)",
      "artist": "TEFKEMET",
      "source": "https://archive.org/details/back_20240522",
      "license": "https://creativecommons.org/licenses/by/4.0/",
      "split": "Evaluation",
      "clipId": "blind_real--back_20240522--00",
      "files": {
        "degraded": "audio/datasets/live-tefkemet.mp3"
      }
    }
  ]
};
