'use strict';

window.ORResults = (() => {
  const { esc, dialog } = OR;
  const { groups, unitLabel, format } = OREvaluation;
  const preference = { id: 'rating', label: 'Preference score', higher: true, digits: 0 };
  const columns = [preference, ...OREvaluation.columns];
  const scope = row => [row.track, row.cls || ''].join('\0');
  const audioScope = row => JSON.stringify([scope(row), row.evaluation
    ? [row.evaluation.release, row.evaluation.pack, row.evaluation.count, !!row.evaluation.pilot] : 'demo']);
  const groupFor = (row, column) => column.id === 'rating' ? scope(row) : audioScope(row);
  const valueFor = (row, id) => {
    if (id === 'rating') return row.rating;
    if (row.evaluation) return row.evaluation.values[id];
    if (row.demo) return OREvaluation.demoValue(row.scoreKey || row.key, id);
  };
  const numeric = (row, id) => Number.isFinite(valueFor(row, id));
  const directionLabel = ({ higher }) => `<small class="metric-direction"><span aria-hidden="true">${higher ? '↑' : '↓'}</span> ${higher ? 'Higher' : 'Lower'} is better</small>`;

  function bestValues(rows, column) {
    const groups = new Map();
    for (const row of rows) {
      if (!numeric(row, column.id)) continue;
      const scope = groupFor(row, column);
      if (!groups.has(scope)) groups.set(scope, []);
      groups.get(scope).push(valueFor(row, column.id));
    }
    return new Map([...groups].filter(([, values]) => values.length >= 2)
      .map(([scope, values]) => [scope, (column.higher ? Math.max : Math.min)(...values)]));
  }

  function compare(a, b, { key, descending }) {
    if (!numeric(a, key) || !numeric(b, key)) return Number(numeric(b, key)) - Number(numeric(a, key));
    return (valueFor(a, key) - valueFor(b, key)) * (descending ? -1 : 1);
  }

  function render(rows, { caption, sort, selected, emptyMessage = 'No model versions match.' } = {}) {
    const chosen = columns.filter(column => selected.has(column.id));
    const ranked = chosen.filter(column => column.group);
    const best = new Map(chosen.map(column => [column.id, bestValues(rows, column)]));
    const display = [...rows].sort((a, b) => compare(a, b, sort));
    const heading = (column, span = '') => {
      const active = sort.key === column.id;
      return `<th scope="col" class="results-number"${span}${active ? ` aria-sort="${sort.descending ? 'descending' : 'ascending'}"` : ''}>
        <button type="button" data-sort="${column.id}">${esc(unitLabel(column))}${active ? ` <span aria-hidden="true">${sort.descending ? '▾' : '▴'}</span>` : ''}</button>
        ${directionLabel(column)}</th>`;
    };
    const cell = (row, column) => {
      if (!numeric(row, column.id)) return '<td class="results-number"><span aria-label="Unavailable">—</span></td>';
      const label = format(valueFor(row, column.id), column);
      const winner = best.get(column.id).get(groupFor(row, column));
      return `<td class="results-number">${winner !== undefined && label === format(winner, column) ? `<strong>${label}</strong>` : label}</td>`;
    };
    const height = ranked.length ? ' rowspan="2"' : '';
    const grouped = Object.entries(groups).map(([key, label]) => {
      const count = ranked.filter(column => column.group === key).length;
      return count ? `<th scope="colgroup" colspan="${count}">${label}</th>` : '';
    }).join('');
    return `<div class="results-scroll" tabindex="0" role="region" aria-label="${esc(caption)}">
      <table class="results-table"><caption class="vh">${esc(caption)}</caption>
        <thead>
          <tr><th scope="col"${height}>Model version</th><th scope="col"${height}>Track</th>
            ${chosen.includes(preference) ? heading(preference, height) : ''}${grouped}</tr>
          ${ranked.length ? `<tr>${ranked.map(column => heading(column)).join('')}</tr>` : ''}
        </thead>
        <tbody>${display.length ? display.map(row => `<tr>
          <th scope="row"><a href="${esc(row.href)}">${esc(OR.modelName(row))}</a>${row.team ? `<small>${esc(row.team)}</small>` : ''}</th>
          <td>${esc(row.track)}${row.cls ? `<small>${esc(row.cls)}</small>` : ''}</td>
          ${chosen.map(column => cell(row, column)).join('')}
        </tr>`).join('') : `<tr><td colspan="${chosen.length + 2}">${esc(emptyMessage)}</td></tr>`}</tbody>
      </table>
    </div>`;
  }

  function openMetrics(row) {
    const summary = row.evaluation;
    const note = summary ? [
      summary.classCount ? 'Overall · equally weighted class means' : summary.pilot ? 'Pilot Evaluation metrics' : 'Imported Evaluation metrics',
      summary.release, summary.pack,
      summary.count === null ? '' : `${summary.count}${summary.expected ? ' / ' + summary.expected : ''} clips scored`,
    ].filter(Boolean).join(' · ') : row.demo ? 'Fictional demo values.' : 'Upload an Evaluation report to add metrics.';
    const title = row.cls ? `All metrics · ${row.cls}` : 'All metrics';
    dialog('or-all-metrics', esc(title), esc(note), `<table class="results-table metric-details" aria-label="All model metrics">
      <thead><tr><th scope="col">Metric</th><th scope="col" class="results-number">Value</th></tr></thead>
      <tbody>${[preference, ...OREvaluation.columns].map(column => `<tr>
        <th scope="row">${esc(unitLabel(column))}${directionLabel(column)}</th><td class="results-number">${format(valueFor(row, column.id), column)}</td>
      </tr>`).join('')}</tbody>
    </table>`, '<button class="or-btn primary" value="close">Close</button>');
  }

  return { columns, render, openMetrics, valueFor };
})();
