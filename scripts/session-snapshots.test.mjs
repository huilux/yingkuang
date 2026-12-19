import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createSessionStore } from "../src/session-snapshots.ts";
import { parseSession } from "../src/session-storage.ts";
import { createDefaultDocument } from "../src/editor-model.ts";

function harness({ durable = false } = {}) {
  const snapshots = new Map();
  const state = { marker: null, diskFull: false, denied: false };
  const storage = {
    getItem: () => state.marker,
    setItem(_key, value) {
      if (state.denied || value.length > 300) throw new DOMException("full", "QuotaExceededError");
      state.marker = value;
    },
  };
  async function invoke(name, { id, content, expected, marker } = {}) {
    if (durable && name === "read_session_index") {
      if (state.unreadable) throw Error("index inaccessible");
      return { marker: state.diskMarker ?? null };
    }
    if (durable && name === "publish_session_index") {
      if (state.failPublish) throw Error("index not durable");
      if (expected !== (state.diskMarker ?? null)) throw Error("另一个窗口已更新");
      state.diskMarker = marker;
    }
    if (name === "write_session_snapshot") {
      if (state.diskFull) throw Error("disk full");
      const key = createHash("sha256").update(content).digest("hex");
      snapshots.set(key, content);
      return key;
    }
    if (name === "read_session_snapshot") {
      if (!snapshots.has(id)) throw Error("missing snapshot");
      return snapshots.get(id);
    }
    if (name === "release_session_snapshot") {
      await state.cleanup;
      snapshots.delete(id);
    }
  }
  const store = () => createSessionStore("session", invoke, storage);
  return { snapshots, state, store };
}

test("acknowledged edits survive a process exit before WebKit flushes its marker", async () => {
  const { state, store } = harness({ durable: true });
  const writer = store();
  state.marker = batch(1, 0);
  await writer.read();
  for (const n of [2, 500, 1000]) {
    const before = state.marker;
    const updated = batch(n, -1);
    await writer.save(updated);
    state.marker = before; // the WebKit process retained only its earlier generation
    assert.equal(await store().read(), updated);
    state.marker = state.diskMarker;
  }
});

test("a failed index publication cannot displace the last acknowledged edit", async () => {
  const { snapshots, state, store } = harness({ durable: true });
  const writer = store();
  await writer.read();
  const good = batch(5, 1);
  await writer.save(good);
  state.failPublish = true;
  await assert.rejects(async () => writer.save(batch(6, 3)), /index not durable/);
  assert.equal(await store().read(), good);
  assert.equal(snapshots.size, 1, "failed publications must not accumulate unused snapshot bodies");
});

test("an unreadable native index cannot silently switch manual recovery back to the browser", async () => {
  const { state, store } = harness({ durable: true });
  const writer = store();
  state.unreadable = true;
  await assert.rejects(writer.read(), /index inaccessible/);
  await assert.rejects(async () => writer.save(batch(1, 0), true), /索引/);
  assert.equal(state.marker, null);
});

test("a stale webview cannot overwrite the published index or a newer photo position", async () => {
  const { state, store } = harness({ durable: true });
  const one = store();
  await one.read();
  await one.save(batch(260, 0));
  const another = store();
  await another.read();
  const stale = state.marker;
  assert.equal(one.savePosition({activePath: '/photos/41.jpg'}), true);
  await one.pending;
  state.marker = stale;
  await assert.rejects(async () => another.save(batch(270, 2)), /另一个窗口/);
  assert.equal(await store().read(), batch(260, 41));
});

test("a damaged current snapshot uses the disk fallback even with an outdated browser marker", async () => {
  const { snapshots, state, store } = harness({ durable: true });
  const writer = store();
  await writer.read();
  await writer.save(batch(50, 0));
  const stale = state.marker;
  await writer.save(batch(51, 2));
  await writer.save(batch(52, 3));
  const current = JSON.parse(state.diskMarker);
  snapshots.delete(current.current);
  state.marker = stale;
  const reader = store();
  assert.equal(await reader.read(), batch(51, 2));
  assert.throws(() => reader.save(batch(53, 4)), /损坏/);
  const backup = await reader.backupSnapshots(stale);
  assert.match(backup[current.current].error, /missing snapshot/);
  assert.equal(backup[current.previous].content, batch(51, 2));
});

