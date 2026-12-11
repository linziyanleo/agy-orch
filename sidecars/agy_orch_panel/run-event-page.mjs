import fs from "node:fs";

export const MAX_EVENT_LINE_BYTES = 256 * 1024;
const PAGE_BYTES = 128 * 1024;

// Walk delimiters, not decoded text. A UTF-8 character or a very long line can
// cross any number of blocks without creating an extra event or a large buffer.
async function* lineStarts(file, end, pageIsFullAt) {
  const block = Buffer.alloc(32 * 1024);
  while (end > 0) {
    const length = Math.min(block.length, end);
    end -= length;
    const { bytesRead } = await file.read(block, 0, length, end);
    if (bytesRead !== length) throw new Error("Event log changed while reading");
    let index = length;
    while (index > 0) {
      index = block.lastIndexOf(10, index - 1);
      if (index < 0) break;
      yield end + index + 1;
    }
    // The preceding line cannot fit. Its start may be megabytes away.
    if (pageIsFullAt(end)) return;
  }
  yield 0;
}

async function readEventLine(file, start, length, normalize) {
  if (length > MAX_EVENT_LINE_BYTES) return { itemType: "system", lineStatus: "oversized" };
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await file.read(buffer, 0, length, start);
  if (bytesRead !== length) throw new Error("Event log changed while reading");
  let event;
  try {
    event = JSON.parse(buffer.toString("utf8"));
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
  }
  return event && typeof event === "object" && !Array.isArray(event)
    ? normalize(event)
    : { itemType: "system", lineStatus: "malformed" };
}

export async function readRunEventPage(filename, running, { before, limit = 32 }, normalize) {
  const cursor = before == null ? null : /^(\d+-\d+):([1-9]\d*)$/.exec(before);
  if ((before != null && (!cursor || !Number.isSafeInteger(Number(cursor[2])))) ||
      !Number.isInteger(limit) || limit < 1 || limit > 100) {
    return { status: 400, error: "Invalid event page cursor or limit" };
  }
  const empty = { source: null, startOffset: 0, endOffset: 0, nextBefore: null, items: [] };
  let file;
  let pathStat;
  try {
    if (!fs.constants.O_NOFOLLOW) {
      pathStat = await fs.promises.lstat(filename);
      if (!pathStat.isFile()) return empty;
    }
    file = await fs.promises.open(filename, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  } catch (err) {
    if (err.code === "ENOENT" || err.code === "ELOOP" || err.code === "EISDIR") return empty;
    throw err;
  }
  try {
    const stat = await file.stat();
    if (!stat.isFile() || (pathStat && (pathStat.ino !== stat.ino || pathStat.dev !== stat.dev))) return empty;
    const source = `${stat.dev}-${stat.ino}`;
    let end = stat.size;
    let earlier = false;
    if (cursor && cursor[1] === source && Number(cursor[2]) <= stat.size) {
      const position = Number(cursor[2]);
      const byte = Buffer.alloc(1);
      await file.read(byte, 0, 1, position - 1);
      if (byte[0] !== 10) return { status: 400, error: "Cursor is not on a line boundary" };
      end = position;
      earlier = true;
    }

    // A writer may have emitted only part of its final line. Read it after
    // its newline arrives, or after the run has ended.
    let endOffset = running && !earlier ? null : end;
    let lineEnd = endOffset;
    const items = [];
    const pageIsFullAt = offset => items.length > 0 && endOffset - offset > PAGE_BYTES;
    for await (const start of lineStarts(file, end, pageIsFullAt)) {
      if (lineEnd === null) {
        endOffset = lineEnd = start;
        continue;
      }
      if (start === lineEnd) continue;
      if (pageIsFullAt(start)) break;
      const length = lineEnd - start;
      const item = await readEventLine(file, start, length, normalize);
      items.push({ ...item, offset: start, byteLength: length });
      lineEnd = start;
      if (items.length >= limit) break;
    }
    return {
      source,
      startOffset: lineEnd,
      endOffset,
      nextBefore: lineEnd > 0 ? `${source}:${lineEnd}` : null,
      items: items.reverse(),
    };
  } finally {
    await file.close();
  }
}
