'use strict';

// The mockup stores counts only. The Arena keeps choices and model identities
// in the current page, separate from the listener's progress.
const Listener = (() => {
  const { ws, DATASETS, esc } = OR;
  const pointsPerVote = 10;
  const levels = [
    { name: 'Listener', at: 0 },
    { name: 'Regular', at: 250 },
    { name: 'Specialist', at: 1000 },
    { name: 'Expert', at: 2500 },
  ];
  const medals = [
    { name: 'Bronze', at: 15 },
    { name: 'Silver', at: 50 },
    { name: 'Gold', at: 125 },
  ];
  const datasets = DATASETS.filter(d => ['simple', 'multiple'].includes(d.id));
  const key = user => 'or-listener-v1:' + (user ? sha256(user.email.trim().toLowerCase()) : 'guest');
  const guest = key(null);
  const store = id => id === guest ? sessionStorage : localStorage;
  const memory = new Map();
  function read(id) {
    let data;
    try { data = JSON.parse(store(id).getItem(id)); } catch { /* Storage may be disabled. */ }
    data = memory.get(id) || data;
    return Object.fromEntries(datasets.map(({ id }) => {
      const n = data?.[id];
      return [id, Number.isSafeInteger(n) && n > 0 ? n : 0];
    }));
  }
  function save(id, counts) {
    try {
      store(id).setItem(id, JSON.stringify(counts));
      memory.delete(id);
    } catch { memory.set(id, counts); }
  }
  function clear(id = key(ws.user)) {
    try { store(id).removeItem(id); } catch { /* Storage may be disabled. */ }
    memory.delete(id);
  }
  function transfer(from, to) {
    if (from === to) return;
    const previous = read(from), counts = read(to);
    if (!Object.values(previous).some(Boolean)) return;
    for (const id in counts) counts[id] += previous[id];
    save(to, counts);
    if (!memory.has(to)) clear(from);
  }
  const rank = (tiers, total) => tiers.filter(t => t.at <= total).at(-1);
  function progress(counts = read(key(ws.user))) {
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    const points = total * pointsPerVote;
    const level = rank(levels, points), next = levels.find(t => t.at > points);
    const percent = next ? 100 * (points - level.at) / (next.at - level.at) : 100;
    return { counts, total, points, level, next, percent };
  }
  function rate(track) {
    const dataset = datasets.find(d => d.tracks.includes(track));
    if (!dataset) return;
    const counts = read(key(ws.user));
    counts[dataset.id]++;
    save(key(ws.user), counts);
    const { points } = progress(counts);
    const level = levels.find(l => l.at === points);
    const badge = medals.find(m => m.at === counts[dataset.id]);
    return [level && level.name + ' unlocked', badge && badge.name + ' · ' + dataset.name].filter(Boolean).join(' · ');
  }

  // A pressed seal with a different cutout for each listening task.
  function seal(kind, color) {
    const symbol = {
      level: '<path d="M16 31v-3a12 12 0 0 1 24 0v3M16 30h6v10h-3q-3 0-3-3zM40 30h-6v10h3q3 0 3-3zM28 26v9"/>',
      simple: '<path d="M15 27v2m5-7v12m5-18v24m6-20v16m5-12v8m5-5v2"/>',
      multiple: '<path d="M15 24l13-8 13 8-13 8zM15 31l13 8 13-8"/>',
    }[kind];
    return `<svg class="seal" data-color="${color}" aria-hidden="true" viewBox="0 0 56 56">
      <path fill="var(--medal)" stroke="currentColor" stroke-width="1.5" d="M28 2l6 3 7 .5 4 5.5 6 4 .5 7 3 6-3 6-.5 7-6 4-4 5.5-7 .5-6 3-6-3-7-.5-4-5.5-6-4-.5-7-3-6 3-6 .5-7 6-4 4-5.5 7-.5z"/>
      <circle cx="28" cy="28" r="19.8" fill="none" stroke="currentColor" stroke-width="1.5"/>
      <g fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">${symbol}</g>
    </svg>`;
  }
  const meter = percent => `<span class="listener-meter" aria-hidden="true"><i style="width:${percent}%"></i></span>`;
  const unit = n => n === 1 ? 'rating' : 'ratings';
  const nextHint = ({ points, next }) => next ? `${next.at - points} pts to ${next.name}` : 'Highest level reached';
  function summary() {
    const p = progress();
    return `<button type="button" id="listener" aria-haspopup="dialog" title="Listening profile · ${nextHint(p)}">
      ${seal('level', p.level.name)}<strong>${p.level.name}</strong><b>${p.points} pts</b>${meter(p.percent)}
      <span class="vh">Listening profile · ${nextHint(p)}</span><svg class="expand" viewBox="0 0 12 8" aria-hidden="true"><path d="m1 1 5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>
    </button><span class="earn" role="status"><small>${p.total ? nextHint(p) : '+' + pointsPerVote + ' pts per rating'}</small></span>`;
  }
  function profile() {
    const p = progress();
    const path = levels.map(l => `<li class="${l.at <= p.points ? 'earned' : ''}" ${l === p.level ? 'aria-current="step"' : ''}>
      <b>${l.name}</b><span>${l.at} pts</span></li>`).join('');
    const badges = datasets.map(d => {
      const n = p.counts[d.id], medal = rank(medals, n), next = medals.find(t => t.at > n);
      const remaining = next && next.at - n;
      return `<li>${seal(d.id, medal?.name || 'locked')}<div><b>${esc(d.name)}</b>
        <span>${medal ? medal.name + ' · ' : ''}${n} ${unit(n)}</span>
        ${meter(next ? 100 * n / next.at : 100)}
        <small>${next ? remaining + ' more for ' + next.name : 'Gold earned'}</small></div></li>`;
    }).join('');
    return `<div class="listener-profile"><div class="listener-level">
      ${seal('level', p.level.name)}<div><strong>${p.level.name}</strong><span>${p.total} ${unit(p.total)}</span></div>
      <div><strong>${p.points} pts</strong><span>${nextHint(p)}</span></div>
    </div>
    <ol class="listener-path" aria-label="Listener levels">${path}</ol>
    <p>Earn <b>${pointsPerVote} points</b> each time you confirm A, B or a tie in the Arena. Levels reflect listening experience.</p>
    <h3>Dataset badges</h3><ul class="listener-badges">${badges}</ul>
    <small>${memory.has(key(ws.user)) ? 'Storage unavailable. Progress lasts until you leave this page.' : ws.user ? 'Points and badges are saved on this device.' : 'Guest progress lasts for this tab. Sign in to keep your points on this device.'}</small></div>`;
  }
  function openProfile() {
    const link = ws.user ? '<a href="account.html" class="or-btn">Account</a>' :
      '<a href="signin.html?next=account.html" class="or-btn">Sign in</a>';
    return OR.dialog('listener-dialog', 'Listening profile', '', profile(),
      link + '<button class="or-btn primary" value="close">Keep listening</button>');
  }
  return { pointsPerVote, rate, summary, profile, openProfile, clear, counts: () => read(key(ws.user)),
    updateUser: user => transfer(key(ws.user), key(user)) };
})();