test("a corrupt disk index does not hide the bodies referenced by the recovery mirror", async () => {
  const { state, store } = harness({ durable: true });
  const writer = store();
  await writer.read();
  await writer.save(batch(15, 1));
  await writer.save(batch(16, 2));
  const { current, previous } = JSON.parse(state.marker);
  state.diskMarker = "{broken";
  const reader = store();
  await assert.rejects(reader.read());
  const backup = await reader.backupSnapshots(state.marker);
  assert.equal(reader.diskMarker, "{broken");
  assert.equal(backup?.[current]?.content, batch(16, 2));
  assert.equal(backup?.[previous]?.content, batch(15, 1));
});

test("oversized view hints cannot prevent the next edit or lose its fallback", async () => {
  const { state, store } = harness({ durable: true });
  const writer = store();
  await writer.read();
  await writer.save(batch(4, 1));
  const marker = JSON.parse(state.diskMarker);
  const large = { activePath: "图".repeat(174700) };
  state.diskMarker = JSON.stringify({ ...marker, position: large });
  assert.ok(Buffer.byteLength(state.diskMarker) <= 512 * 1024);
  const reader = store();
  assert.equal(await reader.read(), batch(4, 1));
  await reader.save(batch(5, 2));
  const next = JSON.parse(state.diskMarker);
  assert.equal(next.previous, marker.current);
  assert.ok(Buffer.byteLength(state.diskMarker) <= 512 * 1024);
  assert.equal(reader.savePosition({ activePath: large.activePath + "图".repeat(300) }), false);
});

function batch(n, active) {
  const paths = Array.from({ length: n }, (_, i) => `/photos/${i}.jpg`);
  return JSON.stringify({ paths, activePath: paths.at(active), checkedPaths: paths.slice(0, 4) });
}

test("interrupted append restores the latest edit, the previous patch or the independent pre-import body", async () => {
  const { snapshots, state, store } = harness({ durable: true });
  const writer = store();
  await writer.read();
  const doc = createDefaultDocument();
  const prior = {paths: ["old.jpg"], documentsByPath: {"old.jpg": doc}};
  await writer.save(JSON.stringify(prior));
  const paths = ["old.jpg", "new.jpg"];
  const checkpoint = value => ({
    paths, activePath: paths[1], checkedPaths: [paths[1]], importProgress: {completed: 1, total: 3},
    documentsByPath: {"old.jpg": doc, "new.jpg": {...doc, frame: {...doc.frame, blur: value}}},
  });
  await writer.save(checkpoint(20));
  await writer.save(checkpoint(31));
  await writer.save(checkpoint(42));
  const {current, patch} = JSON.parse(state.diskMarker);
  const load = async () => JSON.parse(await store().read());
  assert.deepEqual(await load(), checkpoint(42));
  assert.ok(patch);
  snapshots.delete(patch);
  assert.deepEqual(await load(), checkpoint(31));
  snapshots.delete(current);
  assert.deepEqual(await load(), prior);
});

test("checkpoint compaction retains edits without an unbounded chain of files", async () => {
  const { snapshots, store } = harness({ durable: true });
  const writer = store();
  await writer.read();
  const doc = createDefaultDocument();
  const paths = [], documents = {};
  for (let i = 1; i <= 78; i++) {
    const path = "photo-" + i;
    paths.push(path);
    documents[path] = doc;
    await writer.save({paths: [...paths], documentsByPath: {...documents}, importProgress: {completed:i, total:80}});
    assert.ok(snapshots.size <= 5);
  }
  const final = {paths, documentsByPath: documents};
  await writer.save(JSON.stringify(final));
  assert.deepEqual(JSON.parse(await store().read()), final);
  await writer.save(JSON.stringify({...final, activePath: paths[2]}));
  assert.ok(snapshots.size <= 2);
});

