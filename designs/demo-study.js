'use strict';

(() => {
  const { $, $$, fmt, LISTEN_SECONDS } = OR;
  const study = new URLSearchParams(location.search).get('study');
  const buttons = $$('[data-source]');
  const deck = new ArenaDeck();
  let round, loaded = false, busy = false;
  OR.top('', { showAccount: false });

  async function request(action, payload) {
    const response = await fetch('/api/studies/' + encodeURIComponent(study) + '/' + action, {
      method: 'POST',
      headers: { 'X-OpenRestor-Demo': '1', 'Content-Type': 'application/json' },
      body: payload && JSON.stringify(payload),
    });
    if (!response.ok) {
      throw new Error(response.status === 404 ? 'This study is closed or the link has expired.'
        : 'The request could not be completed. Reload this page to continue.');
    }
    if (response.status !== 204) return response.json();
  }

  function sync() {
    const heardBoth = ['a', 'b'].every(side => (deck.heard[side] || 0) >= LISTEN_SECONDS);
    buttons.forEach(button => {
      button.hidden = !round?.audio?.[button.dataset.source];
      button.setAttribute('aria-pressed', String(loaded && button.dataset.source === deck.active));
      button.disabled = busy;
    });
    $('#play').textContent = deck.playing ? 'Pause' : 'Play';
    $('#seek').disabled = $('#play').disabled = busy || !loaded;
    $('#confirm').disabled = busy || !heardBoth || !['a', 'b'].includes(deck.active);
    $('#tie').disabled = busy || !heardBoth;
  }

  deck.on('state', sync).on('active', sync).on('time', time => {
    $('#seek').value = time;
    $('#time').textContent = fmt(time) + ' / 0:30';
    sync();
  }).on('error', () => {
    loaded = false;
    sync();
    $('#status').textContent = 'Audio could not be loaded. Select an audio version to retry.';
  });

  async function next() {
    round = await request('round');
    loaded = false;
    deck.heard = {};
    $('#round').hidden = !!round.done;
    $('#seek').value = 0;
    $('#time').textContent = '0:00 / 0:30';
    $('#progress').textContent = round.done ? 'Study complete. Thank you for listening.'
      : `Comparison ${round.position} of ${round.total}`;
    $('#status').textContent = '';
    $('#resume').hidden = !!round.done;
    sync();
  }

  buttons.forEach(button => {
    button.onclick = () => {
      $('#status').textContent = '';
      const side = button.dataset.source;
      if (!loaded) {
        const sources = Object.fromEntries(Object.entries(round.audio).map(([key, url]) => [key, { url, gain: 1, lag: 0 }]));
        loaded = true;
        deck.load(sources, side);
      } else deck.setActive(side);
      deck.play();
      sync();
    };
  });
  $('#play').onclick = () => deck.playing ? deck.pause() : deck.play();
  $('#seek').oninput = event => deck.seek(Number(event.target.value));
  async function vote(choice) {
    busy = true;
    deck.pause();
    sync();
    try {
      await request('vote', { round: round.round, choice });
      await next();
      busy = false;
      sync();
    } catch (error) {
      $('#status').textContent = error.message;
    } finally {
      busy = false;
      sync();
    }
  }
  $('#confirm').onclick = () => vote(deck.active);
  $('#tie').onclick = () => vote('tie');
  addEventListener('pagehide', () => deck.pause());
  if (study) next().catch(error => {
    $('#progress').textContent = '';
    $('#status').textContent = error.message;
  });
  else $('#progress').textContent = 'Open the invitation link from the study owner.';
})();
