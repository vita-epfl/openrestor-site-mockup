'use strict';

// The Arena uses short local clips. Decode them once per round and start
// every version on one audio clock. Switching then only changes the mix,
// including on static servers that cannot seek within an MP3 over HTTP.
class ArenaDeck extends OR.Deck {
  load(sources, active, { keepTime = false, duration = 30 } = {}) {
    const resume = this.playing, time = keepTime ? this.time : 0;
    this._stop();
    this.context ??= new AudioContext();
    this.meta = sources;
    this.active = active;
    this.duration = duration;
    this._t = time;
    this.loop = null;
    this.heard = {};
    for (const node of Object.values(this.gains || {})) node.disconnect();
    this.gains = {};
    const entries = Object.entries(sources);
    for (const [key] of entries) {
      this.heard[key] = 0;
      this.gains[key] = this.context.createGain();
      this.gains[key].connect(this.context.destination);
    }
    this._mix(true);
    this.ready = Promise.all(entries.map(async ([key, source]) => {
      const response = await fetch(source.url);
      if (!response.ok) throw new Error('Clip unavailable');
      return [key, await this.context.decodeAudioData(await response.arrayBuffer())];
    })).then(Object.fromEntries).catch(() => null);
    this.emit('loop', null);
    this.emit('active', active);
    if (resume) this.play();
  }
  _mix(immediate = false) {
    const now = this.context.currentTime;
    for (const [key, node] of Object.entries(this.gains)) {
      const volume = key !== this.active ? 0 : this.match ? this.meta[key].gain : 1;
      if (immediate) node.gain.value = volume;
      else node.gain.setTargetAtTime(volume, now, .002);
    }
  }
  setMatch(on) { this.match = on; this._mix(); }
  setActive(key) {
    if (key === this.active || !this.meta[key]) return;
    this._count();
    this.active = key;
    this._mix();
    this.emit('active', key);
  }
  get time() {
    if (!this.nodes) return this._t;
    const t = Math.max(0, this.context.currentTime - this.origin);
    return t < this.end ? t : this.begin + (t - this.begin) % (this.end - this.begin);
  }
  async play() {
    if (this.playing || !this.active) return;
    if (this._t >= this.duration - .05) this._t = 0;
    this.playing = true;
    const request = this.request = {};
    this.emit('state', true);
    try {
      const [buffers] = await Promise.all([this.ready, this.context.resume()]);
      if (request !== this.request) return;
      if (!buffers) throw new Error('Audio unavailable');
      this.buffers = buffers;
      this._start();
      this._tick();
    } catch (error) {
      if (request !== this.request) return;
      this.pause();
      this.emit('error', error);
    }
  }
  _start() {
    const now = this.context.currentTime;
    // Trim each version to the same playable span after its measured delay.
    // Native looping keeps the sources together even when the tab is hidden.
    this.begin = this.loop?.a ?? 0;
    this.end = Math.min(this.loop?.b ?? this.duration,
      ...Object.keys(this.buffers).map(k => this.buffers[k].duration - this.meta[k].lag));
    if (this._t >= this.end) this._t = this.begin;
    this.origin = now - this._t;
    this._last = now;
    this.nodes = Object.entries(this.buffers).map(([key, buffer]) => {
      const node = this.context.createBufferSource();
      node.buffer = buffer;
      node.loop = true;
      node.loopStart = this.begin + this.meta[key].lag;
      node.loopEnd = this.end + this.meta[key].lag;
      node.connect(this.gains[key]);
      node.start(now, Math.max(0, this._t + this.meta[key].lag));
      return node;
    });
  }
  _stop() {
    this.request = null;
    this.playing = false;
    cancelAnimationFrame(this._raf);
    this._silence();
  }
  _silence() {
    this.nodes?.forEach(node => node.stop());
    this.nodes = null;
  }
  setLoop(a, b) {
    const time = this.time;
    super.setLoop(a, b);
    this.seek(this.loop?.a ?? time);
  }
  seek(seconds) {
    this._count();
    this._t = OR.clamp(seconds, 0, this.duration);
    if (this.nodes) { this._silence(); this._start(); }
    this.emit('time', this._t);
  }
  _count() {
    if (!this.nodes) return;
    const now = this.context.currentTime;
    this.heard[this.active] += Math.min(.1, now - this._last);
    this._last = now;
  }
  _tick() {
    this._count();
    this.emit('time', this.time);
    this._raf = requestAnimationFrame(this._tick);
  }
}
