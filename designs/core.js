'use strict';
/*
 * Shared layer for the OpenRestor pages (arena, leaderboard, bench).
 * - Deck: plays every version of a clip in lockstep and switches between them without a gap.
 * - Arena: blind pairings, votes and an illustrative rating table.
 * - Workspace: the private -> shared -> published life of a model version.
 * - Canvas helpers for waveforms and mel spectrograms.
 * Audio, spectrograms, SI-SDR and log-mel distance are real (see scripts/create_design_assets.mjs).
 * Model names, ratings, votes, reviewers and notes are fictional.
 */
(() => {
  const D = window.OR_DATA || { clips: [], spec: { fmin: 0, fmax: 1 } };
  const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = t => { t = Math.max(0, t); return Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0'); };
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const TRACKS = ['Synthetic Simple Informed', 'Synthetic Simple Blind', 'Synthetic Multiple Blind', 'Live Real'];
  const TRACK_CODES = ['SSI', 'SSB', 'SMB', 'LR'];
  const CLASSES = ['Spectral EQ', 'Smartphone capture', 'Low-pass', 'High-pass', 'Compression', 'Saturation / overdrive', 'Small-room reverb', 'Large-room reverb', 'Mixed reverb', 'Real reverb', 'Distant microphone', 'Noise', 'Hum', 'Clicks / crackle', 'Dropouts / glitches', 'Codec', 'Stereo collapse', 'Channel damage', 'Pitch / speed instability'];
  const CLASS_IDS = [
    'spectral_eq', 'smartphone_capture', 'lowpass', 'highpass', 'compression', 'saturation_overdrive',
    'reverb_small', 'reverb_big', 'reverb_mix', 'reverb_real', 'distant_mic_capture', 'noise', 'hum',
    'clicks_crackle', 'dropouts_glitches', 'codec', 'stereo_collapse', 'channel_damage', 'pitch_speed_instability',
  ];
  const OVERALL = 'Overall';
  const isSimple = track => track === TRACKS[0] || track === TRACKS[1];
  const trackCode = track => TRACK_CODES[TRACKS.indexOf(track)] || '';
  const modelName = card => [card.name, trackCode(card.track), card.ver].filter(Boolean).join(' ');

  // ---- data ----------------------------------------------------------------
  function prepareClip(c, index, track, degradation) {
    const quietest = Math.min(...Object.values(c.sources).map(s => s.lufs));
    const sources = {};
    for (const [key, s] of Object.entries(c.sources)) {
      sources[key] = { ...s, key, url: '../' + s.file, gain: 10 ** ((quietest - s.lufs) / 20), peaks: bytes(s.peaks), spec: s.spec && bytes(s.spec) };
    }
    return { ...c, index, sources, degradation, track };
  }
  const clips = D.clips.map((c, i) => prepareClip(c, i, TRACKS[1], 'Noise'));
  // Keep the private comparisons and studies on their original clip list.
  const multiple = (window.OR_ARENA_MULTIPLE || []).map((c, i) => prepareClip(c, clips.length + i, TRACKS[2], ''));
  const FIXED = {
    reference: { id: 'reference', key: 'reference', name: 'Clean reference', short: 'Reference', fixed: true },
    degraded: { id: 'degraded', key: 'degraded', name: 'Degraded input', short: 'Input', fixed: true },
  };
  const systems = [
    { id: 'you', key: 'afwtdn', name: 'Harmonia', ver: 'v2.1', team: 'Your workspace', you: true, rating: null, votes: 0, standin: 'FFmpeg afwtdn wavelet denoiser' },
    { id: 'sonic', key: 'afftdn', name: 'SonicFlow', ver: 'v1.4', team: 'Acoustic Lab', rating: 1096, votes: 412, standin: 'FFmpeg afftdn, 18 dB reduction' },
    { id: 'bloom', key: 'afftdn40', name: 'AudioBloom', ver: 'v1.0', team: 'Sound Research', rating: 1041, votes: 388, standin: 'FFmpeg afftdn, 40 dB reduction' },
    { id: 'lp', key: 'lowpass', name: 'LP-4k', ver: 'baseline', team: 'OpenRestor baseline', rating: 912, votes: 455, standin: 'FFmpeg 4 kHz low-pass filter' },
  ];
  // Fixed demonstration files, independent of any private workspace uploads.
  const multipleSystems = [
    { id: 'bloom-multi', key: 'bloom-multi', name: 'AudioBloom', ver: 'v0.9', team: 'Sound Research', rating: 1030, votes: 8, standin: 'FFmpeg afftdn, 18 dB reduction' },
    { id: 'wavelet', key: 'wavecraft-demo', name: 'Wavelet', ver: 'baseline', team: 'OpenRestor baseline', rating: 1000, votes: 0, standin: 'FFmpeg afwtdn wavelet denoiser' },
  ];
  const sys = id => FIXED[id] || systems.find(s => s.id === id) || multipleSystems.find(s => s.id === id);
  const src = (clip, id) => clip.sources[sys(id).key];
  const METRICS = {
    sisdr: { id: 'sisdr', label: 'SI-SDR', unit: 'dB', higher: true, digits: 1, hint: 'higher is better' },
    lmd: { id: 'lmd', label: 'Log-mel distance', unit: 'dB', higher: false, digits: 2, hint: 'lower is better' },
  };
  const metric = (clip, id, m) => src(clip, id)[m];
  const mean = (id, m) => clips.reduce((t, c) => t + metric(c, id, m), 0) / clips.length;
  // Rank ids on one clip (or on the mean when clip is null); returns { id: 1-based rank }.
  const ranks = (ids, m, clip = null) => {
    const val = id => clip ? metric(clip, id, m) : mean(id, m);
    const sorted = [...ids].sort((a, b) => METRICS[m].higher ? val(b) - val(a) : val(a) - val(b));
    return Object.fromEntries(sorted.map((id, i) => [id, i + 1]));
  };
  const showMetric = (v, m) => v == null ? 'n/a' : v.toFixed(METRICS[m].digits);

  // ---- Deck: synced playback of all versions of one clip --------------------
  const PLAYBACK_ICONS = {
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l13-7.5z" fill="currentColor"/></svg>',
    pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h4.5v16H6zM13.5 4H18v16h-4.5z" fill="currentColor"/></svg>',
  };
  class Deck {
    constructor() {
      this.el = {}; this.meta = {}; this.active = null; this.playing = false; this.loop = null; this.match = true;
      this.heard = {}; this.duration = 30; this._t = 0; this._h = {}; this._raf = 0; this._n = 0; this._last = 0;
      this._tick = this._tick.bind(this);
    }
    on(evt, fn) { (this._h[evt] ??= []).push(fn); return this; }
    emit(evt, ...a) { for (const fn of this._h[evt] || []) fn(...a); }
    // sources: { key: { url, gain, lag } }. Every source loads; only `active` is audible.
    load(sources, active, { keepTime = false, duration = 30 } = {}) {
      const t = keepTime ? this.time : 0, resume = this.playing;
      this._stop();
      for (const a of Object.values(this.el)) { a.removeAttribute('src'); a.load(); }
      this.el = {}; this.meta = sources; this.heard = {}; this.loop = null; this.duration = duration; this._t = t;
      this.active = active in sources ? active : Object.keys(sources)[0];
      for (const [k, s] of Object.entries(sources)) {
        const a = new Audio();
        a.preload = 'auto'; a.src = s.url; a.muted = k !== this.active; a.volume = this.match ? s.gain : 1;
        if (t) a.addEventListener('loadedmetadata', () => { if (!this.playing) a.currentTime = Math.max(0, this._t + s.lag); }, { once: true });
        this.el[k] = a; this.heard[k] = 0;
      }
      this.emit('load'); this.emit('loop', null); this.emit('active', this.active); this.emit('time', t); this.emit('state', false);
      if (resume) this.play();
    }
    get time() {
      const a = this.el[this.active];
      return this.playing && a ? clamp(a.currentTime - this.meta[this.active].lag, 0, this.duration) : this._t;
    }
    _align(k, t, tolerance) {
      const a = this.el[k], want = Math.max(0, t + this.meta[k].lag);
      if (Math.abs(a.currentTime - want) > tolerance) { try { a.currentTime = want; } catch { /* not seekable yet */ } }
    }
    play() {
      if (this.playing || !this.active) return;
      if (this._t >= this.duration - 0.05) this._t = 0;
      this.playing = true;
      for (const k of Object.keys(this.el)) {
        this._align(k, this._t, 0.02);
        this.el[k].play().catch(e => {
          if (k === this.active && (e.name === 'NotAllowedError' || e.name === 'NotSupportedError')) { this.pause(); this.emit('error', e); }
        });
      }
      this._last = performance.now();
      cancelAnimationFrame(this._raf); this._raf = requestAnimationFrame(this._tick);
      this.emit('state', true);
    }
    pause() { if (!this.playing) return; this._t = this.time; this._stop(); this.emit('state', false); this.emit('time', this._t); }
    toggle() { this.playing ? this.pause() : this.play(); }
    _stop() { this.playing = false; cancelAnimationFrame(this._raf); for (const a of Object.values(this.el)) a.pause(); }
    seek(t) { t = clamp(t, 0, this.duration); this._t = t; for (const k in this.el) this._align(k, t, 0); this.emit('time', t); }
    nudge(dt) { this.seek(this.time + dt); }
    setActive(k) {
      if (!(k in this.el) || k === this.active) return;
      const t = this.time;
      this.el[this.active].muted = true;
      this.active = k;
      this._align(k, t, 0.03);
      this.el[k].muted = false;
      this.emit('active', k);
    }
    setLoop(a, b) { this.loop = b - a >= 0.4 ? { a, b } : null; this.emit('loop', this.loop); }
    setMatch(on) { this.match = on; for (const k in this.el) this.el[k].volume = on ? this.meta[k].gain : 1; this.emit('match', on); }
    _tick(now) {
      if (!this.playing) return;
      const dt = Math.min(0.1, (now - this._last) / 1000); this._last = now;
      const a = this.el[this.active];
      let t = this.time;
      if (!a.paused && a.readyState > 2) this.heard[this.active] += dt;
      if (this.loop && t >= this.loop.b) { this.seek(this.loop.a); t = this.loop.a; }
      else if (a.ended || t >= this.duration - 0.03) {
        this._stop(); this.seek(0); this.emit('state', false); this.emit('ended');
        return;
      }
      if (++this._n % 20 === 0) for (const k in this.el) if (k !== this.active) this._align(k, t, 0.05);
      this._t = t; this.emit('time', t);
      this._raf = requestAnimationFrame(this._tick);
    }
  }
  const sourcesFor = (clip, ids) => Object.fromEntries(ids.map(id => [id, src(clip, id)]));

  // ---- Arena: blind pairings ------------------------------------------------
  const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  class Arena {
    constructor(pool = ['sonic', 'bloom', 'lp'], { simple = 0, multiple = 0 } = {}) {
      this.pool = [...pool];
      this.n = 0; this.votes = 0; this.agreed = 0; this.judged = 0; this.history = [];
      // Continue rotating clips on short return visits without saving individual picks.
      this._simpleIndex = simple;
      this._multipleIndex = multiple;
      this._multipleFirst = simple > multiple;
      this._rand = rng(11 + simple + multiple);
      this._queue = [];
    }
    addSystem(id) { if (!this.pool.includes(id)) { this.pool.push(id); this._queue = []; } }
    _fill() {
      const perClip = clips.map(clip => {
        const pairs = [];
        for (let i = 0; i < this.pool.length; i++) for (let j = i + 1; j < this.pool.length; j++) pairs.push({ clip, pair: [this.pool[i], this.pool[j]] });
        return pairs.sort(() => this._rand() - 0.5);
      });
      for (let i = 0; perClip.some(p => p.length); i++) {
        const p = perClip[(i + this._simpleIndex) % perClip.length];
        if (!p.length) continue;
        const item = p.shift();
        if (!multiple.length) { this._queue.push(item); continue; }
        const other = { clip: multiple[this._multipleIndex++ % multiple.length], pair: multipleSystems.map(s => s.id) };
        if (this._multipleFirst) this._queue.push(other, item);
        else this._queue.push(item, other);
      }
    }
    peek(count) { while (this._queue.length < count) this._fill(); return this._queue.slice(0, count); }
    next() {
      if (!this._queue.length) this._fill();
      const m = this._queue.shift(), flip = this._rand() < 0.5;
      const [a, b] = flip ? [m.pair[1], m.pair[0]] : m.pair;
      return this.round = { n: ++this.n, clip: m.clip, a: sys(a), b: sys(b), result: null };
    }
    // choice: 'a' | 'b' | 'tie'
    vote(choice, round = this.round) {
      if (round.result) return round.result;
      const { a, b } = round, expected = 1 / (1 + 10 ** ((b.rating - a.rating) / 400));
      const crowdA = Math.round(clamp(expected * 100 + (this._rand() - 0.5) * 12, 8, 92));
      const score = choice === 'a' ? 1 : choice === 'b' ? 0 : 0.5;
      const delta = +(16 * (score - expected)).toFixed(1);
      a.rating = +(a.rating + delta).toFixed(1); b.rating = +(b.rating - delta).toFixed(1); a.votes++; b.votes++;
      this.votes++;
      let agree = null;
      if (choice === 'a' || choice === 'b') { agree = (choice === 'a') === (crowdA >= 50); this.judged++; if (agree) this.agreed++; }
      round.result = { choice, crowdA, delta, agree };
      this.history.push(round);
      return round.result;
    }
    board(track) {
      const pool = track === TRACKS[2] ? multipleSystems : systems;
      return pool.filter(s => s.rating != null).sort((x, y) => y.rating - x.rating);
    }
  }

  // ---- Workspace: model cards, result links and listening studies ----------------------------
  const demoBoot = window.OR_DEMO_BOOTSTRAP;
  const backend = demoBoot && {
    boot: demoBoot,
    async request(path, method = 'GET', body) {
      const headers = { 'X-OpenRestor-Demo': '1' };
      if (body && !(body instanceof FormData)) {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(body);
      }
      const response = await fetch('/api/' + path, { method, headers, body });
      if (response.status === 204) return;
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(typeof result?.detail === 'string'
        ? result.detail : 'The demo request could not be completed.');
      return result;
    },
    update(card) {
      const index = ws.cards.findIndex(item => item.id === card.id);
      if (index < 0) ws.cards.unshift(card);
      else Object.assign(ws.cards[index], card);
      demoBoot.publicCards = demoBoot.publicCards.filter(item => item.id !== card.id);
      if (card.status === 'published') demoBoot.publicCards.push(card);
      useCard(card.id);
      ws.emit();
      return ws.current();
    },
    async closeStudy(study, remove = false) {
      await this.request('studies/' + study.id + (remove ? '?remove=true' : ''), 'DELETE');
      if (remove) ws.studies = ws.studies.filter(item => item !== study);
      else study.status = 'closed';
      ws.emit();
    },
    async revoke(link) {
      await this.request('shares/' + link.token, 'DELETE');
      ws.links = ws.links.filter(item => item !== link);
      ws.emit();
    },
  };
  const ws = {
    _h: [],
    // Who is signed in. Preview only: a name and an email kept for this tab, never a password.
    user: null,
    // Model cards in the private workspace. `card` is the one the bench and its dialogs act on.
    card: 'harmonia-v2-1',
    cards: [
      { id: 'harmonia-v2-1', name: 'Harmonia', ver: 'v2.1', track: 'Synthetic Simple Blind', cls: 'Noise', status: 'private', date: 'Today', files: 100, metrics: true },
      { id: 'harmonia-v2-0', name: 'Harmonia', ver: 'v2.0', track: 'Synthetic Simple Blind', cls: 'Noise', status: 'published', date: 'Dec 8, 2026', files: 100, metrics: true, code: 'https://github.com/example/harmonia', rating: 1058, votes: 54, listeners: 14 },
      { id: 'wavecraft-v1-2', name: 'WaveCraft', ver: 'v1.2', track: 'Synthetic Multiple Blind', cls: '', status: 'private', date: 'Dec 5, 2026', files: 100, metrics: true },
    ],
    studies: [{ id: 1, name: 'Harmonia listening study', card: 'harmonia-v2-0', votes: 12, listeners: 4, status: 'active', date: 'Dec 9, 2026', setup: { input: true, tie: true, listen: true } }],
    links: [],
    current() { return this.cards.find(c => c.id === this.card) || this.cards[0] || { id: '', name: 'No model', ver: '', track: 'Synthetic Simple Blind', cls: '', status: 'private', date: '', files: 0 }; },
    // The lifecycle shown on the bench is the status of the current card.
    get stage() { return this.current().status; },
    // What a listener gets in a blind comparison. Each part is optional: A and B alone with a forced choice is valid.
    setup: { input: true, tie: true, listen: true },
    tally: { sonic: { win: 3, loss: 4 }, bloom: { win: 5, loss: 1 }, lp: { win: 6, loss: 0 } },
    notes: [
      { id: 1, clip: 0, t: 7.2, sys: 'you', who: 'Reviewer 2', text: 'Hiss is gone, but the pad loses air above 8 kHz here.' },
      { id: 2, clip: 1, t: 17.6, sys: 'you', who: 'M. (colleague)', text: 'The quiet break pumps. SonicFlow holds the floor steadier.' },
      { id: 3, clip: 2, t: 18.1, sys: 'bloom', who: 'M. (colleague)', text: 'AudioBloom gates this tail away. Ours keeps the decay.' },
    ],
    on(fn) { this._h.push(fn); },
    emit() { this.save(); this._h.forEach(fn => fn(this)); },
    // The pages are one app: what you share, publish or vote on one page shows on the others (for this browser tab).
    // Kept for this browser tab. In a sandboxed frame without storage, window.name carries it from page to page.
    save() {
      if (backend) {
        try { sessionStorage.setItem('or-demo-card', this.card); } catch { /* selection is optional */ }
        return;
      }
      const s = JSON.stringify({ user: this.user, card: this.card, cards: this.cards, studies: this.studies, links: this.links, setup: this.setup, tally: this.tally });
      try { sessionStorage.setItem('or-ws2', s); } catch { window.name = 'or-ws2:' + s; }
    },
    addNote(note) { this.notes.push({ id: Date.now(), who: 'You', ...note }); this.emit(); },
    record(opponent, outcome) { const t = this.tally[opponent] ??= { win: 0, loss: 0 }; if (outcome in t) t[outcome]++; this.emit(); },
  };
  if (backend) {
    Object.assign(ws, { user: demoBoot.user, cards: demoBoot.cards, studies: demoBoot.studies, links: demoBoot.links });
    try { ws.card = sessionStorage.getItem('or-demo-card'); } catch { /* selection is optional */ }
  } else try {
    let raw = null;
    try { raw = sessionStorage.getItem('or-ws2'); } catch { if (window.name.startsWith('or-ws2:')) raw = window.name.slice(7); }
    const kept = JSON.parse(raw || 'null');
    if (kept) {
      for (const k of ['user', 'card', 'cards', 'studies', 'links']) if (kept[k] !== undefined) ws[k] = kept[k];
      Object.assign(ws.setup, kept.setup); Object.assign(ws.tally, kept.tally);
      ws.cards.filter(c => c.status === 'shared').forEach(c => { c.status = 'private'; });
    }
  } catch { /* start fresh */ }
  // The stand-in audio for "your model" takes the name of the current card.
  function useCard(id = ws.card) {
    ws.card = ws.cards.some(c => c.id === id) ? id : ws.cards[0]?.id || '';
    const c = ws.current(), pub = c.status === 'published';
    Object.assign(sys('you'), { name: c.name, ver: c.ver, rating: pub ? c.rating ?? 1000 : null, votes: c.votes || 0, provisional: pub && !c.votes });
    return c;
  }
  useCard();
  // Built-in leaderboard entries use fictional scores.
  // Public facts of the other teams' published versions (fictional). Code is required to publish; weights and paper are optional.
  const BOARD = {
    sonic: { tone: 'b', date: 'Nov 28, 2026', code: 'https://github.com/example/sonicflow', weights: 'https://huggingface.co/example/sonicflow' },
    bloom: { tone: 'a', date: 'Nov 30, 2026', code: 'https://github.com/example/audiobloom', paper: 'https://example.org/audiobloom' },
    lp: { tone: 'n', date: 'Nov 1, 2026', code: 'https://github.com/example/openrestor-baselines' },
  };
  // Older class cards retain their existing IDs and listening audio.
  const resultComplete = result => result?.files >= 100 && !!result.metrics && !result.evaluation?.pilot;
  function classResults(card, publicOnly = false) {
    if (!isSimple(card.track)) return [];
    return CLASSES.map(cls => {
      const result = card.results?.[cls] || (card.cls === cls ? card : null);
      return result && (!publicOnly || resultComplete(result)) ? { ...result, cls } : null;
    }).filter(Boolean);
  }
  const modelReady = card => isSimple(card.track) ? classResults(card, true).length > 0 : resultComplete(card);
  const modelHasAudio = card => isSimple(card.track) ? classResults(card).some(r => r.files >= 100) : card.files >= 100;

  function overallEvaluation(card) {
    const results = classResults(card, true);
    if (results.length !== CLASSES.length || !results.every(result => result.evaluation)) return null;
    const first = results[0].evaluation;
    if (!first.release || !first.pack || !results.every(({ evaluation }) =>
      evaluation.release === first.release && evaluation.pack === first.pack
      && evaluation.count === first.count && evaluation.count === evaluation.expected)) return null;
    if (card.track === TRACKS[1] &&
        (!results[0].modelHash || !results.every(result => result.modelHash === results[0].modelHash))) return null;
    const values = Object.fromEntries(Object.keys(first.values).filter(key => results.every(({ evaluation }) =>
      Number.isFinite(evaluation.values[key]) && !evaluation.distributional?.includes(key)
      && !['mad', 'kad', 'fadtk_clean', 'fadtk_fma_pop'].includes(key)
    )).map(key => [key, results.reduce((sum, result) => sum + result.evaluation.values[key], 0) / results.length]));
    if (!Object.keys(values).length) return null;
    return {
      values, release: first.release, pack: first.pack, count: first.count * results.length,
      expected: first.count * results.length, classCount: results.length,
    };
  }

  function cardView(card, scope, publicOnly = false) {
    if (!isSimple(card.track)) return card;
    if (scope === OVERALL) {
      const evaluation = overallEvaluation(card);
      return { ...card, cls: OVERALL, files: 0, metrics: !!evaluation, evaluation, hasLocalAudio: false };
    }
    const options = classResults(card, publicOnly);
    const selected = options.find(result => result.cls === scope)
      || options.find(result => result.cls === card.preferredClass) || options[0];
    return selected ? {
      ...card, cls: selected.cls, files: selected.files, metrics: selected.metrics, evaluation: selected.evaluation,
      hasLocalAudio: selected.hasLocalAudio, audioKey: selected.audioKey, audioRevision: selected.audioRevision,
      remoteAudio: selected.remoteAudio, listeningDataset: selected.listeningDataset, downloads: selected.downloads,
      testIds: selected.testIds,
    } : { ...card, cls: '', files: 0, metrics: false, evaluation: null, hasLocalAudio: false };
  }

  function resultPicker(classes, selected, overallAvailable) {
    if (!classes.length) return '';
    const options = classes.map(cls =>
      `<option${cls === selected ? ' selected' : ''}>${esc(cls)}</option>`).join('');
    const overallLabel = overallAvailable ? 'Overall · all 19 classes' : 'Overall · needs all 19 complete evaluations';
    const count = `${classes.length} of ${CLASSES.length} degradation classes added`;
    const pending = selected === OVERALL && !overallAvailable
      ? '<p class="results-note">Overall needs complete, comparable evaluations for all 19 classes. Select a degradation to view its uploaded results.</p>' : '';
    return `<div class="card-result-picker"><label for="card-scope">Results for</label>
      <select id="card-scope" aria-describedby="card-class-count">${options}<option value="Overall"${selected === OVERALL ? ' selected' : ''}${overallAvailable ? '' : ' disabled'}>${overallLabel}</option></select>
      <span class="results-note" id="card-class-count">${count}</span></div>${pending}`;
  }

  const modelHref = (key, scope) => 'model.html?id=' + encodeURIComponent(key)
    + (scope ? '&degradation=' + encodeURIComponent(scope) : '');
  function workspaceResult(card, scope, publicOnly = false) {
    const c = cardView(card, scope, publicOnly);
    const demoRatings = { 'harmonia-v2-1': 1108, 'harmonia-v2-0': 1058, 'wavecraft-v1-2': 1026 };
    const demo = c.cls !== OVERALL && !c.hasLocalAudio && !c.evaluation && Object.hasOwn(demoRatings, c.id);
    const ratedScope = !isSimple(c.track) || c.cls === card.cls;
    const rating = ratedScope ? (c.votes ? c.rating : demo ? demoRatings[c.id] : null) : null;
    const yours = backend ? ws.cards.some(card => card.id === c.id) : !!ws.user;
    return { key: c.id, tone: 'you', name: c.name, ver: c.ver, team: backend ? (yours ? 'Your workspace' : '') : 'Your workspace', track: c.track,
      rating, votes: c.votes || 0, demo,
      yours, cls: c.cls, date: c.date, code: c.code, weights: c.weights, paper: c.paper,
      evaluation: c.evaluation, hasLocalAudio: c.hasLocalAudio, audioKey: c.audioKey,
      remoteAudio: c.remoteAudio, listeningDataset: c.listeningDataset,
      classes: classResults(card, publicOnly).map(result => result.cls),
      overall: c.cls === OVERALL ? !!c.evaluation : !!overallEvaluation(card) };
  }
  function standings(scope = '') {
    const pub = (backend ? demoBoot.publicCards : ws.cards).filter(c => c.status === 'published' && modelReady(c));
    const mine = pub.map(c => ({
      ...workspaceResult(c, scope || (overallEvaluation(c) ? OVERALL : ''), true),
      latest: !pub.some(x => x.track === c.track && x.name.toLowerCase() === c.name.toLowerCase()
        && x.ver.localeCompare(c.ver, 'en', { numeric: true }) > 0),
    }));
    const others = Object.entries(BOARD).map(([id, metadata]) => {
      const system = sys(id);
      return {
        ...metadata, key: id, name: system.name, ver: system.ver, team: system.team, track: TRACKS[1],
        rating: system.rating, votes: system.votes, latest: true, demo: true, audio: id, cls: 'Noise',
      };
    });
    const informed = ['sonic', 'bloom'].map(id => {
      const row = others.find(entry => entry.key === id);
      return { ...row, key: id + '-ssi', track: TRACKS[0], rating: null, votes: 0 };
    });
    const older = [
      { key: 'sonic-v1-3', tone: 'b', name: 'SonicFlow', ver: 'v1.3', team: 'Acoustic Lab', track: 'Synthetic Simple Blind', rating: 1012, votes: 301, latest: false, demo: true, cls: 'Noise', date: 'Oct 20, 2026', code: 'https://github.com/example/sonicflow' },
      { key: 'bloom-multi', tone: 'a', name: 'AudioBloom', ver: 'v0.9', team: 'Sound Research', track: 'Synthetic Multiple Blind', rating: 1030, votes: 8, latest: true, demo: true, cls: '', date: 'Dec 2, 2026', code: 'https://github.com/example/audiobloom' },
    ];
    const demoRows = [...others, ...informed, ...older].map(row => {
      if (!isSimple(row.track)) return row;
      const classes = row.key === 'lp' || !row.latest ? [row.cls] : CLASSES;
      const cls = scope || row.cls, overall = classes.length === CLASSES.length;
      const scoreKey = cls === 'Noise' ? row.key : row.key + ':' + cls;
      const rating = cls === 'Noise' ? row.rating
        : row.key === 'sonic' ? Math.round(OREvaluation.demoValue(scoreKey, 'rating')) : null;
      return { ...row, cls, classes, overall, rating, scoreKey };
    });
    return [...demoRows, ...mine].filter(row => {
      if (!isSimple(row.track) || !scope) return true;
      return scope === OVERALL ? row.overall : row.cls === scope && row.classes.includes(scope);
    }).sort((x, y) => (y.rating ?? -1) - (x.rating ?? -1));
  }
  const STAGES = [
    { id: 'private', label: 'Private', hint: 'Only you' },
    { id: 'published', label: 'Published', hint: 'Public leaderboard' },
  ];

  // ---- canvas helpers -------------------------------------------------------
  function fit(canvas) {
    const r = canvas.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, r.width, r.height);
    return { ctx, w: r.width, h: r.height };
  }
  const pool = (peaks, n) => Array.from({ length: n }, (_, i) => {
    let p = 0;
    for (let j = Math.floor(i * peaks.length / n); j < Math.max(Math.floor(i * peaks.length / n) + 1, Math.floor((i + 1) * peaks.length / n)); j++) p = Math.max(p, peaks[j]);
    return p / 255;
  });
  // Mirrored bar waveform. `progress` (0..1) splits played from unplayed colour.
  function drawWave(canvas, peaks, { color, played = color, progress = 0, bar = 2, gap = 1, min = 1, loop = null, loopColor = null } = {}) {
    const { ctx, w, h } = fit(canvas);
    const n = Math.max(8, Math.floor(w / (bar + gap))), vals = pool(peaks, n), mid = h / 2;
    if (loop && loopColor) { ctx.fillStyle = loopColor; ctx.fillRect(loop.a * w, 0, (loop.b - loop.a) * w, h); }
    for (let i = 0; i < n; i++) {
      const bh = Math.max(min, vals[i] * (h - 2)), x = i * (bar + gap);
      ctx.fillStyle = (i + 0.5) / n <= progress ? played : color;
      ctx.beginPath(); ctx.roundRect(x, mid - bh / 2, bar, bh, bar / 2); ctx.fill();
    }
  }
  // Circular waveform: bars around a ring, starting at 12 o'clock.
  function drawRadial(canvas, peaks, { color, played = color, progress = 0, bars = 150, inner = 0.62, track = null } = {}) {
    const { ctx, w, h } = fit(canvas);
    const cx = w / 2, cy = h / 2, R = Math.min(w, h) / 2 - 2, r0 = R * inner, vals = pool(peaks, bars);
    if (track) { ctx.strokeStyle = track; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(cx, cy, r0 - 6, 0, Math.PI * 2); ctx.stroke(); }
    ctx.lineCap = 'round'; ctx.lineWidth = Math.max(1.5, (2 * Math.PI * r0 / bars) * 0.55);
    for (let i = 0; i < bars; i++) {
      const a = -Math.PI / 2 + (i / bars) * Math.PI * 2, len = 3 + vals[i] * (R - r0 - 3);
      ctx.strokeStyle = (i + 0.5) / bars <= progress ? played : color;
      ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); ctx.lineTo(cx + Math.cos(a) * (r0 + len), cy + Math.sin(a) * (r0 + len)); ctx.stroke();
    }
    return { ctx, cx, cy, R, r0 };
  }
  // Colour lookup table from [[stop 0..1, [r,g,b]], ...].
  function lut(stops) {
    const out = new Uint8ClampedArray(256 * 3);
    for (let i = 0; i < 256; i++) {
      const v = i / 255;
      let k = 0; while (k < stops.length - 2 && v > stops[k + 1][0]) k++;
      const [p0, c0] = stops[k], [p1, c1] = stops[k + 1], f = clamp((v - p0) / (p1 - p0), 0, 1);
      for (let c = 0; c < 3; c++) out[i * 3 + c] = c0[c] + (c1[c] - c0[c]) * f;
    }
    return out;
  }
  const specCache = new Map();
  const paint = (id, fill) => {
    if (specCache.has(id)) return specCache.get(id);
    const { t: T, m: M } = D.spec, cv = document.createElement('canvas');
    cv.width = T; cv.height = M;
    const ctx = cv.getContext('2d'), img = ctx.createImageData(T, M);
    for (let x = 0; x < T; x++) for (let m = 0; m < M; m++) fill(img.data, ((M - 1 - m) * T + x) * 4, x * M + m);
    ctx.putImageData(img, 0, 0);
    specCache.set(id, cv);
    return cv;
  };
  // Spectrogram of one source as a T x M canvas, coloured with a named LUT.
  function specImage(clip, id, name, table) {
    const s = src(clip, id).spec;
    return paint(`${clip.id}|${id}|${name}`, (px, o, i) => { const v = s[i] * 3; px[o] = table[v]; px[o + 1] = table[v + 1]; px[o + 2] = table[v + 2]; px[o + 3] = 255; });
  }
  // Signed level difference a - b in dB, drawn between two colours with alpha by magnitude.
  function diffImage(clip, a, b, name, pos, neg, range = 15) {
    const x = src(clip, a).spec, y = src(clip, b).spec, unit = -D.spec.dbMin / 255;
    return paint(`${clip.id}|${a}-${b}|${name}`, (px, o, i) => {
      const d = (x[i] - y[i]) * unit, c = d >= 0 ? pos : neg;
      px[o] = c[0]; px[o + 1] = c[1]; px[o + 2] = c[2]; px[o + 3] = 255 * clamp(Math.abs(d) / range, 0, 1) ** 0.8;
    });
  }
  const melToHz = frac => { const lo = 2595 * Math.log10(1 + D.spec.fmin / 700), hi = 2595 * Math.log10(1 + D.spec.fmax / 700); return 700 * (10 ** ((lo + (hi - lo) * frac) / 2595) - 1); };
  const hzToFrac = hz => { const lo = 2595 * Math.log10(1 + D.spec.fmin / 700), hi = 2595 * Math.log10(1 + D.spec.fmax / 700); return (2595 * Math.log10(1 + hz / 700) - lo) / (hi - lo); };

  // ---- shared widgets: toast, dialogs ----------------------
  const css = `
  .or-toast{position:fixed;left:50%;bottom:26px;translate:-50% 12px;background:var(--or-toast-bg,#16241f);color:var(--or-toast-ink,#fff);font:500 13px/1.4 var(--or-font,system-ui,sans-serif);padding:11px 16px;border-radius:10px;box-shadow:0 10px 40px #0004;opacity:0;pointer-events:none;transition:opacity .2s,translate .2s;z-index:90;max-width:min(440px,calc(100vw - 32px))}
  .or-toast.show{opacity:1;translate:-50% 0}
  dialog.or-dialog{border:0;padding:0;border-radius:var(--or-radius,16px);background:var(--or-surface,#fff);color:var(--or-ink,#1c2a26);font:400 14px/1.5 var(--or-font,system-ui,sans-serif);width:min(540px,calc(100vw - 32px));max-height:calc(100dvh - 32px);overflow:auto;box-shadow:0 30px 100px #0006;opacity:0;transition-property:opacity,transform,display,overlay;transition-duration:.22s;transition-timing-function:ease-out;transition-behavior:allow-discrete}
  dialog.or-dialog[open]{opacity:1}
  @starting-style{dialog.or-dialog[open]{opacity:0}}
  @media (prefers-reduced-motion:no-preference){dialog.or-dialog{transform:translateY(10px) scale(.98)}dialog.or-dialog[open]{transform:none}@starting-style{dialog.or-dialog[open]{transform:translateY(10px) scale(.98)}}}
  @media (prefers-reduced-motion:reduce){dialog.or-dialog{transition-duration:.1s}}
  dialog.or-dialog::backdrop{background:var(--or-backdrop,#0b1512b3);backdrop-filter:blur(3px)}
  .or-dialog form{display:grid;gap:18px;padding:26px}
  .or-dialog header{display:flex;gap:14px;justify-content:space-between;align-items:flex-start}
  .or-dialog h2{margin:0;font:700 20px/1.2 var(--or-display,var(--or-font,system-ui,sans-serif));letter-spacing:-.01em;text-wrap:balance}
  .or-dialog header p{margin:6px 0 0;color:var(--or-muted,#6c7a74);font-size:13px}
  .or-x{flex:none;width:32px;height:32px;border-radius:50%;border:1px solid var(--or-line,#dfe6e1);background:none;color:inherit;font-size:16px;cursor:pointer}
  .or-rows{display:grid;gap:0;border:1px solid var(--or-line,#dfe6e1);border-radius:12px}
  .or-rows>*{display:flex;gap:12px;align-items:center;justify-content:space-between;padding:11px 14px;font-size:13px}
  .or-rows>*+*{border-top:1px solid var(--or-line,#dfe6e1)}
  .or-rows small{display:block;color:var(--or-muted,#6c7a74);font-size:12px}
  .or-rows input[type=checkbox]{width:18px;height:18px;accent-color:var(--or-accent,#1d745f);flex:none}
  .or-rows input[type=file]{flex:1;min-width:0;max-width:230px;font:inherit;font-size:12px}
  .or-rows input[type=url],.or-rows input[type=text],.or-rows select{flex:1;min-width:0;max-width:260px;font:inherit;font-size:13px;color:inherit;background:var(--or-field,transparent);border:1px solid var(--or-line,#dfe6e1);border-radius:8px;padding:7px 9px}
  .or-ok{color:var(--or-good,#1d8a5f);font-weight:700}.or-need{color:var(--or-warn,#b7791f);font-weight:700}
  .or-link{display:flex;gap:8px}.or-link input{flex:1;min-width:0;font:500 12px/1 ui-monospace,SFMono-Regular,Menlo,monospace;color:inherit;background:var(--or-field,#f4f6f3);border:1px solid var(--or-line,#dfe6e1);border-radius:9px;padding:10px 11px}
  .or-note{margin:0;font-size:12px;color:var(--or-muted,#6c7a74)}
  .or-actions{display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap}
  .or-btn{font:600 13px/1 var(--or-font,system-ui,sans-serif);padding:11px 16px;border-radius:10px;border:1px solid var(--or-line,#dfe6e1);background:none;color:inherit;cursor:pointer}
  .or-btn.primary{background:var(--or-accent,#1d745f);border-color:var(--or-accent,#1d745f);color:var(--or-accent-ink,#fff)}
  .or-btn[disabled]{opacity:.45;cursor:not-allowed}
  .or-code{margin:0;padding:10px 12px;border-radius:12px;background:var(--or-ink);color:var(--or-surface);font:500 12px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace;overflow:auto}
  .or-btn:focus-visible,.or-x:focus-visible{outline:2px solid var(--or-accent,#1d745f);outline-offset:2px}`;
  document.head.append(Object.assign(document.createElement('style'), { textContent: css }));

  let toastEl, toastTimer;
  function toast(msg) {
    toastEl ??= document.body.appendChild(Object.assign(document.createElement('div'), { className: 'or-toast' }));
    toastEl.setAttribute('role', 'status');
    toastEl.textContent = msg; toastEl.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.remove('show'), 3400);
  }
  function dialog(id, title, intro, body, actions) {
    $('#' + id)?.remove();
    const d = document.createElement('dialog');
    d.id = id; d.className = 'or-dialog'; d.setAttribute('closedby', 'any'); d.setAttribute('aria-labelledby', id + '-title');
    d.innerHTML = `<form method="dialog"><header><div><h2 id="${id}-title">${title}</h2><p>${intro}</p></div><button class="or-x" value="cancel" aria-label="Close" formnovalidate>×</button></header>${body}<div class="or-actions">${actions}</div></form>`;
    document.body.append(d);
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      d.addEventListener('click', e => {
        if (e.target !== d) return;
        const r = d.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close('cancel');
      });
    }
    d.addEventListener('close', () => d.remove());
    d.showModal();
    return d;
  }
  const LISTEN_SECONDS = 1;
  const setupRows = () => `
        <label for="or-opt-input"><span>Input<small>Listeners can play the damaged recording that A and B restored. Off: A and B only.</small></span><input type="checkbox" id="or-opt-input"${ws.setup.input !== false ? ' checked' : ''}></label>
        <label for="or-opt-tie"><span>Allow “It’s a tie”<small>Off: listeners have to pick one.</small></span><input type="checkbox" id="or-opt-tie"${ws.setup.tie ? ' checked' : ''}></label>
        <label for="or-opt-listen"><span>Short listen before voting<small>At least ${LISTEN_SECONDS} s each for A and B. Off: vote at any time.</small></span><input type="checkbox" id="or-opt-listen"${ws.setup.listen ? ' checked' : ''}></label>`;
  const readSetup = d => ({ input: $('#or-opt-input', d).checked, tie: $('#or-opt-tie', d).checked, listen: $('#or-opt-listen', d).checked });
  // Query string for a link to the A/B player that carries the setup.
  const setupQuery = (o = ws.setup) => ['input', 'tie', 'listen'].filter(k => o[k] === false).map(k => `&${k}=0`).join('');
  function openSetup({ requireBoth = false } = {}) {
    const d = dialog('or-setup', 'Comparison setup', 'What listeners can hear, and how they can answer.', `<div class="or-rows">${setupRows()}</div>
      <p class="or-note">With the first two off, listeners hear A and B and must choose one.</p>`,
      '<button class="or-btn" value="cancel">Cancel</button><button class="or-btn primary" value="apply">Apply</button>');
    if (requireBoth) {
      $('#or-opt-listen', d).closest('label').hidden = true;
      $('.or-note', d).textContent = `Play A and B for at least ${LISTEN_SECONDS} second each before voting. Playing the input is optional.`;
    }
    d.addEventListener('close', () => { if (d.returnValue !== 'apply') return; Object.assign(ws.setup, readSetup(d)); ws.emit(); });
  }
  function openResultShare(scope) {
    const c = ws.current();
    if (!modelHasAudio(c)) return toast('Upload results before sharing this card.');
    const d = dialog('or-result-share', 'Share result', 'Create a read-only preview of the model card.', `
      <div class="or-rows"><label for="or-result-anonymous"><span>Anonymize model card<small>Hide its name, version, team and provenance links in the shared view.</small></span><input id="or-result-anonymous" type="checkbox"></label></div>`,
      '<button class="or-btn" value="cancel">Cancel</button><button class="or-btn primary" value="create">Create preview link</button>');
    d.addEventListener('close', async () => {
      if (d.returnValue !== 'create') return;
      const anonymous = $('#or-result-anonymous', d).checked;
      if (backend) {
        try {
          const link = await backend.request('cards/' + c.id + '/shares', 'POST', { anonymous });
          ws.links.push(link);
          ws.emit();
          const params = new URLSearchParams({ shared: link.token });
          if (scope) params.set('degradation', scope);
          openLink('Share result', 'Anyone with this link can listen and view metrics.', 'model.html?' + params);
        } catch (error) { toast(error.message); }
        return;
      }
      let link = ws.links.find(link => link.card === c.id && !!link.token === anonymous);
      if (!link) {
        link = { card: c.id, label: `${modelName(c)}${anonymous ? ' · anonymous' : ''}` };
        if (anonymous) link.token = crypto.randomUUID();
        ws.links.push(link);
        ws.emit();
      }
      const target = link.token ? 'shared=' + encodeURIComponent(link.token) : 'result=' + encodeURIComponent(c.id);
      const degradation = scope ? '&degradation=' + encodeURIComponent(scope) : '';
      openLink('Share result', 'Open the audio and metrics in the read-only model card.', 'model.html?' + target + degradation);
    });
  }

  function openPublish() {
    const card = ws.current();
    if (!modelReady(card)) {
      return toast('Publishing requires at least one complete result. Pilot reports can stay private.');
    }
    const simple = isSimple(card.track);
    const coverage = simple ? `${classResults(card, true).length} / ${CLASSES.length} classes` : 'Complete';
    const d = dialog('or-publish', `Publish ${esc(modelName(card))}`, 'Complete results join the public leaderboard.', `
      <div class="or-rows">
        <div><span>Complete results</span><span class="or-ok">${coverage}</span></div>
        <label for="or-repo"><span>Public code <span class="or-need">required</span></span><input type="url" id="or-repo" placeholder="https://github.com/your-lab/harmonia" autocomplete="off"></label>
        <label for="or-weights"><span>Model weights<small>Optional</small></span><input type="url" id="or-weights" placeholder="https://huggingface.co/…" autocomplete="off"></label>
        <label for="or-paper"><span>Paper<small>Optional</small></span><input type="url" id="or-paper" placeholder="https://arxiv.org/abs/…" autocomplete="off"></label>
      </div>
      <p class="or-note">${backend ? 'The card and its complete listening results are visible without signing in. You can unpublish at any time.' : 'Your rating stays provisional until enough distinct listeners have compared it. You can unpublish at any time. Preview only: nothing is published.'}</p>`,
      '<button class="or-btn" value="cancel">Not yet</button><button class="or-btn primary" value="publish" id="or-go" disabled>Publish this version</button>');
    const repo = $('#or-repo', d), go = $('#or-go', d);
    repo.oninput = () => { go.disabled = !/^https?:\/\/\S+\.\S+/.test(repo.value.trim()); };
    repo.value = card.code || '';
    $('#or-weights', d).value = card.weights || '';
    $('#or-paper', d).value = card.paper || '';
    repo.oninput();
    d.addEventListener('close', async () => {
      if (d.returnValue !== 'publish') return;
      if (backend) {
        try {
          backend.update(await backend.request('cards/' + card.id + '/publish', 'PUT', {
            code: repo.value.trim(), weights: $('#or-weights', d).value.trim(), paper: $('#or-paper', d).value.trim(),
          }));
          toast('Model card published.');
        } catch (error) { toast(error.message); }
        return;
      }
      Object.assign(card, { status: 'published', code: repo.value.trim(),
        weights: $('#or-weights', d).value.trim(), paper: $('#or-paper', d).value.trim(), date: 'Today' });
      useCard(); ws.emit(); toast(`${modelName(card)} is on the leaderboard as provisional. Preview only.`);
    });
  }

  // ---- app chrome: top bar, workspace sub-nav, sign-in gate ------------------
  // ---- the app shell: a sidebar of places, a breadcrumb bar, a one-line footer ----
  const icon = d => `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const IC = {
    home: icon('<path d="M3.5 9.5 10 4l6.5 5.5V16a1 1 0 0 1-1 1H12v-4.5H8V17H4.5a1 1 0 0 1-1-1z"/>'),
    arena: icon('<circle cx="7" cy="10" r="4"/><circle cx="13" cy="10" r="4"/>'),
    board: icon('<path d="M4.5 16v-5M10 16V4.5M15.5 16V8"/>'),
    data: icon('<ellipse cx="10" cy="5" rx="6" ry="2.2"/><path d="M4 5v10c0 1.2 2.7 2.2 6 2.2s6-1 6-2.2V5M4 10c0 1.2 2.7 2.2 6 2.2s6-1 6-2.2"/>'),
    models: icon('<rect x="3.5" y="4" width="13" height="12" rx="2"/><path d="M7 8h6M7 11.5h4"/>'),
    studies: icon('<path d="M4 13v-2a6 6 0 0 1 12 0v2"/><rect x="3" y="12" width="3.5" height="5" rx="1.2"/><rect x="13.5" y="12" width="3.5" height="5" rx="1.2"/>'),
    tools: icon('<path d="M7.5 6 3.5 10l4 4M12.5 6l4 4-4 4"/>'),
    user: icon('<circle cx="10" cy="7" r="3"/><path d="M4 17c.8-3 3.2-4.5 6-4.5s5.2 1.5 6 4.5"/>'),
    menu: icon('<path d="M3.5 6h13M3.5 10h13M3.5 14h13"/>'),
  };
  const SIDE = [
    ['', '', [['index.html', 'Home', 'home', IC.home]]],
    ['Community', 'Public', [['versus.html', 'Arena', 'arena', IC.arena], ['leaderboard.html', 'Leaderboard', 'leaderboard', IC.board]]],
    ['Resources', '', [
      ['datasets.html', 'Datasets', 'datasets', IC.data],
      ['evaluation.html', 'Evaluation protocol', 'evaluation', IC.tools],
    ]],
    ['Workspace', 'Private', [
      ['workspace.html', 'My models', 'cards', IC.models],
      ['leaderboard.html?view=workspace', 'My leaderboard', 'workspace-leaderboard', IC.board],
      ['studies.html', 'Listening studies', 'studies', IC.studies],
    ]],
    ['Account & tools', '', [['tools.html', 'API & tools', 'tools', IC.tools], ['account.html', 'Account', 'account', IC.user]]],
  ];
  const initials = name => name.trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
  const MARK = '<i><svg viewBox="0 0 32 32" fill="none" aria-hidden="true"><path d="M4 16h3l2-7 4 14 4-19 4 24 3-16 2 4h2" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></i>';
  // Marks the current place in the sidebar and names it in the breadcrumb.
  function mark(key) {
    $$('#side [data-nav]').forEach(a => a.toggleAttribute('aria-current', a.dataset.nav === key));
    const group = SIDE.find(g => g[2].some(i => i[2] === key)), item = group?.[2].find(i => i[2] === key);
    const crumb = $('#crumb'); if (!crumb) return;
    crumb.innerHTML = `<span>${group?.[0] || 'OpenRestor'}</span><span aria-hidden="true">/</span><strong>${item ? item[1] : esc(document.title.split('·').pop().trim() || 'OpenRestor')}</strong>`;
  }
  // The drawer slides only when the menu opens or closes it, never when the window crosses the breakpoint.
  let slideT;
  const setMenu = open => {
    const b = document.body; b.classList.add('side-slide'); clearTimeout(slideT); slideT = setTimeout(() => b.classList.remove('side-slide'), 300);
    b.classList.toggle('side-open', open); $('#menu')?.setAttribute('aria-expanded', String(open));
  };
  const isHome = () => { const f = location.pathname.split('/').pop(); return f === '' || f === 'index.html'; };
  function top(current, { showAccount = true } = {}) {
    const key = current === 'workspace' ? 'cards' : current || (isHome() ? 'home' : '');
    let side = $('#side');
    if (!side) {
      side = document.createElement('aside'); side.id = 'side'; side.className = 'side';
      document.body.prepend(side);
      const scrim = document.createElement('div'); scrim.className = 'side-scrim'; scrim.onclick = () => setMenu(false);
      document.body.append(scrim);
      addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('side-open')) setMenu(false); });
    }
    document.body.classList.add('has-side');
    side.innerHTML = `<a class="brand" href="index.html" aria-label="OpenRestor home">${MARK}<span>openrestor<small>Music restoration benchmark</small></span></a>
      <nav aria-label="OpenRestor">${SIDE.map(([title, tag, items]) => `<div class="side-group">${title ? `<p>${title}${tag ? `<small>${tag}</small>` : ''}</p>` : ''}
        ${items.map(([href, label, id, ic]) => `<a class="item" href="${href}" data-nav="${id}">${ic}${label}</a>`).join('')}</div>`).join('')}</nav>
      <div class="side-foot"><b>Open research</b><p>Made by the VITA laboratory at EPFL, Lausanne.</p><a href="about.html">About the project →</a></div>`;
    const el = $('#top'); el.className = 'crumbbar';
    el.innerHTML = `<button type="button" class="menu" id="menu" aria-controls="side" aria-expanded="false" aria-label="Menu">${IC.menu}</button>
      <a class="brand mini" href="index.html" aria-label="OpenRestor home">${MARK}</a>
      <p class="crumb" id="crumb"></p>
      <div class="top-end"><div class="top-right" id="topRight"></div><div class="top-acts">${!showAccount ? '' : ws.user ? `<a class="avatar" href="account.html" title="Account: ${esc(ws.user.name)}" aria-label="Account: ${esc(ws.user.name)}">${esc(initials(ws.user.name))}</a>` : '<a class="btn solid" href="signin.html">Sign in</a>'}</div></div>`;
    $('#menu').onclick = () => setMenu(!document.body.classList.contains('side-open'));
    mark(key);
    foot();
  }
  // Footer: who makes OpenRestor, who funds it, the date and the privacy notice, on one line.
  const UPDATED = '11 December 2026';
  function foot() {
    const el = $('#foot'); if (!el) return;
    el.className = 'foot';
    if (el.parentElement === document.body && !document.body.classList.contains('app')) document.body.classList.add('has-foot');
    el.innerHTML = `<div class="foot-in"><p><b>OpenRestor</b> · made by <a href="https://www.epfl.ch/labs/vita/" target="_blank" rel="noopener">VITA, EPFL<span aria-hidden="true"> ↗</span></a></p></div>`;
  }
  // Workspace pages: mark the place in the sidebar, and show that page's actions in a slim row if it has any.
  function sub(current, side = '') {
    mark(current);
    const el = $('#sub'); if (!el) return;
    el.className = 'sub'; el.hidden = !side;
    el.innerHTML = side ? `<div class="sub-side">${side}</div>` : '';
  }
  // Workspace pages are private: without a session they send you to sign in, then bring you back.
  function requireUser() {
    if (ws.user) return true;
    location.replace('signin.html?next=' + encodeURIComponent(location.pathname.split('/').pop() + location.search));
    return false;
  }
  function signIn(user) { ws.user = user; ws.emit(); }
  async function signOut() {
    if (backend) await backend.request('session', 'DELETE');
    ws.user = null;
    ws.emit();
  }

  // ---- workspace dialogs: create a card, upload results, details, studies ----
  const uploadRows = (batch = true) => `
        ${batch ? '<label for="or-u-bundle"><span>Submission package ZIP<small>One class or all 19 Synthetic Simple classes.</small></span><input type="file" id="or-u-bundle" accept=".zip,application/zip"></label>' : ''}
        ${batch ? '<p class="or-note">Or select the separate export files below.</p>' : ''}
        <label for="or-u-audio"><span>Restored Test ZIP</span><input type="file" id="or-u-audio" accept=".zip,application/zip"${batch ? ' multiple' : ''} required></label>
        <label for="or-u-metrics"><span>Evaluation metrics JSON</span><input type="file" id="or-u-metrics" accept=".json,application/json"${batch ? ' multiple' : ''} required></label>
        ${batch ? '<label for="or-u-folder" hidden><span>Or choose an exports folder<small>The importer looks for restored_test.zip and evaluation_metrics.json in its subfolders.</small></span><input type="file" id="or-u-folder" webkitdirectory multiple></label>' : ''}
        <div><span>Detected track and class<small>Read from the uploaded files.</small></span><output id="or-u-track">Select both files</output></div>`;
  const UPLOAD_NOTE = 'Upload a submission package, or select a Test ZIP and its Evaluation JSON. For Synthetic Simple, one class, several classes or all 19 classes belong to the same model card. Track and classes are detected from the files.';
  const uploadFooter = () => `<p class="or-note">${UPLOAD_NOTE} <a href="evaluation.html#prepare-submission">Prepare a submission</a></p><p class="or-need" id="or-u-error" role="status"></p>`;
  function handleResultSubmission(d, value, commit) {
    const zip = $('#or-u-audio', d), metrics = $('#or-u-metrics', d);
    const folder = $('#or-u-folder', d);
    const bundle = $('#or-u-bundle', d);
    const track = $('#or-u-track', d), error = $('#or-u-error', d);
    let inspection = 0;
    if (folder && 'webkitdirectory' in folder) folder.closest('label').hidden = false;
    async function selectedFiles() {
      if (bundle?.files.length) return ORSubmission.expandBundle(bundle.files[0]);
      const directory = [...(folder?.files || [])];
      return directory.length ? {
        zips: directory.filter(file => file.name === 'restored_test.zip'),
        reports: directory.filter(file => file.name === 'evaluation_metrics.json'),
      } : { zips: [...zip.files], reports: [...metrics.files] };
    }
    const display = detected => { track.textContent = [detected.track, detected.cls].filter(Boolean).join(' · '); };
    const refresh = async event => {
      const request = ++inspection;
      error.textContent = '';
      track.textContent = 'Select both files';
      if (event.target === folder) {
        zip.value = metrics.value = '';
        if (bundle) bundle.value = '';
      } else if (event.target === bundle) {
        zip.value = metrics.value = '';
        if (folder) folder.value = '';
      } else if (folder) {
        folder.value = '';
        if (bundle) bundle.value = '';
      }
      const fromFolder = !!folder?.files.length;
      zip.required = metrics.required = !fromFolder && !bundle?.files.length;
      let zips, reports;
      try { ({ zips, reports } = await selectedFiles()); }
      catch (failure) { if (request === inspection) error.textContent = failure.message; return; }
      if (request !== inspection) return;
      if (!zips.length || !reports.length) {
        if (fromFolder) track.textContent = 'The folder does not contain both required export files.';
        return;
      }
      if (zips.length > 1 || reports.length > 1) {
        track.textContent = `${zips.length} ZIP · ${reports.length} JSON. Checked on import.`;
        return;
      }
      try {
        const detected = await ORSubmission.inspect(zips[0], reports[0]);
        if (request === inspection) display(detected);
      } catch (failure) {
        if (request === inspection) error.textContent = failure.message;
      }
    };
    zip.addEventListener('change', refresh);
    metrics.addEventListener('change', refresh);
    folder?.addEventListener('change', refresh);
    bundle?.addEventListener('change', refresh);
    d.querySelector('form').addEventListener('submit', async event => {
      const button = event.submitter;
      if (button?.value !== value) return;
      event.preventDefault();
      button.disabled = zip.disabled = metrics.disabled = true;
      if (folder) folder.disabled = true;
      if (bundle) bundle.disabled = true;
      ++inspection;
      error.textContent = '';
      try {
        const { zips, reports } = await selectedFiles();
        const submissions = [];
        for await (const { zip: file, metricsFile, detected } of ORSubmission.inspectBatch(zips, reports)) {
          if (!d.open) return;
          const { track, cls, degradationClass, modelHash, runId } = detected;
          display(detected);
          error.textContent = `Checking export ${submissions.length + 1} of ${zips.length}…`;
          const evaluation = await ORSubmission.verify(file, detected);
          submissions.push({ file, metricsFile, track, cls, degradationClass, modelHash, runId, evaluation });
        }
        if (!d.open) return;
        if (backend) error.textContent = 'Sending exports to storage and validating audio. Keep this page open…';
        await commit(submissions);
        d.close(value);
      } catch (failure) {
        error.textContent = failure.message;
      } finally {
        button.disabled = zip.disabled = metrics.disabled = false;
        if (folder) folder.disabled = false;
        if (bundle) bundle.disabled = false;
      }
    });
  }
  const VERSION_GROUPS = Array.from({ length: 10 }, (_, major) =>
    Array.from({ length: 10 }, (_, minor) => `v${major}.${minor}`));
  const VERSIONS = VERSION_GROUPS.flat();
  const sameModelScope = (card, name, track) =>
    card.name.toLowerCase() === name.toLowerCase() && card.track === track;

  async function uploadToBackend(submissions, card, name = '', version = '') {
    const form = new FormData();
    form.set('name', name);
    form.set('version', version);
    for (const { file, metricsFile } of submissions) {
      form.append('zips', file);
      form.append('reports', metricsFile);
    }
    return backend.update(await backend.request(card ? 'cards/' + card.id + '/results' : 'cards', 'POST', form));
  }

  async function saveSubmissions(card, submissions) {
    const simple = isSimple(card.track);
    if (submissions.some(result => result.track !== card.track)) {
      throw new Error('This export belongs to a different track. Create a separate model card for that track.');
    }
    if (!simple && submissions.length > 1) throw new Error('Select one export for this track.');
    if (new Set(submissions.map(result => result.cls)).size !== submissions.length) {
      throw new Error('Select at most one export per degradation class.');
    }
    if (card.status === 'published' && submissions.some(result => result.evaluation.pilot)) {
      throw new Error('Published results need the full Evaluation split. Import pilots into a private card.');
    }
    if (card.track === TRACKS[1]) {
      const hashes = [...classResults(card), ...submissions].map(result => result.modelHash).filter(Boolean);
      if (new Set(hashes).size > 1) {
        throw new Error('Synthetic Simple Blind uses the same model across classes. Create a new version for a different model or checkpoint.');
      }
    }
    const entries = [];
    for (const { file, cls, degradationClass, modelHash, runId, evaluation } of submissions) {
      const audioKey = simple ? `${card.id}:${degradationClass}` : card.id;
      const { matched, total } = await ORListening.storeSelection({ ...card, cls, audioKey }, [file]);
      entries.push([cls, {
        audioKey, modelHash, runId, evaluation, files: total, metrics: true,
        hasLocalAudio: matched > 0, audioRevision: Date.now(),
      }]);
    }
    if (simple) {
      card.results = { ...card.results, ...Object.fromEntries(entries) };
      card.preferredClass = entries.at(-1)[0];
    } else {
      Object.assign(card, entries[0][1]);
    }
    card.date = 'Today';
  }

  function openCreate(done, base = null) {
    const title = base ? `New version of ${esc(base.name)}` : 'Create a model card';
    const used = base ? new Set(ws.cards.filter(card => sameModelScope(card, base.name, base.track)).map(card => card.ver)) : new Set();
    const defaultVersion = base ? VERSIONS.slice(VERSIONS.indexOf(base.ver) + 1).find(version => !used.has(version)) : 'v1.0';
    const versionOptions = VERSION_GROUPS.map((versions, major) =>
      `<optgroup label="v${major}.x">${versions.map(version =>
        `<option${version === defaultVersion ? ' selected' : ''}${used.has(version) ? ' disabled' : ''}>${version}</option>`).join('')}</optgroup>`).join('');
    const d = dialog('or-create', title, 'Choose the submission files to create a private model card.', `
      <div class="or-rows">
        <label for="or-c-name"><span>Model name</span><input type="text" id="or-c-name" autocomplete="off" required value="${esc(base?.name || '')}"${base ? ' readonly' : ''}></label>
        <label for="or-c-ver"><span>Version</span><select id="or-c-ver" required><option value="">Select a version</option>${versionOptions}</select></label>
      ${uploadRows(!base || isSimple(base.track))}
      </div>${uploadFooter()}`,
      '<button class="or-btn" value="cancel" formnovalidate>Cancel</button><button class="or-btn primary" value="create">Create private card</button>');
    handleResultSubmission(d, 'create', async submissions => {
      const { track } = submissions[0];
      const name = $('#or-c-name', d).value.trim(), ver = $('#or-c-ver', d).value.trim();
      if (!name || !VERSIONS.includes(ver)) throw new Error('Enter a model name and select a version.');
      if (ws.cards.some(card => card.ver === ver && sameModelScope(card, name, track))) {
        throw new Error('This model version already exists on this track. Open its card and add the results there.');
      }
      if (base && base.track !== track) {
        throw new Error('This export belongs to a different track. Create a separate model card for that track.');
      }
      if (backend) {
        const saved = await uploadToBackend(submissions, null, name, ver);
        done?.(saved);
        return;
      }
      const card = { id: `${name}-${ver}`.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + crypto.randomUUID(),
        name, ver, track, cls: '', status: 'private' };
      await saveSubmissions(card, submissions);
      ws.cards.unshift(card);
      useCard(card.id);
      ws.emit();
      done?.(card);
    });
  }
  function openUpload(done) {
    const c = ws.current();
    const d = dialog('or-upload', 'Upload evaluation results', `Add results for ${esc(modelName(c))}. Uploading a class again replaces that class’s result.`, `
      <div class="or-rows">${uploadRows(isSimple(c.track))}</div>${uploadFooter()}`,
      '<button class="or-btn" value="cancel" formnovalidate>Cancel</button><button class="or-btn primary" value="upload">Upload results</button>');
    handleResultSubmission(d, 'upload', async submissions => {
      if (backend) {
        const card = await uploadToBackend(submissions, c);
        done?.(card.preferredClass);
        toast('Results validated and stored.');
        return;
      }
      await saveSubmissions(c, submissions);
      done?.(c.preferredClass);
      ws.emit();
      toast(`${submissions.length} result${submissions.length === 1 ? '' : 's'} imported in this browser.`);
    });
  }
  function openCard() {
    const c = ws.current(), row = (k, v) => `<div><span>${k}</span><span>${v}</span></div>`;
    const url = (id, label, hint, v, ph) => `<label for="or-d-${id}"><span>${label}<small>${hint}</small></span><input type="url" id="or-d-${id}" value="${esc(v || '')}" placeholder="${ph}" autocomplete="off"></label>`;
    const d = dialog('or-card', esc(modelName(c)), 'Submission details and provenance for this model version.', `
      <div class="or-rows">
        ${row('Evaluation track', esc(c.track))}
        ${row('Dataset', c.track.startsWith('Synthetic Simple') ? 'Synthetic Simple v1.0' : esc(c.track) + ' v1.0')}
        ${isSimple(c.track) ? row('Complete class results', `${classResults(c, true).length} / ${CLASSES.length}`) : row('Restored Test outputs', `${c.files || 0} / 100`)}
        ${url('code', 'Source code', 'Required for publication', c.code, 'https://github.com/…')}
        ${url('weights', 'Model weights', 'Optional', c.weights, 'https://huggingface.co/…')}
        ${url('paper', 'Paper', 'Optional', c.paper, 'https://arxiv.org/abs/…')}
      </div>
      <p class="or-note">Evaluation metrics come from the participant’s JSON.</p>`,
      '<button class="or-btn" value="cancel">Close</button><button class="or-btn primary" value="save">Save details</button>');
    d.addEventListener('close', async () => {
      if (d.returnValue !== 'save') return;
      if (backend) {
        const values = Object.fromEntries(['code', 'weights', 'paper'].map(key => [key, $('#or-d-' + key, d).value.trim()]));
        try {
          backend.update(await backend.request('cards/' + c.id + '/details', 'PATCH', values));
          toast('Details saved.');
        } catch (error) { toast(error.message); }
        return;
      }
      for (const k of ['code', 'weights', 'paper']) c[k] = $('#or-d-' + k, d).value.trim();
      ws.emit(); toast('Details saved for this tab.');
    });
  }
  const STUDY_GOAL = demoBoot?.studyGoal || clips.length || 3;
  const studyHref = s => (backend ? 'demo-study.html?study=' : 'versus.html?study=') + encodeURIComponent(s.id);
  function studyScore(s) {
    if (backend) return s.score;
    const choices = Object.values(s.choices || {});
    if (choices.length < STUDY_GOAL) return null;
    const points = choices.reduce((total, choice) => total + (choice === 'win' ? 1 : choice === 'tie' ? 0.5 : 0), 0);
    return Math.round(100 * points / choices.length);
  }
  function openStudyShare(s) {
    openLink('Share listening study', 'Invite listeners to choose between anonymous A and B versions.',
      studyHref(s));
  }
  function openStudy(scope) {
    const eligible = ws.cards.filter(modelHasAudio);
    if (!eligible.length) return toast('Upload results for a model version before creating a listening study.');
    const current = eligible.find(c => c.id === ws.card) || eligible[0];
    if (backend) return openBackendStudy(eligible, current, scope);
    const d = dialog('or-study', 'Create a listening study', 'Invite listeners to choose between anonymous A and B versions.', `
      <div class="or-rows">
        <label for="or-s-name"><span>Study name</span><input type="text" id="or-s-name" value="${esc(current.name)} listening study" autocomplete="off"></label>
        <label for="or-s-card"><span>Model version</span><select id="or-s-card">${eligible.map(c => `<option value="${esc(c.id)}"${c === current ? ' selected' : ''}>${esc(modelName(c))}</option>`).join('')}</select></label>
        <label for="or-s-rival"><span>Compare with</span><select id="or-s-rival">${['sonic', 'bloom', 'lp'].map(id => `<option value="${id}">${esc(sys(id).name)} · ${esc(sys(id).ver)}</option>`).join('')}</select></label>
