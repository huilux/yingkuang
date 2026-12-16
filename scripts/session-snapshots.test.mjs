import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createSessionStore } from "../src/session-snapshots.ts";
import { parseSession } from "../src/session-storage.ts";

function harness() {
  const snapshots = new Map();
  const state = { marker: null, diskFull: false, denied: false };
  const storage = {
    getItem: () => state.marker,
    setItem(_key, value) {
      if (state.denied || value.length > 300) throw new DOMException("full", "QuotaExceededError");
      state.marker = value;
    },
  };
  async function invoke(name, { id, content }) {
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

function batch(n, active) {
  const paths = Array.from({ length: n }, (_, i) => `/photos/${i}.jpg`);
  return JSON.stringify({ paths, activePath: paths.at(active), checkedPaths: paths.slice(0, 4) });
}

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
