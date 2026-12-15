"""Render decorative spectrogram textures with no audio or metadata in the output."""

import argparse
from pathlib import Path
import subprocess

import numpy as np
from PIL import Image
from scipy.interpolate import interp1d
from scipy.ndimage import gaussian_filter
from scipy.signal import stft


SAMPLE_RATE = 44100
WIDTH, HEIGHT = 960, 288
PALETTES = {
    "input": ("#191724", "#392b46", "#976782", "#e4adc1", "#fff0dc"),
    "restoration-a": ("#22151e", "#502940", "#b96a60", "#efaa7d", "#fff2c8"),
    "restoration-b": ("#111d34", "#233658", "#4e7fa5", "#8bd3d6", "#edf9e9"),
    "restorations": ("#191a2c", "#302e50", "#776589", "#c5b0d0", "#fae8da"),
}


def power_spectrum(path):
    pcm = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(path), "-vn", "-ac", "1", "-ar", str(SAMPLE_RATE),
         "-t", "30", "-f", "f32le", "-"],
        check=True, capture_output=True,
    ).stdout
    samples = np.frombuffer(pcm, dtype="<f4")
    frequencies, _, spectrum = stft(
        samples, fs=SAMPLE_RATE, nperseg=2048, noverlap=1792, boundary=None, padded=False,
    )
    bands = np.geomspace(68, 17000, HEIGHT)[::-1]
    return interp1d(frequencies, np.abs(spectrum) ** 2, axis=0)(bands)


def artwork(power, reference, palette):
    db = 10 * np.log10(np.maximum(power / reference, 1e-9))
    energy = np.clip((db + 52) / 54, 0, 1) ** 1.5
    energy = Image.fromarray(energy.astype("float32")).resize((WIDTH, HEIGHT), Image.Resampling.BILINEAR)
    detail = np.asarray(energy)
    glow = gaussian_filter(detail, sigma=(1.1, 2.2))
    field = np.clip(detail * 0.73 + glow * 0.41, 0, 1)
    colors = [bytes.fromhex(color[1:]) for color in palette]
    rgb = np.array([list(color) for color in colors], dtype=float)
    positions = (0, 0.17, 0.44, 0.73, 1)
    pixels = np.stack([np.interp(field, positions, rgb[:, channel]) for channel in range(3)], axis=-1)

    # A quiet grid and fine texture keep the artwork legible at card scale.
    pixels[::48, :, :] += 6
    pixels[:, ::80, :] += 7
    pixels += np.random.default_rng(89).normal(0, 1.3, (HEIGHT, WIDTH, 1))
    return Image.fromarray(np.clip(pixels, 0, 255).astype("uint8"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("degraded", type=Path)
    parser.add_argument("restoration_a", type=Path)
    parser.add_argument("restoration_b", type=Path)
    parser.add_argument("--output", type=Path, default=Path("designs/art/spectra"))
    args = parser.parse_args()
    degraded, a, b = map(power_spectrum, (args.degraded, args.restoration_a, args.restoration_b))
    if degraded.shape != a.shape or a.shape != b.shape:
        parser.error("Use three aligned excerpts of the same duration.")
    reference = np.percentile(np.stack((degraded, a, b)), 99.5)
    if reference <= 0:
        parser.error("The excerpts must contain audio.")
    args.output.mkdir(parents=True, exist_ok=True)
    spectra = {"input": degraded, "restoration-a": a, "restoration-b": b, "restorations": (a + b) / 2}
    for name, power in spectra.items():
        artwork(power, reference, PALETTES[name]).save(args.output / f"{name}.webp", quality=87, method=6)


if __name__ == "__main__":
    main()
