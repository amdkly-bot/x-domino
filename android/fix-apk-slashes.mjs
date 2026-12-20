import { readFile, writeFile } from 'node:fs/promises';

const apkPath = process.argv[2];
if (!apkPath) throw new Error('Usage: node fix-apk-slashes.mjs <apk-path>');

const data = await readFile(apkPath);
let fixedLocal = 0;
let fixedCentral = 0;

function normalizeSlice(start, end) {
  let changed = 0;
  for (let i = start; i < end; i++) {
    if (data[i] === 0x5c) {
      data[i] = 0x2f;
      changed++;
    }
  }
  return changed;
}

// Find End of Central Directory (EOCD) record from the end of the file.
let eocd = -1;
const minEocd = Math.max(0, data.length - 65557);
for (let i = data.length - 22; i >= minEocd; i--) {
  if (data.readUInt32LE(i) === 0x06054b50) {
    eocd = i;
    break;
  }
}
if (eocd < 0) throw new Error('Invalid ZIP: missing EOCD');

const totalEntries = data.readUInt16LE(eocd + 10);
const cdOffset = data.readUInt32LE(eocd + 16);
const cdSize = data.readUInt32LE(eocd + 12);
let offset = cdOffset;

for (let i = 0; i < totalEntries; i++) {
  if (offset + 46 > cdOffset + cdSize || data.readUInt32LE(offset) !== 0x02014b50) {
    throw new Error('Invalid ZIP central directory entry at ' + offset);
  }
  const cdNameLen = data.readUInt16LE(offset + 28);
  const cdExtraLen = data.readUInt16LE(offset + 30);
  const cdCommentLen = data.readUInt16LE(offset + 32);
  const lfhOffset = data.readUInt32LE(offset + 42);

  fixedCentral += normalizeSlice(offset + 46, offset + 46 + cdNameLen);

  if (lfhOffset + 30 > data.length || data.readUInt32LE(lfhOffset) !== 0x04034b50) {
    throw new Error('Invalid ZIP local file header at ' + lfhOffset);
  }
  const lfhNameLen = data.readUInt16LE(lfhOffset + 26);
  fixedLocal += normalizeSlice(lfhOffset + 30, lfhOffset + 30 + lfhNameLen);

  offset += 46 + cdNameLen + cdExtraLen + cdCommentLen;
}

if (fixedLocal || fixedCentral) await writeFile(apkPath, data);
console.log(`Normalized ZIP entry paths: ${fixedLocal} local, ${fixedCentral} central`);
