'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const designs = path.join(__dirname, '../designs');
const core = fs.readFileSync(path.join(designs, 'core.js'), 'utf8');
const array = name => vm.runInNewContext(core.match(new RegExp('const ' + name + ' = (\\[[\\s\\S]*?\\]);'))[1]);
const context = {
  console, File, Blob, TextDecoder, DecompressionStream, Uint8Array, ArrayBuffer, DataView,
  OR: { CLASSES: array('CLASSES'), CLASS_IDS: array('CLASS_IDS') },
};
context.window = context;
vm.createContext(context);
for (const file of ['vendor/sha256.js', 'evaluation-metrics.js', 'test-listening-data.js',
  'test-listening.js', 'submission-release.js', 'submission-preflight.js']) {
  vm.runInContext(fs.readFileSync(path.join(designs, file), 'utf8'), context);
}

function crc32(bytes) {
  let value = 0xffffffff;
  for (const byte of bytes) {
    value ^= byte;
    for (let bit = 0; bit < 8; bit++) value = value >>> 1 ^ (value & 1 ? 0xedb88320 : 0);
  }
  return (value ^ 0xffffffff) >>> 0;
}

function zip(entries, base = 0, zip64 = false) {
  const files = [], directory = [];
  let offset = 0;
  for (const [name, value] of entries) {
    const filename = Buffer.from(name), content = Buffer.from(value);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20, 4);
    header.writeUInt32LE(crc32(content), 14);
    header.writeUInt32LE(content.length, 18);
    header.writeUInt32LE(content.length, 22);
    header.writeUInt16LE(filename.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(zip64 ? 45 : 20, 6);
    central.writeUInt32LE(crc32(content), 16);
    central.writeUInt32LE(content.length, 20);
    central.writeUInt32LE(content.length, 24);
    central.writeUInt16LE(filename.length, 28);
    let extra = Buffer.alloc(0);
    if (zip64) {
      central.writeUInt32LE(0xffffffff, 42);
      extra = Buffer.alloc(12);
      extra.writeUInt16LE(1);
      extra.writeUInt16LE(8, 2);
      extra.writeBigUInt64LE(BigInt(base + offset), 4);
      central.writeUInt16LE(extra.length, 30);
    } else central.writeUInt32LE(offset, 42);
    files.push(header, filename, content);
    directory.push(central, filename, extra);
    offset += header.length + filename.length + content.length;
  }
  const listing = Buffer.concat(directory), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  const suffix = [];
  if (zip64) {
    const record = Buffer.alloc(56), locator = Buffer.alloc(20);
    record.writeUInt32LE(0x06064b50);
    record.writeBigUInt64LE(44n, 4);
    record.writeUInt16LE(45, 12);
    record.writeUInt16LE(45, 14);
    record.writeBigUInt64LE(BigInt(entries.length), 24);
    record.writeBigUInt64LE(BigInt(entries.length), 32);
    record.writeBigUInt64LE(BigInt(listing.length), 40);
    record.writeBigUInt64LE(BigInt(base + offset), 48);
    locator.writeUInt32LE(0x07064b50);
    locator.writeBigUInt64LE(BigInt(base + offset + listing.length), 8);
    locator.writeUInt32LE(1, 16);
    end.writeUInt16LE(0xffff, 8);
    end.writeUInt16LE(0xffff, 10);
    end.writeUInt32LE(0xffffffff, 12);
    end.writeUInt32LE(0xffffffff, 16);
    suffix.push(record, locator);
  } else {
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(listing.length, 12);
    end.writeUInt32LE(offset, 16);
  }
  const content = Buffer.concat([...files, listing, ...suffix, end]);
  return {
    size: base + content.length,
    slice(start, end = base + content.length, type) {
      const bytes = Buffer.alloc(Math.max(0, end - start));
      const from = Math.max(start, base), to = Math.min(end, base + content.length);
      if (to > from) content.copy(bytes, from - start, from - base, to - base);
      return new Blob([bytes], { type });
    },
  };
}

(async () => {
  const entries = [
    ['noise/restored_test.zip', 'test'],
    ['noise/evaluation_metrics.json', '{}'],
  ];
  for (const [base, zip64] of [[0, false], [0, true], [2 ** 32 + 1000, true]]) {
    const expanded = await context.ORSubmission.expandBundle(zip(entries, base, zip64));
    assert.equal(expanded.zips.length, 1);
    assert.equal(await expanded.zips[0].text(), 'test');
  }
  await assert.rejects(context.ORSubmission.expandBundle(zip([entries[0]])), /Every class folder/);
  await assert.rejects(context.ORSubmission.inspect(zip(entries),
    new File(['{}'], 'evaluation_metrics.json')), /Use Submission package ZIP/);
  await assert.rejects(context.ORSubmission.expandBundle(zip([
    ['../noise/restored_test.zip', 'test'], entries[1],
  ])), /Invalid path/);
  if (process.argv[2]) {
    const file = new File([fs.readFileSync(process.argv[2])], 'submission.zip');
    const { zips, reports } = await context.ORSubmission.expandBundle(file);
    let count = 0;
    for await (const { zip: inner, detected } of context.ORSubmission.inspectBatch(zips, reports)) {
      await context.ORSubmission.verify(inner, detected);
      count++;
    }
    assert.equal(count, 19);
  }
  console.log('Submission bundle checks passed, including ZIP64 offsets above 4 GiB.');
})().catch(error => { console.error(error); process.exitCode = 1; });
