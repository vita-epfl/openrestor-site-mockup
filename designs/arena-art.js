'use strict';

// During blind comparisons the only timing information here is the shared
// playhead. Both sides use the same drawing, independent of model and audio.
const ArenaArt = (() => {
  let board, sources, peaks;
  const random = seed => () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;

  function illustration(index) {
    const rand = random(23 + index);
    const steps = Array.from({length: 42}, () => .2 + rand() * .8);
    return Uint8Array.from({length: 620}, (_, i) => {
      const beat = (i / 15) % 1;
      const attack = steps[Math.floor(i/15)] * Math.exp(-beat * 1.8);
      const phrase = Math.abs(Math.sin(i * .021 + index) * Math.cos(i * .005));
      return Math.min(255, 12 + (attack * 200 + phrase * 105) * (.45 + rand() * .7));
    });
  }

  function redraw() {
    if (!board?.isConnected) return;
    for (const canvas of board.querySelectorAll('.wave canvas')) {
      const pad = canvas.closest('[data-pad]');
      const color = getComputedStyle(pad).getPropertyValue('--wave').trim();
      OR.drawWave(canvas, sources?.[pad.dataset.pad].peaks || peaks, { color, bar: 1.8, gap: 1, min: 2 });
    }
  }
  const resize = new ResizeObserver(redraw);
  function mount(el, meta, clip) {
    resize.disconnect();
    board = el;
    sources = meta;
    if (el.querySelector('.wave')) peaks = illustration(clip);
    resize.observe(el);
    redraw();
  }
  function progress(p, loop, duration) {
    if (!board) return;
    board.style.setProperty('--position', p * 100 + '%');
    board.style.setProperty('--from', (loop ? loop.a / duration * 100 : 0) + '%');
    board.style.setProperty('--to', (loop ? loop.b / duration * 100 : 0) + '%');
  }
  return { mount, progress };
})();