test("damaged final and previous delta still allow recovery of the intact previous base", async () => {
  const { snapshots, state, store } = harness({ durable: true });
  const writer = store();
  await writer.read();
  const doc = createDefaultDocument();
  const first = {
    paths: ["old"], documentsByPath: { old: doc }, importProgress: { completed: 1, total: 3 },
  };
  await writer.save(first);
  await writer.save({
    paths: ["old", "new"], documentsByPath: { old: doc, new: doc },
    importProgress: { completed: 2, total: 3 },
  });
  await writer.save(JSON.stringify({
    paths: ["old", "new", "last"], documentsByPath: { old: doc, new: doc, last: doc },
  }));
  const ids = JSON.parse(state.diskMarker);
  assert.ok(ids.previousPatch && ids.previous);
  snapshots.delete(ids.current);
  snapshots.delete(ids.previousPatch);
  const reader = store();
  assert.deepEqual(JSON.parse(await reader.read()), first);
  assert.throws(() => reader.save(batch(1, 0)), /损坏/);
});

test("small sessions remain synchronous, large sessions survive restart with their previous generation", async () => {
  const { snapshots, state, store } = harness();
  const first = store();
  assert.equal(await first.read(), null);
  assert.equal(first.save(batch(1, 0)), undefined);
  assert.equal(state.marker, batch(1, 0));
  for (const n of [200, 1000, 2000]) {
    const current = batch(n, -1);
    await first.save(current);
    assert.equal(await store().read(), current);
    assert.throws(() => parseSession(state.marker)); // older builds must not erase a pointer
    assert.ok(snapshots.size <= 2);
  }
  const pointer = JSON.parse(state.marker);
  assert.equal(snapshots.get(pointer.previous), batch(1000, -1));
  snapshots.delete(pointer.current);
  const restarted = store();
  assert.equal(await restarted.read(), batch(1000, -1));
  assert.throws(() => restarted.save(batch(1, 0)), /损坏/);
  await restarted.save(batch(2000, 0), true);
  assert.equal(await store().read(), batch(2000, 0));
});

test("quota, disk and marker failure do not replace the last readable version", async () => {
  const { state, store } = harness();
  const writer = store();
  await writer.read();
  await writer.save(batch(200, 1));
  const old = state.marker;
  state.diskFull = true;
  await assert.rejects(writer.save(batch(1000, 2)), /disk full/);
  assert.equal(state.marker, old);
  state.diskFull = false;
  state.denied = true;
  await assert.rejects(writer.save(batch(2000, 3)), { name: "QuotaExceededError" });
  assert.equal(await store().read(), batch(200, 1));
});

test("queued snapshots publish the last requested edit and protect concurrent changes", async () => {
  const { state, store } = harness();
  const writer = store();
  await writer.read();
  await Promise.all([0, 1, 2, 3].map((i) => writer.save(batch(1000, i))));
  assert.equal(await store().read(), batch(1000, 3));
  state.marker = batch(1, 0);
  assert.throws(() => writer.save(batch(200, 4)), /另一个窗口/);
  assert.equal(state.marker, batch(1, 0));
});

test("inline and native writers cannot silently replace one another", async () => {
  const { state, store } = harness();
  const first = store(), second = store();
  await first.read();
  await second.read();
  first.save(batch(2, 1));
  assert.throws(() => second.save(batch(1, 0)), /另一个窗口/);
  await second.read();
  await first.save(batch(200, 0));
  const checkpoint = state.marker;
  assert.throws(() => second.save(batch(1, 0)), /另一个窗口/);
  assert.equal(checkpoint, state.marker);
});

test("undo while retiring a large snapshot cannot delete its re-published content", async () => {
  const { state, store } = harness();
  const writer = store();
  await writer.read();
  const original = batch(1000, 44);
  await writer.save(original);
  const latch = Promise.withResolvers();
  state.cleanup = latch.promise;
  const shrinking = writer.save(batch(1, 0));
  const undo = writer.save(original);
  latch.resolve();
  await Promise.all([shrinking, undo]);
  assert.equal(await store().read(), original);
});

test("a recovery backup carries actual content plus diagnostics for damaged generations", async () => {
  const { snapshots, state, store } = harness();
  const writer = store();
  await writer.read();
  await writer.save(batch(200, 5));
  await writer.save(batch(2000, 7));
  const { current, previous } = JSON.parse(state.marker);
  const readable = await writer.backupSnapshots(state.marker);
  assert.equal(readable[current].content, batch(2000, 7));
  assert.equal(readable[previous].content, batch(200, 5));
  snapshots.delete(current);
  const backup = await writer.backupSnapshots(state.marker);
  assert.match(backup[current].error, /missing snapshot/);
  assert.equal(backup[previous].content, batch(200, 5));
  assert.equal(await writer.backupSnapshots("{broken"), undefined);
});