${setupRows()}
      </div>
      <p class="or-note">The demo preference score appears after ${STUDY_GOAL} choices. Ties count as half a choice for each model. Results stay in this study.</p>`,
      '<button class="or-btn" value="cancel">Cancel</button><button class="or-btn primary" value="create">Create study</button>');
    d.addEventListener('close', () => {
      if (d.returnValue !== 'create') return;
      const study = {
        id: Date.now(), name: $('#or-s-name', d).value.trim() || 'Listening study', card: $('#or-s-card', d).value,
        rival: $('#or-s-rival', d).value, votes: 0, listeners: 0, choices: {}, status: 'active', date: 'Today', setup: readSetup(d),
      };
      ws.studies.unshift(study);
      ws.emit();
      openStudyShare(study);
    });
  }
  function openBackendStudy(eligible, current, scope) {
    const option = (value, label, selected = false) => `<option value="${esc(value)}"${selected ? ' selected' : ''}>${esc(label)}</option>`;
    const d = dialog('or-study', 'Create a listening study', 'Invite listeners to compare two restorations of the same Test excerpt.', `
      <div class="or-rows">
        <label for="or-s-name"><span>Study name</span><input type="text" id="or-s-name" maxlength="100" required value="${esc(current.name)} listening study"></label>
        <label for="or-s-card"><span>Model version</span><select id="or-s-card">${eligible.map(c => option(c.id, modelName(c), c === current)).join('')}</select></label>
        <label for="or-s-class"><span>Test result</span><select id="or-s-class"></select></label>
        <label for="or-s-rival"><span>Compare with</span><select id="or-s-rival"></select></label>
        <label for="or-s-count"><span>Comparisons per listener<small id="or-s-available"></small></span>
          <select id="or-s-count"></select></label>
        <label for="or-s-custom" id="or-s-custom-row" hidden><span>Custom count</span>
          <input id="or-s-custom" type="number" min="1" step="1" value="10"></label>
      </div>
      <p class="or-note">Each excerpt appears once per listener, in random order. Listeners can return to this link in the same browser to continue. Ties count as half a point.</p>`,
      '<button class="or-btn" value="cancel" formnovalidate>Cancel</button><button class="or-btn primary" value="create">Create study</button>');
    const version = $('#or-s-card', d), degradation = $('#or-s-class', d), rival = $('#or-s-rival', d);
    const count = $('#or-s-count', d), custom = $('#or-s-custom', d);
    const resultsFor = card => isSimple(card.track) ? classResults(card).map(r => r.cls) : [''];
    const updateCount = () => {
      const card = eligible.find(c => c.id === version.value);
      const view = cardView(card, degradation.value);
      const ids = new Set(view.testIds || []);
      const other = eligible.find(c => c.id === rival.value);
      const candidates = other ? cardView(other, degradation.value).testIds || []
        : (window.OR_TEST_LISTENING?.sets[view.listeningDataset] || []).map(entry => entry.id);
      const maximum = candidates.filter(id => ids.has(id)).length;
      const previous = count.value;
      const presets = [...new Set([10, 25, 50, 100, maximum].filter(n => n > 0 && n <= maximum))].sort((a, b) => a - b);
      count.innerHTML = presets.map(n => option(String(n), String(n))).join('') + option('custom', 'Custom');
      count.value = presets.includes(Number(previous)) || previous === 'custom' ? previous : String(Math.min(10, maximum));
      custom.max = maximum;
      custom.value = Math.max(1, Math.min(Number(custom.value) || 10, maximum));
      $('#or-s-available', d).textContent = `Up to ${maximum} matching Test excerpts available.`;
      $('#or-s-custom-row', d).hidden = count.value !== 'custom';
      custom.required = count.value === 'custom';
      custom.disabled = count.value !== 'custom';
      $('[value="create"]', d).disabled = maximum === 0;
    };
    const updateOpponents = () => {
      const card = eligible.find(c => c.id === version.value);
      rival.innerHTML = option('', 'OpenRestor demo baseline') + eligible
        .filter(c => c !== card && (c.track === card.track || isSimple(c.track) && isSimple(card.track))
          && resultsFor(c).includes(degradation.value))
        .map(c => option(c.id, modelName(c))).join('');
      updateCount();
    };
    const update = selected => {
      const card = eligible.find(c => c.id === version.value);
      degradation.innerHTML = resultsFor(card).map(cls => option(cls, cls || card.track, cls === selected)).join('');
      updateOpponents();
    };
    update(scope || current.preferredClass);
    version.onchange = () => update();
    degradation.onchange = updateOpponents;
    rival.onchange = updateCount;
    count.onchange = () => {
      $('#or-s-custom-row', d).hidden = count.value !== 'custom';
      custom.required = count.value === 'custom';
      custom.disabled = count.value !== 'custom';
    };
    d.querySelector('form').addEventListener('submit', async event => {
      if (event.submitter?.value !== 'create') return;
      event.preventDefault();
      event.submitter.disabled = true;
      try {
        const study = await backend.request('studies', 'POST', {
          card: version.value, scope: degradation.value, opponent: rival.value, name: $('#or-s-name', d).value.trim(),
          comparisons: Number(count.value === 'custom' ? custom.value : count.value),
        });
        ws.studies.unshift(study);
        ws.emit();
        d.close('create');
        openStudyShare(study);
      } catch (error) { toast(error.message); }
      finally { event.submitter.disabled = false; }
    });
  }
  // Published dataset links and simulated model-card downloads.
  const DATASETS = [
    { id: 'simple', name: 'Synthetic Simple', tone: 'a', slug: 'synthetic-simple', bundle: 'synthetic-simple', downloadSize: '2.56 TB', tracks: ['Synthetic Simple Informed', 'Synthetic Simple Blind'], what: 'One degradation at a time, 19 classes. FMA music.', size: '201 h of clean music', train: true },
    { id: 'multiple', name: 'Synthetic Multiple Blind', tone: 'b', slug: 'synthetic-multiple', bundle: 'synthetic-multiple-blind', downloadSize: '255 GB', tracks: ['Synthetic Multiple Blind'], what: 'Combinations of degradations, details hidden. FMA music.', size: 'Paired audio', train: true },
    { id: 'live', name: 'Live Real', tone: 'n', slug: 'live-real', tracks: ['Live Real'], what: 'Real degraded live recordings from the Internet Archive.', size: '5 h of real recordings', train: false },
  ];
  const datasetFor = track => DATASETS.find(x => x.tracks.includes(track)) || DATASETS[0];
  function openDownload(title, intro, files, cli) {
    const d = dialog('or-download', title, intro, `
      <div class="or-rows">${files.map(([id, label, hint, on]) => `<label for="or-f-${id}"><span>${label}<small>${hint}</small></span><input type="checkbox" id="or-f-${id}"${on ? ' checked' : ''}></label>`).join('')}</div>
      ${cli ? `<p class="or-note">Or from a terminal, with the OpenRestor CLI:</p><pre class="or-code">${esc(cli)}</pre>` : ''}
      <p class="or-note">Preview only: no file is downloaded.</p>`,
      '<button class="or-btn" value="cancel">Cancel</button><button class="or-btn primary" value="get" id="or-get">Download selected</button>');
    const count = () => $$('input:checked', d).length;
    d.addEventListener('change', () => { $('#or-get', d).disabled = !count(); });
    d.addEventListener('close', () => { if (d.returnValue === 'get') toast(`${count()} file${count() === 1 ? '' : 's'} would download now. Preview only: nothing was downloaded.`); });
  }
  // Pick a dataset, then its files. Any element with data-or-get opens this (or, with a value, that dataset's files).
  function openDatasets() {
    const d = dialog('or-datasets', 'Download data', 'Pick a dataset. Test provides the clips to restore for listening. Evaluation provides separate clips for local metrics.', `
      <div class="or-rows">${DATASETS.map(s => `<div><span><b>${esc(s.name)}</b><small>${esc(s.tracks.join(' · '))}. ${esc(s.what)}</small></span><button type="button" class="or-btn primary" data-pick="${s.id}">Choose</button></div>`).join('')}</div>
      <p class="or-note">More about each track and licence on the <a href="datasets.html" style="color:inherit;font-weight:600">Datasets page</a>.</p>`,
      '<button class="or-btn" value="cancel">Close</button>');
    d.addEventListener('click', e => {
      const b = e.target.closest('[data-pick]'); if (!b) return;
      d.close('cancel'); openDataset(b.dataset.pick);
    });
  }
  addEventListener('click', e => {
    const g = e.target.closest?.('[data-or-get]'); if (!g || g.closest('dialog')) return;
    e.preventDefault();
    g.dataset.orGet ? openDataset(g.dataset.orGet) : openDatasets();
  });
  const DOWNLOADS = '../downloads/';
  const DATASET_CATALOG = DOWNLOADS + 'archives.html';
  const LIVE_FILES = DOWNLOADS + 'live-real/';
  const LIVE_RECONSTRUCTION = {
    guide: 'datasets.html#live-real-reconstruction',
    script: LIVE_FILES + 'download_ia_30s.py',
    credits: LIVE_FILES + 'licenses.csv',
    splits: [
      { id: 'test', label: 'Test', count: 100, purpose: 'Restore these clips for listening comparisons.' },
      { id: 'evaluation', label: 'Evaluation', count: 500, purpose: 'Use these clips for local evaluation without clean references. The metrics protocol is provisional.' },
    ].map(split => ({ ...split, url: LIVE_FILES + split.id + '.jsonl' })),
  };
  const SYNTHETIC_SPLITS = [
    { id: 'train', label: 'Train', count: '19,279', purpose: 'Train your restoration model.' },
    { id: 'validation', label: 'Validation', count: '2,403', purpose: 'Tune settings and select your model.' },
    { id: 'test', label: 'Test', count: '100', purpose: 'Restore every clip and upload the outputs for listening comparisons.' },
    { id: 'evaluation', label: 'Evaluation', count: '2,389', purpose: 'Run your model on this separate split and compute benchmark metrics locally.' },
  ];
  const datasetSplits = dataset => dataset.id === 'live' ? LIVE_RECONSTRUCTION.splits : SYNTHETIC_SPLITS;

  function datasetAccess(dataset) {
    const key = dataset.id === 'simple' ? 'simple' : 'multiple-blind';
    return {
      guide: DATASET_CATALOG + '#' + key,
      guideLabel: 'See all archives',
      note: 'Train, Validation and Evaluation have paired references. Test provides the degraded inputs for listening submissions.',
      splits: datasetSplits(dataset).map(split => ({
        ...split,
        count: split.count + (dataset.id === 'simple' ? ' per class' : ''),
        url: DATASET_CATALOG + '#' + key + '-' + split.id,
        cleanUrl: split.id === 'test' ? null : DATASET_CATALOG + '#clean-' + split.id,
        action: 'View ' + split.label.toLowerCase() + ' archives',
      })),
    };
  }

  function datasetDownloadButtons(dataset) {
    if (!dataset.bundle) return '';
    const base = DOWNLOADS + dataset.bundle;
    return `<div class="dataset-downloads">
      <div class="dataset-download-actions">
        <a class="btn solid" href="${base}-sample.zip" download>Download sample ZIP</a>
        <a class="btn" href="${base}-downloader.zip" download>Get full dataset downloader</a>
      </div>
      <small>Sample ZIP · one clean/degraded Validation pair, about 10 MB. Full download · ${dataset.downloadSize}, requires Python.</small>
    </div>`;
  }

  function datasetSplitRows(access) {
    return `<div class="or-rows dataset-split-rows">${access.splits.map(split => `
      <div class="dataset-split-row">
        <b>${split.label} · ${split.count}</b>
        <small>${split.purpose}</small>
        <div class="dataset-split-actions">
          <a href="${split.url}">${split.action}</a>
          ${split.cleanUrl ? `<a href="${split.cleanUrl}">Clean references</a>` : ''}
        </div>
      </div>`).join('')}</div>`;
  }

  function openDataset(id) {
    const dataset = DATASETS.find(item => item.id === id) || DATASETS[0];
    if (dataset.id === 'live') {
      location.href = LIVE_RECONSTRUCTION.guide;
      return;
    }
    const access = datasetAccess(dataset);
    dialog('or-download', esc(dataset.name), access.note,
      `${datasetDownloadButtons(dataset)}${datasetSplitRows(access)}
       <div class="or-note dataset-download-actions"><a href="${access.guide}">${access.guideLabel}</a></div>`,
      '<button class="or-btn" value="cancel">Close</button>');
  }
  function openCardFiles(scope) {
    const c = cardView(ws.current(), scope);
    if (backend && c.downloads) {
      return dialog('or-card-files', 'Download submitted files', 'The files uploaded for this result.',
        '<div class="or-rows"><a class="or-btn" href="' + esc(c.downloads.zip) + '">Restored Test ZIP</a><a class="or-btn" href="'
        + esc(c.downloads.json) + '">Evaluation metrics JSON</a></div>', '<button class="or-btn primary" value="cancel">Close</button>');
    }
    if (backend) return toast('Select an uploaded result to download its files.');
    openDownload(`Download ${esc(modelName(c))}`, 'Your own files and results for this model card.', [
      ['metrics', 'Metrics', c.evaluation ? 'Reported Evaluation metrics. JSON.' : c.metrics ? 'Illustrative metrics.' : 'Available once metrics are uploaded.', !!c.metrics],
      ['audio', 'Restored test set', c.files >= 100 ? 'One ZIP of the 100 files you uploaded.' : 'Not uploaded yet.', false],
      ['card', 'Model card', 'Track, class, links and status, as JSON.', true],
      ['votes', 'Listening results', c.votes ? `Every blind comparison, anonymised: ${c.votes} votes from ${c.listeners} listeners. CSV.` : 'No votes yet.', !!c.votes],
    ], `openrestor pull --card ${c.id}`);
  }
  function openUnpublish() {
    const c = ws.current();
    confirmBox(`Unpublish ${esc(modelName(c))}?`, 'It leaves the public leaderboard and goes back to private. Its votes are kept and you can publish it again.', 'Unpublish', async () => {
      if (backend) {
        try {
          backend.update(await backend.request('cards/' + c.id + '/publish', 'DELETE'));
          toast('Model card unpublished.');
        } catch (error) { toast(error.message); }
        return;
      }
      c.status = 'private'; c.date = 'Today'; useCard(); ws.emit(); toast(`${modelName(c)} is private again. Preview only.`);
    });
  }
  function openLink(title, intro, path) {
    const url = new URL(path, location.href).href;
    const d = dialog('or-linkbox', title, intro, `
      <div class="or-link"><input readonly value="${esc(url)}" aria-label="Preview link"><button type="button" class="or-btn" id="or-copy">Copy preview link</button></div>
      <p class="or-note">${backend ? 'Recipients can open this link without a demo account.' : 'This demo link opens in the current browser tab.'}</p>`,
      `<a class="or-btn" href="${esc(path)}">Open preview</a><button class="or-btn primary" value="cancel">Done</button>`);
    $('#or-copy', d).onclick = async () => {
      const input = $('input', d);
      try {
        await navigator.clipboard.writeText(input.value);
        toast('Preview link copied.');
      } catch {
        input.focus(); input.select();
      }
    };
  }
  function confirmBox(title, intro, label, fn) {
    const d = dialog('or-confirm', title, intro, '', `<button class="or-btn" value="cancel">Cancel</button><button class="or-btn primary" value="ok">${label}</button>`);
    d.addEventListener('close', () => { if (d.returnValue === 'ok') fn(); });
  }

  // Keyboard shortcuts. Ignored while typing, while a dialog is open, and for
  // Space/Enter when a control has keyboard focus (so it activates that control).
  function keys(map) {
    addEventListener('keydown', e => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target;
      if (t.closest?.('input,textarea,select,[contenteditable]') || $('dialog[open]')) return;
      if ((e.key === ' ' || e.key === 'Enter') && t.closest?.('button,a,summary')) return;
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key, fn = map[k];
      if (!fn) return;
      e.preventDefault();
      if (!e.repeat || fn.repeat) fn(e);
    });
  }
  // A mouse click should not leave focus on a button, or Space would re-press it instead of play/pause.
  addEventListener('click', e => { if (e.detail > 0) e.target.closest?.('button')?.blur(); });


  window.OR = { backend, data: D, clips, systems, sys, src, FIXED, METRICS, metric, mean, ranks, showMetric, Deck, PLAYBACK_ICONS, sourcesFor, Arena, ws, standings, workspaceResult, modelHref, modelName, isSimple, OVERALL, cardView, classResults, modelReady, modelHasAudio, resultPicker, STAGES, LISTEN_SECONDS, fit, pool, drawWave, drawRadial, lut, specImage, diffImage, melToHz, hzToFrac, toast, openResultShare, openPublish, openSetup, setupQuery, TRACKS, CLASSES, CLASS_IDS, top, sub, mark, requireUser, signIn, signOut, useCard, dialog, openCreate, openUpload, openCard, openStudy, openStudyShare, studyHref, studyScore, STUDY_GOAL, confirmBox, DATASETS, LIVE_RECONSTRUCTION, datasetFor, datasetSplits, datasetDownloadButtons, openDataset, openDatasets, openCardFiles, openDownload, openUnpublish, UPDATED, keys, clamp, esc, fmt, $, $$ };
})();
