import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TileStore } from '../lib/tile-store.ts';
test('Repeated tile requests share one job and retain an independent transferable copy', async () => {
  const store = new TileStore();
  let requests = 0;
  const produce = async () => {
    requests++;
    await new Promise((r) => setTimeout(r, 5));
    return new Uint8Array([1, 2, 3]).buffer;
  };
  const [a, b] = await Promise.all([
    store.get('tile', produce),
    store.get('tile', produce),
  ]);
  assert.equal(requests, 1);
  new Uint8Array(a)[0] = 99;
  assert.equal(new Uint8Array(b)[0], 1);
  const c = await store.get('tile', produce);
  assert.equal(requests, 1);
  assert.equal(new Uint8Array(c)[0], 1);
});
test('Tile concurrency is bounded and failures can be retried', async () => {
  const store = new TileStore(1024, 3);
  let active = 0,
    peak = 0;
  await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      store.get(String(i), async () => {
        active++;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 2));
        active--;
        return new ArrayBuffer(1);
      }),
    ),
  );
  assert.ok(peak <= 3);
  await assert.rejects(
    store.get('failure', async () => {
      throw Error('network');
    }),
  );
  assert.equal(
    (await store.get('failure', async () => new ArrayBuffer(3))).byteLength,
    3,
  );
});
test('Memory budget evicts old tiles', async () => {
  const store = new TileStore(2);
  let count = 0;
  const make = async () => {
    count++;
    return new ArrayBuffer(2);
  };
  await store.get('a', make);
  await store.get('b', make);
  await store.get('a', make);
  assert.equal(count, 3);
});

test('A cancelled queued tile never runs and cannot starve the current view', async () => {
  const store = new TileStore(1024, 1);
  let release!: () => void,
    obsoleteRan = false;
  const first = store.get(
    'first',
    () =>
      new Promise<ArrayBuffer>((resolve) => {
        release = () => resolve(new ArrayBuffer(1));
      }),
  );
  await Promise.resolve();
  const abort = new AbortController();
  const old = store.get(
    'old',
    async () => {
      obsoleteRan = true;
      return new ArrayBuffer(1);
    },
    abort.signal,
  );
  const rejected = assert.rejects(old, { name: 'AbortError' });
  abort.abort();
  const current = store.get('current', async () => new ArrayBuffer(4));
  release();
  await Promise.all([first, rejected]);
  assert.equal((await current).byteLength, 4);
  assert.equal(obsoleteRan, false);
});
test('Cancelling one subscriber preserves a shared request; cancelling the last aborts it', async () => {
  const store = new TileStore();
  let signal!: AbortSignal, release!: () => void;
  const producer = (s: AbortSignal) => {
    signal = s;
    return new Promise<ArrayBuffer>((resolve) => {
      release = () => resolve(new ArrayBuffer(1));
    });
  };
  const a = new AbortController(),
    b = new AbortController();
  const first = store.get('shared', producer, a.signal),
    second = store.get('shared', producer, b.signal);
  await Promise.resolve();
  const rejected = assert.rejects(first, { name: 'AbortError' });
  a.abort();
  await rejected;
  assert.equal(signal.aborted, false);
  release();
  await second;
  const c = new AbortController();
  const final = store.get(
    'aborted',
    (s) =>
      new Promise<ArrayBuffer>((_, reject) =>
        s.addEventListener('abort', () =>
          reject(new DOMException('cancel', 'AbortError')),
        ),
      ),
    c.signal,
  );
  const lastRejected = assert.rejects(final, { name: 'AbortError' });
  c.abort();
  await lastRejected;
});