test('navigation changes the marker without cycling snapshots or changing the fallback', async () => {
  const {snapshots, state, store} = harness();
  const writer = store();
  await writer.read();
  assert.equal(writer.savePosition({activePath: '/photos/0.jpg'}), false);
  await writer.save(batch(1000, 0));
  await writer.save(batch(2000, 1));
  const initial = new Map(snapshots);
  assert.equal(writer.savePosition({activePath:'/photos/12.jpg'}), true);
  assert.deepEqual(snapshots, initial);
  assert.equal(await store().read(), batch(2000, 12));
  snapshots.delete(JSON.parse(state.marker).current);
  const fallback = store();
  assert.equal(await fallback.read(), batch(1000, 0));
  assert.equal(fallback.savePosition({activePath:'/photos/30.jpg'}), false);
  state.marker = batch(1, 0);
  assert.throws(() => writer.savePosition({activePath:'/photos/2.jpg'}), /另一个窗口/);
});

test('damaged optional navigation never blocks the recovery documents or their backup', async () => {
  const {snapshots, state, store} = harness();
  const writer = store();
  await writer.read();
  await writer.save(batch(500, 1));
  await writer.save(batch(1000, 2));
  const marker = JSON.parse(state.marker);
  for (const position of [{activePath: 42}, {activePath: '/photos/12.jpg', activeCollage: 7}, 'broken']) {
    state.marker = JSON.stringify({...marker, position});
    const reader = store();
    assert.equal(await reader.read(), batch(1000, 2));
    const backup = await reader.backupSnapshots(state.marker);
    assert.equal(backup[marker.current].content, batch(1000, 2));
    assert.equal(backup[marker.previous].content, batch(500, 1));
  }
  snapshots.delete(marker.current);
  const reader = store();
  assert.equal(await reader.read(), batch(500, 1));
  assert.throws(() => reader.save(batch(1,0)), /损坏/);
});

test('a path too large for the local navigation marker can still be saved in the native body', async () => {
  const {state, store} = harness();
  const writer = store();
  await writer.read();
  const activePath = '/photos/' + 'a'.repeat(210) + '.jpg';
  const session = JSON.parse(batch(1000,0));
  session.paths.push(activePath);
  await writer.save(JSON.stringify(session));
  const saved = state.marker;
  assert.equal(writer.savePosition({activePath}), false);
  assert.equal(state.marker, saved);
  await writer.save(JSON.stringify({...session,activePath}));
  assert.equal(JSON.parse(await store().read()).activePath, activePath);
});

test('reopening a navigated session retains the last real editing generation and its own position', async () => {
  const {encodeWorkspaceBody} = await import('../src/workspace-snapshot.ts');
  const {state, store, snapshots} = harness();
  const writer = store();
  await writer.read();
  const make = (active, checked) => {
    const data = JSON.parse(batch(500, active));
    data.checkedPaths = [data.paths[checked]];
    return encodeWorkspaceBody(data)(data);
  };
  await writer.save(make(0, 0));
  writer.savePosition({activePath:'/photos/24.jpg'});
  await writer.save(make(1, 1));
  const ids = [...snapshots.keys()];
  const reader = store();
  const restored = JSON.parse(await reader.read());
  await reader.save(encodeWorkspaceBody(restored)(restored));
  assert.deepEqual([...snapshots.keys()], ids);
  snapshots.delete(JSON.parse(state.marker).current);
  assert.equal(await store().read(), make(24, 0));
});

test('the initial save after restoring a view-only change does not publish another generation', async () => {
  const {encodeWorkspaceBody} = await import('../src/workspace-snapshot.ts');
  const {state, store, snapshots} = harness();
  const writer = store();
  await writer.read();
  const older = batch(300, 0);
  await writer.save(older);
  const current = JSON.parse(batch(500, 1));
  await writer.save(encodeWorkspaceBody(current)(current));
  writer.savePosition({activePath:'/photos/13.jpg'});
  const original = state.marker;
  const reader = store();
  const restored = JSON.parse(await reader.read());
  await reader.save(encodeWorkspaceBody(restored)(restored));
  assert.equal(state.marker, original);
  snapshots.delete(JSON.parse(original).current);
  assert.equal(await store().read(), older);
});
