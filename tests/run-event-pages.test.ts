import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { readRunEventPage } from "../sidecars/agy_orch_panel/run-event-page.mjs";
import { defaultRunTab, mergeEventPage, shouldRefreshRun } from "../web-src/src/lib/run-detail.ts";
import type { RunDetail, RunEventPage } from "../web-src/src/types.ts";

function fixture(t: TestContext) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-event-page-"));
  t.after(() => fs.rmSync(dir, { force: true, recursive: true }));
  const file = path.join(dir, "events.jsonl");
  const read = (before: string | null = null, limit = 32, running = false): Promise<RunEventPage> =>
    readRunEventPage(file, running, { before, limit }, (event: { id: number }) => ({ itemType: "system", title: String(event.id) }));
  return { file, read };
}

test("JSONL pages span the whole file once, including oversized, malformed, CRLF and final unterminated lines", async t => {
  const { file, read } = fixture(t);
  const lines = Array.from({ length: 1605 }, (_, id) => JSON.stringify({ id, text: "汉😀字" }));
  lines.splice(847, 0, JSON.stringify({ id: -1, text: "x".repeat(2 ** 20) }), "", "broken");
  const raw = Buffer.from(lines.join("\r\n"));
  fs.writeFileSync(file, raw);
  let page = await read();
  let pages = 1;
  while (page.nextBefore !== null) {
    const before = page.nextBefore;
    const older = await read(before);
    assert.equal(older.endOffset, page.startOffset);
    assert.ok(older.startOffset < page.startOffset);
    page = mergeEventPage(page, older, before)!;
    assert.ok(++pages <= lines.length);
  }
  assert.equal(page.startOffset, 0);
  assert.equal(page.endOffset, raw.length);
  assert.equal(page.items.length, lines.length);
  let offset = 0;
  for (const [i, item] of page.items.entries()) {
    const length = Buffer.byteLength(lines[i]) + (i === lines.length - 1 ? 0 : 2);
    assert.equal(item.offset, offset);
    assert.equal(item.byteLength, length);
    if (i === 847) assert.equal(item.lineStatus, "oversized");
    else if (i === 848 || i === 849) assert.equal(item.lineStatus, "malformed");
    else assert.equal(item.title, String(JSON.parse(lines[i]).id));
    offset += length;
  }
});

test("live tail waits for complete lines, joins older history to new writes, and resets on log replacement", async t => {
  const { file, read } = fixture(t);
  assert.equal((await read()).source, null);
  fs.writeFileSync(file, "");
  assert.deepEqual((await read()).items, []);
  fs.writeFileSync(file, '{"id":1}\n{"id":2}\n{"id":');
  const tail = await read(null, 1, true);
  assert.deepEqual(tail.items.map(x => x.title), ["2"]);
  fs.appendFileSync(file, '3}\n');
  const live = await read(null, 2, true);
  const history = await read(tail.nextBefore, 8, true);
  for (const historyFirst of [true, false]) {
    const combined = historyFirst
      ? mergeEventPage(mergeEventPage(tail, history, tail.nextBefore), live, null)
      : mergeEventPage(mergeEventPage(tail, live, null), history, tail.nextBefore);
    assert.deepEqual(combined!.items.map(x => x.title), ["1", "2", "3"]);
    assert.equal(combined!.nextBefore, null);
    assert.equal(mergeEventPage(combined, history, tail.nextBefore), combined);
  }
  fs.appendFileSync(file, '{"id":4}');
  assert.deepEqual((await read(null, 1, false)).items.map(x => x.title), ["4"]);
  fs.renameSync(file, file + ".old");
  fs.writeFileSync(file, '{"id":9}\n');
  const replaced = await read(tail.nextBefore);
  assert.notEqual(replaced.source, tail.source);
  assert.deepEqual(mergeEventPage(tail, replaced, tail.nextBefore)!.items.map(x => x.title), ["9"]);
});

test("completed details open on results and refresh only on record or attribution changes", () => {
  const detail = { runId: "sample", executionStatus: "completed", detailRevision: "one", matchSource: "conversation" } as RunDetail;
  assert.equal(defaultRunTab("completed"), "overview");
  assert.equal(defaultRunTab("running"), "stream");
  assert.equal(shouldRefreshRun(detail, { ...detail }), false);
  assert.equal(shouldRefreshRun(detail, { ...detail, detailRevision: "two" }), true);
  assert.equal(shouldRefreshRun(detail, { ...detail, matchSource: "workspace" }), true);
  assert.equal(shouldRefreshRun({ ...detail, executionStatus: "running" }, detail), true);
  assert.equal(shouldRefreshRun(detail, undefined), true);
});

test("an unfinished oversized line appears once at completion; missing and non-file logs have no cursor", async t => {
  const { file, read } = fixture(t);
  fs.writeFileSync(file, "x".repeat(2 ** 20));
  assert.equal((await read(null, 1, true)).items.length, 0);
  const finished = await read();
  assert.deepEqual(finished.items.map(x => [x.offset, x.byteLength, x.lineStatus]), [[0, 2 ** 20, "oversized"]]);
  assert.equal(finished.nextBefore, null);
  fs.renameSync(file, file + ".saved");
  fs.mkdirSync(file);
  assert.equal((await read()).source, null);
  fs.rmdirSync(file);
  const missing = await read();
  assert.equal(missing.source, null);
  assert.equal(missing.nextBefore, null);
});
