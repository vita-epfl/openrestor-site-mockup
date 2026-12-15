const datasetAudioExamples = {
  "simple": [
    {
      "title": "Daydreaming of The South",
      "artist": "Bryan Mathys",
      "source": "https://freemusicarchive.org/music/Bryan_Mathys/Wild_Heart/Bryan_Mathys_-_Wild_Heart_-_01_Daydreaming_of_The_South",
      "license": "https://creativecommons.org/licenses/by/4.0/",
      "split": "Validation",
      "degradation": "Noise",
      "clipId": "item-ebbff808f33b07029da86ddf",
      "files": {
        "clean": "audio/datasets/validation-bryan-mathys-clean.mp3",
        "degraded": "audio/datasets/validation-bryan-mathys-noise.mp3"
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
      "title": "Daydreaming of The South",
      "artist": "Bryan Mathys",
      "source": "https://freemusicarchive.org/music/Bryan_Mathys/Wild_Heart/Bryan_Mathys_-_Wild_Heart_-_01_Daydreaming_of_The_South",
      "license": "https://creativecommons.org/licenses/by/4.0/",
      "split": "Validation",
      "degradation": "Multiple degradations",
      "clipId": "item-ebbff808f33b07029da86ddf",
      "files": {
        "clean": "audio/datasets/validation-bryan-mathys-clean.mp3",
        "degraded": "audio/datasets/validation-bryan-mathys-multiple.mp3"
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
  ]
};
