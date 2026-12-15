'use strict';

window.OREvaluation = (() => {
  const groups = {
    similarity: 'Audio similarity',
    quality: 'Perceptual quality',
    diagnostics: 'Signal diagnostics',
  };
  const metric = (id, label, group, higher, unit = '', digits = 3) => ({ id, label, group, higher, unit, digits });
  const columns = [
    metric('zimtohrli', 'Zimtohrli', 'similarity', false),
    metric('rmmsnr_db', 'RMMSNR', 'similarity', true, 'dB', 2),
    metric('si_sdr_db', 'SI-SDR', 'similarity', true, 'dB', 2),
    metric('log_mel', 'Log-mel distance', 'similarity', false),
    metric('clap_cosine', 'CLAP cosine similarity', 'similarity', true),
    metric('log_mel_ssim', 'Log-mel SSIM', 'similarity', true),
    metric('mad', 'MAD', 'quality', false),
    metric('kad', 'KAD', 'quality', false),
    metric('visqol', 'ViSQOL', 'quality', true),
    metric('audiobox_ce', 'Audiobox CE', 'quality', true),
    metric('audiobox_cu', 'Audiobox CU', 'quality', true),
    metric('audiobox_pc', 'Audiobox PC', 'quality', true),
    metric('audiobox_pq', 'Audiobox PQ', 'quality', true),
    metric('fadtk_clean', 'FADTK vs. clean', 'quality', false),
    metric('fadtk_fma_pop', 'FADTK vs. FMA-Pop', 'quality', false),
    metric('mmsnr_db', 'MMSNR', 'diagnostics', true, 'dB', 2),
    metric('l1', 'L1', 'diagnostics', false, '', 4),
    metric('rmse', 'RMSE', 'diagnostics', false, '', 4),
    metric('snr_db', 'SNR', 'diagnostics', true, 'dB', 2),
    metric('si_snr_db', 'SI-SNR', 'diagnostics', true, 'dB', 2),
    metric('lsd_db', 'LSD', 'diagnostics', false, 'dB', 2),
    metric('mrstft', 'MR-STFT', 'diagnostics', false),
    metric('ltas', 'LTAS', 'diagnostics', false),
    metric('spectral_kl', 'Spectral KL', 'diagnostics', false),
    metric('rt60_s', 'RT60', 'diagnostics', false, 's', 3),
    metric('drr_db', 'DRR', 'diagnostics', true, 'dB', 2),
    metric('late_tail_db', 'Late tail', 'diagnostics', false, 'dB', 2),
  ];
  const defaults = ['rating', 'zimtohrli', 'rmmsnr_db', 'mad', 'kad', 'visqol'];
  const maxColumns = 8;
  const normalized = value => value.toLowerCase().replace(/[^a-z0-9]/g, '');
  const normalizedTrack = value => normalized(value).replace(/^synthetic(?=simple|multiple)/, '');
  const record = value => value && typeof value === 'object' && !Array.isArray(value);
  const unitLabel = column => column.unit ? `${column.label} (${column.unit})` : column.label;
  function format(value, column) {
    return Number.isFinite(value) ? value.toFixed(column.digits) : '—';
  }

  async function parse(file) {
    if (file.size > 32 * 1024 * 1024) throw new Error('The evaluation JSON exceeds 32 MB.');
    let report;
    try { report = JSON.parse(await file.text()); }
    catch { throw new Error('Choose a valid evaluation_metrics.json file.'); }
    if (!record(report)) throw new Error('The metrics report must be a JSON object.');
    return report;
  }

  function summarize(report, track, degradationClass = '') {
    if (typeof report.split === 'string' && report.split.toLowerCase() !== 'evaluation') {
      throw new Error('The metrics report must use the Evaluation split.');
    }
    if (typeof report.track === 'string' && normalizedTrack(report.track) !== normalizedTrack(track)) {
      throw new Error('The metrics report belongs to a different track.');
    }
    if (typeof report.degradation_class === 'string' && normalized(report.degradation_class) !== normalized(degradationClass)) {
      throw new Error('The metrics report belongs to a different degradation class.');
    }
    const summary = [report.mean, report.overall, report.metrics, report].find(section =>
      record(section) && columns.some(({ id }) => Object.hasOwn(section, id)));
    const values = {};
    for (const { id } of columns) {
      const raw = summary?.[id] ?? report.distributional?.[id];
      const value = record(raw) ? raw.restored : raw;
      if (Number.isFinite(value)) values[id] = value;
    }
    if (!Object.keys(values).length) throw new Error('The report contains no supported numeric metrics for restored audio.');
    const count = Number.isSafeInteger(report.scored_count) && report.scored_count >= 0 ? report.scored_count : null;
    const expected = Number.isSafeInteger(report.expected_full_count) && report.expected_full_count > 0
      ? report.expected_full_count : null;
    return {
      values,
      release: typeof report.data_release === 'string' ? report.data_release : '',
      pack: typeof report.metric_pack === 'string' ? report.metric_pack : '',
      count,
      expected,
      pilot: report.pilot === true || (count !== null && expected !== null && count < expected),
    };
  }

  return { groups, columns, defaults, maxColumns, unitLabel, format, parse, summarize };
})();
