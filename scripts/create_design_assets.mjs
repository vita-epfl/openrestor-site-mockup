#!/usr/bin/env node
// Builds the assets used by the three player design explorations in designs/.
//
// 1. Derives three extra DSP "restorations" of each degraded excerpt with FFmpeg,
//    so the blind comparison has several real, different-sounding systems.
// 2. Measures every file against its clean reference (SI-SDR, log-mel distance,
//    integrated loudness, alignment lag) and writes waveform peaks and a mel
//    spectrogram for each one to designs/data.js.
//
// Needs ffmpeg on PATH. Run from anywhere:  node scripts/create_design_assets.mjs
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const audioDir = path.join(root, 'audio');
const SR = 22050, NFFT = 1024, HOP = 256, T = 400, M = 64, FMIN = 40, FMAX = SR / 2, DB_MIN = -70, PEAKS = 480;

// Extra systems derived from the degraded file. "afftdn" is the existing *-restored.mp3.
const variants = {
  afftdn40: { filter: 'afftdn=nr=40:nf=-25:tn=1', label: 'FFmpeg afftdn, 40 dB reduction with noise tracking' },
  afwtdn: { filter: 'afwtdn=percent=95:sigma=0.02', label: 'FFmpeg afwtdn wavelet denoiser' },
  lowpass: { filter: 'lowpass=f=4000', label: 'FFmpeg 4 kHz low-pass filter' },
};

const decode = file => {
  const b = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 });
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
};
const lufs = file => {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128=framelog=quiet', '-f', 'null', '-'], { encoding: 'utf8' });
  const m = [...r.stderr.matchAll(/I:\s+(-?[\d.]+) LUFS/g)].pop();
  return m ? Number(m[1]) : null;
};
const b64 = u8 => Buffer.from(u8).toString('base64');

// --- signal helpers -------------------------------------------------------
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}
const hz2mel = f => 2595 * Math.log10(1 + f / 700), mel2hz = m => 700 * (10 ** (m / 2595) - 1);
const melFilters = (() => {
  const pts = Array.from({ length: M + 2 }, (_, i) => mel2hz(hz2mel(FMIN) + (hz2mel(FMAX) - hz2mel(FMIN)) * i / (M + 1)));
  const bins = NFFT / 2 + 1;
  return Array.from({ length: M }, (_, m) => {
    const w = [];
    for (let k = 0; k < bins; k++) {
      const f = k * SR / NFFT;
      const v = f < pts[m + 1] ? (f - pts[m]) / (pts[m + 1] - pts[m]) : (pts[m + 2] - f) / (pts[m + 2] - pts[m + 1]);
      if (v > 0) w.push([k, v]);
    }
    return w;
  });
})();
const hann = Float64Array.from({ length: NFFT }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / NFFT));

// Mel power per column (T columns, frames averaged), linear power.
function melSpec(x) {
  const frames = Math.floor((x.length - NFFT) / HOP) + 1;
  const out = new Float64Array(T * M), count = new Uint32Array(T);
  const re = new Float64Array(NFFT), im = new Float64Array(NFFT);
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < NFFT; i++) { re[i] = x[f * HOP + i] * hann[i]; im[i] = 0; }
    fft(re, im);
    const col = Math.min(T - 1, Math.floor(f * T / frames));
    count[col]++;
    for (let m = 0; m < M; m++) {
      let p = 0;
      for (const [k, w] of melFilters[m]) p += w * (re[k] * re[k] + im[k] * im[k]);
      out[col * M + m] += p;
    }
  }
  for (let c = 0; c < T; c++) for (let m = 0; m < M; m++) out[c * M + m] /= Math.max(1, count[c]);
  return out;
}
function peaks(x) {
  const out = new Uint8Array(PEAKS), step = x.length / PEAKS;
  for (let i = 0; i < PEAKS; i++) {
    let p = 0;
    for (let j = Math.floor(i * step); j < Math.floor((i + 1) * step); j++) p = Math.max(p, Math.abs(x[j]));
    out[i] = Math.min(255, Math.round(p * 255));
  }
  return out;
}
// Lag (samples) that best aligns x to the reference s, then scale-invariant SDR.
function align(x, s) {
  let best = -Infinity, lag = 0;
  const n = SR * 4, o = SR * 8;
  for (let l = -1500; l <= 1500; l++) {
    let c = 0;
    for (let i = 0; i < n; i++) c += x[o + i + l] * s[o + i];
    if (c > best) { best = c; lag = l; }
  }
  let xs = 0, ss = 0;
  const end = Math.min(x.length, s.length) - 4000;
  for (let i = 2000; i < end; i++) { xs += x[i + lag] * s[i]; ss += s[i] * s[i]; }
  const a = xs / ss;
  let t = 0, e = 0;
  for (let i = 2000; i < end; i++) { const st = a * s[i], d = x[i + lag] - st; t += st * st; e += d * d; }
  return { lag, sisdr: 10 * Math.log10(t / e) };
}

