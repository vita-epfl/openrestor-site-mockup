'use strict';

window.ORResults = (() => {
  const { esc, METRICS, showMetric } = OR;
  const columns = [{ id: 'rating', label: 'Preference score', higher: true, digits: 0 },
    ...Object.values(METRICS)];
  const scope = row => [row.track, row.cls || ''].join('\0');
  const numeric = (row, id) => Number.isFinite(row[id]);
  const unit = column => column.unit ? ` (${column.unit})` : '';

  function bestValues(rows) {
    const groups = new Map();
    for (const row of rows) {
      const group = scope(row);
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(row);
    }
    return new Map([...groups].map(([key, group]) => [
      key, Object.fromEntries(columns.map(column => {
        const values = group.filter(row => numeric(row, column.id)).map(row => row[column.id]);
        return [column.id, values.length < 2 ? null : (column.higher ? Math.max : Math.min)(...values)];
      })),
    ]));
  }

  function compare(a, b, { key, descending }) {
    if (!numeric(a, key) || !numeric(b, key)) return Number(numeric(b, key)) - Number(numeric(a, key));
    return (a[key] - b[key]) * (descending ? -1 : 1);
  }

  function render(rows, { caption, sort, current, includeTrack = false } = {}) {
    const best = bestValues(rows);
    const display = sort ? [...rows].sort((a, b) => compare(a, b, sort)) : rows;
    const heading = column => {
      const active = sort?.key === column.id;
      const label = esc(column.label + unit(column));
      return `<th scope="col" class="results-number"${active ? ` aria-sort="${sort.descending ? 'descending' : 'ascending'}"` : ''}>${
        sort ? `<button type="button" data-sort="${column.id}">${label} <span aria-hidden="true">${active ? sort.descending ? '↓' : '↑' : '↕'}</span></button>` : label
      }</th>`;
    };
    const cell = (row, column) => {
      const value = row[column.id];
      if (!numeric(row, column.id)) return '<td class="results-number"><span aria-label="Unavailable">—</span></td>';
      const label = column.id === 'rating' ? value.toFixed(0) : showMetric(value, column.id);
      const winner = best.get(scope(row))[column.id];
      const bestAtDisplayPrecision = winner !== null && label === winner.toFixed(column.digits);
      return `<td class="results-number">${bestAtDisplayPrecision ? `<strong>${label}</strong>` : label}</td>`;
    };
    const names = ['Model version', ...(includeTrack ? ['Track'] : [])];
    return `<div class="results-scroll" tabindex="0" role="region" aria-label="${esc(caption)}">
      <table class="results-table"><caption class="vh">${esc(caption)}</caption>
        <thead><tr>${names.map(name => `<th scope="col">${name}</th>`).join('')}${columns.map(heading).join('')}<th scope="col" class="results-number">Votes</th></tr></thead>
        <tbody>${display.length ? display.map(row => `<tr${row.key === current ? ' class="results-current"' : ''}>
          <th scope="row">${row.href ? `<a href="${esc(row.href)}">${esc(row.name)} ${esc(row.ver || '')}</a>` : `${esc(row.name)} ${esc(row.ver || '')}`}${row.team ? `<small>${esc(row.team)}</small>` : ''}</th>
          ${includeTrack ? `<td>${esc(row.track)}${row.cls ? `<small>${esc(row.cls)}</small>` : ''}</td>` : ''}
          ${columns.map(column => cell(row, column)).join('')}
          <td class="results-number">${Number.isFinite(row.votes) ? row.votes : '—'}${row.listeners ? `<small>${row.listeners} listeners</small>` : ''}</td>
        </tr>`).join('') : `<tr><td colspan="${names.length + columns.length + 1}">No model versions match.</td></tr>`}</tbody>
      </table>
    </div>`;
  }

  return { columns, scope, render };
})();
