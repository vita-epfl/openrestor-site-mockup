'use strict';

window.ORSubmission = (() => {
  const receiptName = 'submission_manifest.json';
  const tracks = {
    'simple-informed': 'Synthetic Simple Informed',
    'simple-blind': 'Synthetic Simple Blind',
    'multiple-blind': 'Synthetic Multiple Blind',
  };
  const runFields = ['run_id', 'model_sha256', 'track', 'degradation_class', 'data_release'];
  const hex256 = /^[a-f0-9]{64}$/;
  const trackName = key => Object.hasOwn(tracks, key) ? tracks[key] : null;
  const release = window.OR_SUBMISSION_RELEASE;

  async function readTest(zip) {
    const archive = await ORListening.openZip(zip);
    if (!archive.members.has(receiptName)) {
      if ([...archive.members.keys()].some(name => name.endsWith('/restored_test.zip'))) {
        throw new Error('Use Submission package ZIP to upload this class package.');
      }
      throw new Error('This Test ZIP has no run manifest. Export a new submission with the current template.');
    }
    let receipt;
    try { receipt = JSON.parse(await (await archive.read(receiptName, 16384, 'application/json')).text()); }
    catch { throw new Error('The Test ZIP contains an invalid submission manifest.'); }
    if (!receipt || receipt.schema_version !== 1 || receipt.split !== 'test') {
      throw new Error('Expected a Test ZIP manifest.');
    }
    return { archive, receipt };
  }

  function match({ archive, receipt }, report) {
    if (report.split !== 'evaluation') {
      throw new Error('Expected a Test ZIP manifest and an Evaluation metrics report.');
    }
    if (!trackName(receipt.track) || !trackName(report.track)) throw new Error('Unsupported submission track.');
    if (receipt.track !== report.track) {
      throw new Error(`The Test ZIP is ${trackName(receipt.track)}; the Evaluation JSON is ${trackName(report.track)}.`);
    }
    for (const key of runFields) {
      if (!Object.hasOwn(receipt, key) || !Object.hasOwn(report, key) || receipt[key] !== report[key]) {
        throw new Error(`The Test ZIP and Evaluation JSON differ on ${key}. Select files from one export.`);
      }
    }
    if (typeof report.run_id !== 'string' || !/^[a-f0-9]{32}$/.test(report.run_id)
      || typeof report.model_sha256 !== 'string' || !hex256.test(report.model_sha256)
      || typeof report.test_zip_sha256 !== 'string' || !hex256.test(report.test_zip_sha256)) {
      throw new Error('The submission is missing valid run or SHA-256 metadata.');
    }
    if (receipt.data_release !== release.dataRelease) throw new Error('This submission uses an unsupported dataset release.');
    const classIndex = OR.CLASS_IDS.indexOf(receipt.degradation_class);
    if (receipt.track.startsWith('simple-') ? classIndex < 0 : receipt.degradation_class !== null) {
      throw new Error('Invalid degradation class for the detected track.');
    }
    return {
      track: trackName(receipt.track), cls: OR.CLASSES[classIndex] || '',
      degradationClass: receipt.degradation_class, modelHash: receipt.model_sha256,
      runId: receipt.run_id, archive, report,
    };
  }

  async function inspect(zip, metricsFile) {
    if (!zip || !metricsFile) throw new Error('Select the Test ZIP and the Evaluation JSON from the same run.');
    const [test, report] = await Promise.all([readTest(zip), OREvaluation.parse(metricsFile)]);
    return match(test, report);
  }

  async function* inspectBatch(zips, reports) {
    if (!zips.length || zips.length !== reports.length || zips.length > OR.CLASSES.length) {
      throw new Error('Select one Test ZIP and one Evaluation JSON per class, up to 19 pairs.');
    }
    if (zips.length === 1) {
      yield { zip: zips[0], metricsFile: reports[0], detected: await inspect(zips[0], reports[0]) };
      return;
    }
    const byRun = new Map();
    for (const file of reports) {
      const { run_id } = await OREvaluation.parse(file);
      if (typeof run_id !== 'string' || byRun.has(run_id)) {
        throw new Error('Each Evaluation JSON in the batch needs a unique run ID.');
      }
      byRun.set(run_id, file);
    }
    for (const zip of zips) {
      const test = await readTest(zip);
      const run = test.receipt.run_id;
      const file = byRun.get(run);
      if (!file) throw new Error(`No matching Evaluation JSON for ${zip.name} (run ${run}).`);
      byRun.delete(run);
      yield { zip, metricsFile: file, detected: match(test, await OREvaluation.parse(file)) };
    }
  }

  async function expandBundle(file) {
    const archive = await ORListening.openZip(file);
    if (archive.members.has(receiptName)) {
      throw new Error('This is a single-class Test ZIP. Select it with its Evaluation JSON, or choose a submission package.');
    }
    const exports = new Map();
    for (const name of archive.members.keys()) {
      if (name.endsWith('/')) continue;
      const parts = name.split('/');
      if (parts.some(part => !part || part === '..' || part === '.' || part.includes('\\'))) {
        throw new Error('Invalid path in submission package.');
      }
      const filename = parts.pop();
      if (!['restored_test.zip', 'evaluation_metrics.json'].includes(filename)) {
        if (['README.md', 'package_manifest.json', 'submission_bundle.json'].includes(filename)) continue;
        throw new Error('Unexpected file in submission package: ' + name);
      }
      const folder = parts.join('/');
      const pair = exports.get(folder) || {};
      pair[filename] = name;
      exports.set(folder, pair);
    }
    if (!exports.size || exports.size > OR.CLASSES.length) throw new Error('Choose a package containing one to 19 class exports.');
    const zips = [], reports = [];
    for (const pair of exports.values()) {
      if (!pair['restored_test.zip'] || !pair['evaluation_metrics.json']) {
        throw new Error('Every class folder needs restored_test.zip and evaluation_metrics.json.');
      }
      const zip = await archive.read(pair['restored_test.zip'], 805000000, 'application/zip');
      const report = await archive.read(pair['evaluation_metrics.json'], 32 * 1024 ** 2, 'application/json');
      zips.push(new File([zip], 'restored_test.zip', { type: 'application/zip' }));
      reports.push(new File([report], 'evaluation_metrics.json', { type: 'application/json' }));
    }
    return { zips, reports };
  }

  async function verify(zip, detected) {
    const { archive, report } = detected;
    const expectedTest = new Set(release.test.map(id => id + '.wav'));
    const entries = [...archive.members.keys()].filter(name => name !== receiptName);
    if (entries.length !== expectedTest.size || entries.some(name => !expectedTest.has(name))) {
      throw new Error('The Test ZIP must contain one WAV for every official Test ID.');
    }
    const expectedEvaluation = new Set(release.evaluation);
    const items = Array.isArray(report.items) ? report.items.map(item => item?.id) : [];
    const complete = items.length === expectedEvaluation.size;
    if (!items.length || report.scored_count !== items.length || new Set(items).size !== items.length
      || items.some(id => !expectedEvaluation.has(id)) || (!complete && report.pilot !== true)) {
      throw new Error(`Invalid Evaluation coverage: ${items.length} of ${expectedEvaluation.size} official IDs.`);
    }

    const sha = window.sha256.create(), reader = zip.stream().getReader();
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        sha.update(chunk.value);
      }
    } finally { reader.releaseLock(); }
    if (sha.hex() !== report.test_zip_sha256) throw new Error('The Test ZIP SHA-256 does not match the Evaluation JSON.');
    const evaluation = OREvaluation.summarize(report, detected.track, detected.degradationClass || '');
    return { ...evaluation, expected: expectedEvaluation.size, pilot: report.pilot === true || !complete };
  }

  return { inspect, inspectBatch, verify, expandBundle };
})();