// --- build ----------------------------------------------------------------
// The Arena can also compare the two existing Multiple Blind demo renders.
// Only the degraded input is available for alignment. No clean Test audio or
// reference metrics are needed. Run separately so this never rewrites audio.
if (process.argv.includes('--arena-multiple')) {
  const catalog = fs.readFileSync(path.join(root, 'designs/test-listening-data.js'), 'utf8');
  const entries = JSON.parse(catalog.slice(catalog.indexOf('{'), catalog.lastIndexOf('}') + 1)).sets['multiple-blind'];
  const multiple = entries.map(({ id, title, artist, source_url, license_url }) => {
    const sources = {};
    let input;
    for (const key of ['degraded', 'bloom-multi', 'wavecraft-demo']) {
      const file = `audio/model-cards/multiple-blind/${id}-${key}.mp3`;
      const full = path.join(root, file), x = decode(full);
      const lag = input ? align(x, input).lag / SR : 0;
      input ??= x;
      sources[key] = { file, lufs: lufs(full), lag: +lag.toFixed(5), peaks: b64(peaks(x)) };
      console.log(title, key, sources[key].lufs, 'LUFS', sources[key].lag, 's');
    }
    return { id, title, artist, source: source_url, license: license_url, duration: 30, sources };
  });
  fs.writeFileSync(path.join(root, 'designs/arena-multiple.js'),
    `// Generated by node scripts/create_design_assets.mjs --arena-multiple\nwindow.OR_ARENA_MULTIPLE = ${JSON.stringify(multiple, null, 2)};\n`);
  process.exit(0);
}

const attribution = JSON.parse(fs.readFileSync(path.join(audioDir, 'attribution.json'), 'utf8'));
const clips = [];
for (const entry of attribution) {
  const files = { reference: entry.files.reference, degraded: entry.files.degraded, afftdn: entry.files.restored };
  entry.design_variants = {};
  for (const [key, v] of Object.entries(variants)) {
    const rel = `audio/${entry.id}-${key}.mp3`;
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path.join(root, entry.files.degraded), '-af', v.filter, '-t', '30', '-codec:a', 'libmp3lame', '-b:a', '96k', path.join(root, rel)]);
    files[key] = rel;
    entry.design_variants[key] = { file: rel, processing: `${v.label} (${v.filter}), applied to the degraded excerpt; encoded as MP3.` };
  }
  const pcm = Object.fromEntries(Object.entries(files).map(([k, f]) => [k, decode(path.join(root, f))]));
  const mel = Object.fromEntries(Object.entries(pcm).map(([k, x]) => [k, melSpec(x)]));
  const top = Math.max(...Object.values(mel).map(a => a.reduce((p, v) => Math.max(p, v), 0)));
  const db = a => Float64Array.from(a, v => Math.max(DB_MIN, 10 * Math.log10(Math.max(v, 1e-20) / top)));
  const refDb = db(mel.reference);
  const sources = {};
  for (const key of Object.keys(files)) {
    const d = db(mel[key]);
    let dist = 0;
    for (let i = 0; i < d.length; i++) dist += Math.abs(d[i] - refDb[i]);
    const a = key === 'reference' ? { lag: 0, sisdr: null } : align(pcm[key], pcm.reference);
    sources[key] = {
      file: files[key],
      lufs: lufs(path.join(root, files[key])),
      lag: +(a.lag / SR).toFixed(4),
      sisdr: a.sisdr === null ? null : +a.sisdr.toFixed(2),
      lmd: key === 'reference' ? 0 : +(dist / d.length).toFixed(2),
      peaks: b64(peaks(pcm[key])),
      spec: b64(Uint8Array.from(d, v => Math.round((v - DB_MIN) / -DB_MIN * 255))),
    };
    console.log(entry.id.padEnd(11), key.padEnd(9), `SI-SDR ${String(sources[key].sisdr).padStart(6)} dB`, `log-mel ${String(sources[key].lmd).padStart(5)} dB`, `${sources[key].lufs} LUFS`, `lag ${sources[key].lag}s`);
  }
  clips.push({ id: entry.id, title: entry.title, artist: entry.artist, source: entry.source, license: entry.license, duration: entry.duration_seconds, sources });
}
const data = { spec: { t: T, m: M, fmin: FMIN, fmax: FMAX, dbMin: DB_MIN }, peaks: PEAKS, variants: Object.fromEntries(Object.entries(variants).map(([k, v]) => [k, v.label])), clips };
fs.mkdirSync(path.join(root, 'designs'), { recursive: true });
fs.writeFileSync(path.join(root, 'designs', 'data.js'), `// Generated by scripts/create_design_assets.mjs. Do not edit by hand.\nwindow.OR_DATA=${JSON.stringify(data)};\n`);
fs.writeFileSync(path.join(audioDir, 'attribution.json'), JSON.stringify(attribution, null, 2) + '\n');
console.log('Wrote designs/data.js and', attribution.length * Object.keys(variants).length, 'audio variants');
