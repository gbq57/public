// SPDX-License-Identifier: CC0-1.0
const gridEntry = "OSTN15_OSGM15_DataFile.txt";
const gridCache = "gb-coordinate-converter-ostn15-osgm15-v1.gz";
const gridColumns = 701;
const gridRows = 1251;
const gridSpacing = 1000;
const gridNodeCount = gridColumns * gridRows;
const nodeBytes = 7;
const mainlandDatum = 1;
const outsideCoverage = 16;
// The cache holds three signed millimetre shifts relative to these origins, then one datum byte.
const shiftOrigins = [90000, -65000, 50000];
const validDatumFlags = new Set([mainlandDatum, 2, 3, 4, 6, 7, 15, outsideCoverage]);
const gridHeader = "Point_ID,ETRS89_Easting,ETRS89_Northing,ETRS89_OSGB36_EShift,"
  + "ETRS89_OSGB36_NShift,ETRS89_ODN_HeightShift,Height_Datum_Flag";
const textDecoder = new TextDecoder();

function findGridEntry(bytes) {
  const view = new DataView(bytes);
  // Find the end of the ZIP central directory, including optional ZIP comments.
  let end = bytes.byteLength - 22;
  const earliest = Math.max(0, end - 65535);
  while (end >= earliest && (view.getUint32(end, true) !== 0x06054b50
    || end + 22 + view.getUint16(end + 20, true) !== bytes.byteLength)) end--;
  if (end < earliest || view.getUint16(end + 4, true) || view.getUint16(end + 6, true)) {
    throw new Error("Select the official Ordnance Survey Developer Pack ZIP.");
  }

  const count = view.getUint16(end + 10, true);
  let entry = view.getUint32(end + 16, true);
  for (let i = 0; i < count; i++) {
    if (entry + 46 > end || view.getUint32(entry, true) !== 0x02014b50) break;
    const nameEnd = entry + 46 + view.getUint16(entry + 28, true);
    const name = textDecoder.decode(bytes.slice(entry + 46, nameEnd));
    if (name.split("/").at(-1) === gridEntry) {
      const flags = view.getUint16(entry + 8, true);
      const method = view.getUint16(entry + 10, true);
      const size = view.getUint32(entry + 20, true);
      const length = view.getUint32(entry + 24, true);
      const local = view.getUint32(entry + 42, true);
      if (flags & 1 || ![0, 8].includes(method) || length > 50_000_000
          || local + 30 > entry || view.getUint32(local, true) !== 0x04034b50) break;
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      if (start + size > entry) break;
      return { payload: bytes.slice(start, start + size), method, length };
    }
    entry = nameEnd + view.getUint16(entry + 30, true) + view.getUint16(entry + 32, true);
  }
  throw new Error("The ZIP does not contain a supported full OSTN15/OSGM15 grid.");
}

async function readExact(stream, expected) {
  const data = new Uint8Array(expected);
  const reader = stream.getReader();
  let offset = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (offset + value.byteLength > expected) throw new Error("The grid has an unexpected length.");
      data.set(value, offset);
      offset += value.byteLength;
    }
    if (offset !== expected) throw new Error("The grid file is incomplete.");
    return data.buffer;
  } finally {
    await reader.cancel();
  }
}

async function importGrid(file) {
  if (file.size > 60_000_000) throw new Error("Select the full Ordnance Survey Developer Pack ZIP.");
  const { payload, method, length } = findGridEntry(await file.arrayBuffer());
  const compressed = new Blob([payload]).stream();
  const stream = method === 8 ? compressed.pipeThrough(new DecompressionStream("deflate-raw")) : compressed;
  const text = textDecoder.decode(await readExact(stream, length));
  let start = text.indexOf("\n") + 1;
  if (!start || text.slice(0, start).trimEnd() !== gridHeader) {
    throw new Error("The grid has an unexpected column layout.");
  }
  const data = new DataView(new ArrayBuffer(gridNodeCount * nodeBytes));
  for (let i = 0; i < gridNodeCount; i++) {
    const lineEnd = text.indexOf("\n", start);
    const end = lineEnd < 0 ? text.length : lineEnd;
    const fields = text.slice(start, end).split(",");
    start = end + 1;
    const [id, east, north, de, dn, dh, flag] = fields.map(Number);
    const values = [de, dn, dh].map((shift, band) => Math.round(shift * 1000) - shiftOrigins[band]);
    if (fields.length !== 7 || fields.some(field => !field.trim()) || id !== i + 1
        || east !== i % gridColumns * gridSpacing || north !== Math.floor(i / gridColumns) * gridSpacing
        || !validDatumFlags.has(flag) || !values.every(value => value >= -32768 && value <= 32767)) {
      throw new Error("The grid contains an invalid row at point " + (i + 1) + ".");
    }
    const offset = i * nodeBytes;
    values.forEach((value, band) => data.setInt16(offset + band * 2, value, true));
    data.setUint8(offset + 6, flag);
  }
  if (text.slice(start).trim()) throw new Error("The grid contains unexpected additional rows.");
  return data;
}

async function loadSavedGrid() {
  const root = await navigator.storage.getDirectory();
  const handle = await root.getFileHandle(gridCache);
  const file = await handle.getFile();
  const stream = file.stream().pipeThrough(new DecompressionStream("gzip"));
  return new DataView(await readExact(stream, gridNodeCount * nodeBytes));
}

async function saveGrid(data) {
  const root = await navigator.storage.getDirectory();
  const handle = await root.getFileHandle(gridCache, { create: true });
  const destination = await handle.createWritable();
  await new Blob([data.buffer]).stream().pipeThrough(new CompressionStream("gzip")).pipeTo(destination);
}

async function deleteSavedGrid() {
  const root = await navigator.storage.getDirectory();
  await root.removeEntry(gridCache);
}
