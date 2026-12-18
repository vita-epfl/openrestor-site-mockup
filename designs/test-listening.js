'use strict';

window.ORListening = (() => {
  const catalog = window.OR_TEST_LISTENING;
  const { $, $$, Deck, PLAYBACK_ICONS, esc, fmt } = OR;
  const MAX_WAV = 16 * 1024 * 1024;
  const demos = {
    'harmonia-v2-1': ['harmonia', 'FFmpeg wavelet denoiser'],
    'harmonia-v2-0': ['harmonia-old', 'FFmpeg FFT denoiser, 8 dB reduction'],
    sonic: ['sonic', 'FFmpeg FFT denoiser, 18 dB reduction'],
    bloom: ['bloom', 'FFmpeg FFT denoiser, 40 dB reduction'],
    lp: ['lp', 'FFmpeg low-pass baseline, 4 kHz'],
    'wavecraft-v1-2': ['wavecraft-demo', 'FFmpeg wavelet denoiser'],
    'bloom-multi': ['bloom-multi', 'FFmpeg FFT denoiser, 18 dB reduction'],
  };
  function datasetFor(card) {
    if (card.listeningDataset) return card.listeningDataset;
    if (card.track === 'Synthetic Multiple Blind') return 'multiple-blind';
    if (!OR.isSimple(card.track)) return null;
    if (card.cls === 'Noise') return 'simple-noise';
    const index = OR.CLASSES.indexOf(card.cls);
    return card.id === 'sonic' && index >= 0 ? 'simple-' + OR.CLASS_IDS[index] : null;
  }
  const entriesFor = card => catalog?.sets[datasetFor(card)] || [];

  function database() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('openrestor-listening', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('restored-test');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function storedAudio(id) {
    const db = await database();
    try {
      return await new Promise((resolve, reject) => {
        const request = db.transaction('restored-test').objectStore('restored-test').get(id);
        request.onsuccess = () => resolve(request.result || {});
        request.onerror = () => reject(request.error);
      });
    } finally { db.close(); }
  }

  const fileId = name => /(?:^|\/)(item-[a-f0-9]{24})\.wav$/i.exec(name)?.[1].toLowerCase();
  const view = async blob => new DataView(await blob.arrayBuffer());
  const readSignature = (value, offset, expected) => offset >= 0 && offset + 4 <= value.byteLength && value.getUint32(offset, true) === expected;

  // Read the directory without buffering a full Test archive.
  async function openZip(file) {
    const tailOffset = Math.max(0, file.size - 65557);
    const tail = await view(file.slice(tailOffset));
    let eocd = tail.byteLength - 22;
    while (eocd >= 0 && (!readSignature(tail, eocd, 0x06054b50)
      || eocd + 22 + tail.getUint16(eocd + 20, true) !== tail.byteLength)) eocd--;
    if (eocd < 0 || tail.getUint16(eocd + 4, true) || tail.getUint16(eocd + 6, true)) {
      throw new Error('Choose a standard single-file ZIP archive.');
    }
    const integer64 = (buffer, offset) => {
      const number = Number(buffer.getBigUint64(offset, true));
      if (!Number.isSafeInteger(number)) throw new Error('The ZIP archive is too large.');
      return number;
    };
    let count = tail.getUint16(eocd + 10, true);
    let length = tail.getUint32(eocd + 12, true), start = tail.getUint32(eocd + 16, true);
    if (count === 65535 || length === 0xffffffff || start === 0xffffffff) {
      const locatorAt = tailOffset + eocd - 20;
      const locator = await view(file.slice(locatorAt, locatorAt + 20));
      if (!readSignature(locator, 0, 0x07064b50) || locator.getUint32(4, true)
        || locator.getUint32(16, true) !== 1) throw new Error('Invalid single-file ZIP64 archive.');
      const recordAt = integer64(locator, 8);
      const record = await view(file.slice(recordAt, recordAt + 56));
      if (record.byteLength !== 56 || !readSignature(record, 0, 0x06064b50)
        || record.getUint32(16, true) || record.getUint32(20, true)) throw new Error('Invalid ZIP64 directory.');
      count = integer64(record, 32);
      length = integer64(record, 40);
      start = integer64(record, 48);
    }
    if (count > 10000 || length > 2097152 || start + length > tailOffset + eocd) {
      throw new Error('Invalid or oversized ZIP directory.');
    }
    const directory = await view(file.slice(start, start + length));
    const decoder = new TextDecoder(), members = new Map();
    for (let i = 0, offset = 0; i < count; i++) {
      if (offset + 46 > length || !readSignature(directory, offset, 0x02014b50)) throw new Error('Invalid ZIP directory.');
      const nameLength = directory.getUint16(offset + 28, true);
      const next = offset + 46 + nameLength + directory.getUint16(offset + 30, true) + directory.getUint16(offset + 32, true);
      if (next > length) throw new Error('Invalid ZIP directory.');
      const name = decoder.decode(new Uint8Array(directory.buffer, offset + 46, nameLength));
      if (members.has(name)) throw new Error(`Duplicate ZIP member: ${name}`);
      const entry = {
        method: directory.getUint16(offset + 10, true), encrypted: directory.getUint16(offset + 8, true) & 1,
        packed: directory.getUint32(offset + 20, true), size: directory.getUint32(offset + 24, true),
        local: directory.getUint32(offset + 42, true),
      };
      const needsZip64 = ['size', 'packed', 'local'].some(key => entry[key] === 0xffffffff);
      let expandedZip64 = false;
      let extra = offset + 46 + nameLength;
      const extraEnd = extra + directory.getUint16(offset + 30, true);
      while (extra + 4 <= extraEnd) {
        const tag = directory.getUint16(extra, true), size = directory.getUint16(extra + 2, true);
        if (extra + 4 + size > extraEnd) throw new Error('Invalid ZIP extra field.');
        if (tag === 1) {
          expandedZip64 = true;
          let cursor = extra + 4;
          for (const key of ['size', 'packed', 'local']) {
            if (entry[key] !== 0xffffffff) continue;
            if (cursor + 8 > extra + 4 + size) throw new Error('Missing ZIP64 entry size.');
            entry[key] = integer64(directory, cursor);
            cursor += 8;
          }
        }
        extra += 4 + size;
      }
      if (needsZip64 && !expandedZip64) throw new Error('Missing ZIP64 entry data.');
      members.set(name, entry);
      offset = next;
    }

    async function read(name, limit, type) {
      const entry = members.get(name);
      if (!entry) throw new Error(`Missing ZIP member: ${name}`);
      const { method, encrypted, packed, size, local } = entry;
      if (encrypted || ![0, 8].includes(method) || size > limit || packed > limit) {
        throw new Error(`Unsupported ZIP member: ${name}`);
      }
      const header = await view(file.slice(local, local + 30));
      if (header.byteLength !== 30 || !readSignature(header, 0, 0x04034b50)) throw new Error('Invalid ZIP member.');
      const offset = local + 30 + header.getUint16(26, true) + header.getUint16(28, true);
      if (offset + packed > start) throw new Error('Incomplete ZIP member.');
      const slice = file.slice(offset, offset + packed, type);
      if (method === 0) {
        if (slice.size !== size) throw new Error('Incorrect member size in ZIP.');
        return slice;
      }
      const reader = slice.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
      const parts = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > size) {
          await reader.cancel();
          throw new Error('Incorrect member size in ZIP.');
        }
        parts.push(value);
      }
      if (total !== size) throw new Error('Incomplete member in ZIP.');
      return new Blob(parts, { type });
    }
    return { members, read };
  }

  async function zipSelection(file, ids) {
    const archive = await openZip(file);
    const entries = [], testFiles = new Set();
    for (const name of archive.members.keys()) {
      const id = fileId(name);
      if (id) testFiles.add(id);
      if (ids.has(id)) entries.push([id, await archive.read(name, MAX_WAV, 'audio/wav')]);
    }
    return { entries, total: testFiles.size };
  }

  async function storeSelection(card, files) {
    const ids = new Set(entriesFor(card).map(entry => entry.id));
    const selected = [...files];
    const candidates = selected.map(file => [fileId(file.name), file]);
    const { entries, total } = selected.length === 1 && /\.zip$/i.test(selected[0].name)
      ? await zipSelection(selected[0], ids) : {
        entries: candidates.filter(([id]) => ids.has(id)),
        total: new Set(candidates.map(([id]) => id).filter(Boolean)).size,
      };
    if (!total) throw new Error('Name each restored WAV with its Test ID.');
    if (!ids.size) return { matched: 0, total };
    if (!entries.length) throw new Error('No WAV filename matches the Test IDs shown on this card.');
    const audio = {};
    for (const [id, blob] of entries) {
      if (audio[id]) throw new Error(`More than one restoration was selected for ${id}.`);
      const header = await view(blob.slice(0, 12));
      if (blob.size > MAX_WAV || !readSignature(header, 0, 0x46464952) || !readSignature(header, 8, 0x45564157)) {
        throw new Error(`Expected a WAV file for ${id}.`);
      }
      audio[id] = blob;
    }
    const db = await database();
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction('restored-test', 'readwrite');
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error);
        const store = tx.objectStore('restored-test');
        store.put(audio, card.audioKey || card.id);
      });
    } finally { db.close(); }
    return { matched: entries.length, total };
  }

  function mount(el, getCard, { restoredFiles } = {}) {
    el.classList.add('test-listening');
    const deck = new Deck();
    deck.setMatch(false);
    let renderIndex = 0, selected = 0, objectURL, pendingPlay;
    function cleanup() {
      pendingPlay?.abort();
      deck.load({}, null);
      if (objectURL) URL.revokeObjectURL(objectURL);
      objectURL = null;
    }
    addEventListener('pagehide', cleanup);
    addEventListener('pageshow', e => { if (e.persisted) render(); });

    function sync() {
      const play = $('[data-player-play]', el);
      if (!play) return;
      play.innerHTML = deck.playing ? PLAYBACK_ICONS.pause : PLAYBACK_ICONS.play;
      play.setAttribute('aria-label', deck.playing ? 'Pause' : 'Play');
      const source = $('[data-player-source]', el);
      if (deck.active) {
        source.querySelector('small').textContent = deck.playing ? 'Listening to' : 'Selected';
        source.querySelector('b').textContent = deck.active === 'restored' ? 'Restored output' : 'Degraded input';
        source.dataset.tone = deck.active === 'restored' ? 'you' : 't';
      }
      $$('[data-listen]', el).forEach(button => button.setAttribute('aria-pressed',
        String(Number(button.dataset.clip) === selected && button.dataset.listen === deck.active)));
    }

    deck.on('state', sync).on('active', sync).on('time', time => {
      const seek = $('[data-player-seek]', el);
      if (!seek) return;
      seek.value = time;
      seek.style.setProperty('--played', `${time / deck.duration * 100}%`);
      seek.setAttribute('aria-valuetext', fmt(time));
      $('[data-player-time]', el).textContent = fmt(time);
    }).on('error', () => { $('[data-player-error]', el).textContent = 'Playback failed. Select this audio again to retry.'; });

    async function play() {
      if (deck.playing) return;
      pendingPlay?.abort();
      const request = new AbortController();
      pendingPlay = request;
      try {
        await Promise.all(Object.values(deck.el).map(audio => {
          if (audio.readyState > 0) return;
          if (audio.error) throw audio.error;
          return new Promise((resolve, reject) => {
            audio.addEventListener('loadedmetadata', resolve, { once: true, signal: request.signal });
            audio.addEventListener('error', () => reject(audio.error), { once: true, signal: request.signal });
            request.signal.addEventListener('abort', resolve, { once: true });
          });
        }));
        if (!request.signal.aborted) {
          deck.seek(deck.time);
          deck.play();
        }
      } catch {
        if (!request.signal.aborted) $('[data-player-error]', el).textContent = 'Could not load this listening pair.';
      } finally {
        request.abort();
      }
    }

    async function render() {
      const revision = ++renderIndex;
      cleanup();
      const card = getCard(), dataset = datasetFor(card), clips = entriesFor(card);
      if (!clips.length) {
        el.innerHTML = card.cls === OR.OVERALL
          ? '<p class="results-note">Select a degradation to listen to its Test clips.</p>'
          : '<p class="results-note">A fixed Test listening selection is unavailable for this track and degradation class.</p>';
        return;
      }
      const audio = card.remoteAudio ?? restoredFiles ?? await storedAudio(card.audioKey || card.id).catch(() => ({}));
      if (revision !== renderIndex) return;
      const demo = card.hasLocalAudio ? null : demos[card.audio || card.id];
      const format = dataset === 'simple-noise' || dataset === 'multiple-blind' ? 'mp3' : 'opus';
      const url = (clip, variant) => `../audio/model-cards/${dataset}/${clip.id}-${variant}.${format}`;
      const restored = clip => audio[clip.id] || (demo && url(clip, demo[0]));
      const media = clip => url(clip, 'degraded');
      const info = (card.remoteAudio || restoredFiles) ? 'Restored WAVs are from the validated Test bundle.'
        : demo ? card.hideDemoIdentity ? 'Demo restoration previews.' : `Demo restorations use ${demo[1]}.`
        : 'Restored WAVs are matched by Test ID and kept in this browser.';
      el.innerHTML = `<p class="results-note">Fixed Test excerpts from ${catalog.release}, in the same order on every compatible card. ${info}</p>
        <div class="player pair-transport" role="group" aria-label="Test clip player">
          <button class="play" type="button" data-player-play aria-label="Play">${PLAYBACK_ICONS.play}</button>
          <div class="track"><span class="track-t"><strong data-player-title></strong><small data-player-artist></small></span></div>
          <div class="nowp" data-player-source aria-live="polite"><small>Selected</small><b></b></div>
          <div class="bar">
            <span class="time" data-player-time>0:00</span>
            <input class="timeline" data-player-seek type="range" min="0" max="30" step="0.1" value="0" aria-label="Playback position">
            <span class="time">0:30</span>
          </div>
          <p class="or-need" data-player-error role="status"></p>
        </div>
        <div class="results-scroll" tabindex="0" role="region" aria-label="Test listening pairs">
          <table class="results-table pair-table"><caption class="vh">Fixed Test listening pairs</caption>
            <thead><tr><th scope="col">Test excerpt</th><th scope="col">Degraded input</th><th scope="col">Restored output</th></tr></thead>
            <tbody>${clips.map((clip, index) => `<tr><th scope="row">
              ${String(index + 1).padStart(2, '0')} · ${esc(clip.title)}<small>${esc(clip.artist)} ·
              <a href="${esc(clip.source_url)}" target="_blank" rel="noopener">Source</a> ·
              <a href="${esc(clip.license_url)}" target="_blank" rel="noopener">License</a></small><small><code>${clip.id}</code></small>
              </th><td><button type="button" class="btn" data-clip="${index}" data-listen="degraded" aria-label="Listen to degraded excerpt ${index + 1}">Listen</button></td>
              <td>${restored(clip) ? `<button type="button" class="btn" data-clip="${index}" data-listen="restored" aria-label="Listen to restored excerpt ${index + 1}">Listen</button>` : '—'}</td></tr>`).join('')}
            </tbody>
          </table>
        </div>`;
      function choose(index, key) {
        const clip = clips[index], output = restored(clip);
        if (deck.active && selected === index) {
          deck.setActive(key);
        } else {
          cleanup();
          selected = index;
          const sources = { degraded: { url: media(clip), gain: 1, lag: 0 } };
          if (output) {
            if (output instanceof Blob) objectURL = URL.createObjectURL(output);
            sources.restored = { url: objectURL || output, gain: 1, lag: 0 };
          }
          deck.load(sources, key, { duration: 30 });
        }
        $('[data-player-title]', el).textContent = clip.title;
        $('[data-player-artist]', el).textContent = clip.artist;
        $('[data-player-error]', el).textContent = '';
      }
      el.onclick = event => {
        const button = event.target.closest('[data-listen], [data-player-play]');
        if (!button) return;
        if (button.hasAttribute('data-listen')) {
          choose(Number(button.dataset.clip), button.dataset.listen);
          play();
        } else if (deck.playing) deck.pause();
        else play();
      };
      $('[data-player-seek]', el).oninput = e => deck.seek(Number(e.target.value));
      choose(0, 'degraded');
    }

    render();
    return render;
  }

  return { mount, openZip, storeSelection };
})();
