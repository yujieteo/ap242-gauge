import { expect, test } from 'bun:test';
import { CANCELLED, startReader } from '../src/reader.ts';

const fakeWorker = `
self.onmessage = (e) => {
  const m = e.data;
  if (m.kind === 'init') { self.postMessage({ kind: 'ready' }); return; }
  const wait = m.name === 'first.stp' ? 60 : 5;
  setTimeout(() => self.postMessage({ kind: 'done', data: { from: m.name } }), wait);
};
`;

function fakeSources(): Parameters<typeof startReader>[0] {
  return { occt: '', worker: fakeWorker, wasm: new Uint8Array(4) };
}

test('a second read cancels the first and gets its own data', async () => {
  const reader = await startReader(fakeSources());
  expect(reader.background).toBe(true);
  const first = reader.read('first.stp', new ArrayBuffer(8), () => undefined);
  const second = reader.read('second.stp', new ArrayBuffer(8), () => undefined);
  await expect(first).rejects.toThrow(CANCELLED);
  expect(Reflect.get(await second, 'from')).toBe('second.stp');
});

const fatalOnceWorker = `
let wedged = false;
self.onmessage = (e) => {
  const m = e.data;
  if (m.kind === 'init') { self.postMessage({ kind: 'ready' }); return; }
  if (m.name === 'crash.stp') {
    wedged = true;
    self.postMessage({ kind: 'error', message: 'wasm trap', fatal: true });
    return;
  }
  if (wedged) {
    self.postMessage({ kind: 'error', message: 'still wedged' });
    return;
  }
  self.postMessage({ kind: 'done', data: { from: m.name } });
};
`;

test('a fatal worker error terminates and restarts the worker for the next read', async () => {
  const reader = await startReader({ occt: '', worker: fatalOnceWorker, wasm: new Uint8Array(4) });
  const err = await reader.read('crash.stp', new ArrayBuffer(8), () => undefined).then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(Error);
  expect((err as Error).message).toBe('wasm trap');
  const next = await reader.read('ok.stp', new ArrayBuffer(8), () => undefined);
  expect(Reflect.get(next, 'from')).toBe('ok.stp');
});

test('falling back from a failed worker revokes its blob URL', async () => {
  const origRevoke = URL.revokeObjectURL;
  const revoked: string[] = [];
  URL.revokeObjectURL = (u: string) => { revoked.push(u); origRevoke.call(URL, u); };
  const failingWorker = `self.onmessage = () => self.postMessage({ kind: 'error', message: 'init failed', fatal: true });`;
  try {
    const err = await startReader({ occt: '', worker: failingWorker, wasm: new Uint8Array(4) }).then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect(revoked.length).toBe(1);
  } finally {
    URL.revokeObjectURL = origRevoke;
  }
});
