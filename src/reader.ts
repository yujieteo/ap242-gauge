import { readModel } from './model.ts';
import type { ModelData } from './model.ts';
import { startOcct } from './occt.ts';

export type ToWorker =
  | { readonly kind: 'init'; readonly wasm: ArrayBuffer }
  | { readonly kind: 'read'; readonly name: string; readonly file: ArrayBuffer };
export type FromWorker =
  | { readonly kind: 'ready' }
  | { readonly kind: 'stage'; readonly text: string }
  | { readonly kind: 'done'; readonly data: ModelData }
  | { readonly kind: 'error'; readonly message: string; readonly fatal?: boolean };

type Sources = { readonly occt: string; readonly worker: string; readonly wasm: Uint8Array };
type Reader = {
  readonly ready: Promise<void>;
  readonly background: boolean;
  read(name: string, file: ArrayBuffer, stage: (text: string) => void): Promise<ModelData>;
  cancel(): void;
};

type Job = { readonly stage: (text: string) => void; readonly resolve: (d: ModelData) => void; readonly reject: (e: Error) => void };

export const CANCELLED = 'cancelled';

type WorkerCallbacks = {
  onStage(text: string): void;
  onDone(data: ModelData): void;
  onError(error: Error, fatal: boolean): void;
};

function spawnWorker(url: string, wasmBytes: Uint8Array, callbacks: WorkerCallbacks): { worker: Worker; ready: Promise<void> } {
  const worker = new Worker(url);
  let readyOk = false;
  const ready = new Promise<void>((resolve, reject) => {
    const fail = (error: Error, fatal: boolean): void => {
      if (fatal) worker.terminate();
      reject(error);
      callbacks.onError(error, fatal);
    };
    worker.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data;
      switch (m.kind) {
        case 'ready': readyOk = true; resolve(); return;
        case 'stage': callbacks.onStage(m.text); return;
        case 'done': callbacks.onDone(m.data); return;
        case 'error': fail(new Error(m.message), !readyOk || Boolean(m.fatal)); return;
      }
    };
    worker.onerror = (e) => fail(new Error(e.message || 'the reader worker failed'), true);
  });
  ready.catch(() => undefined);
  const wasm = wasmBytes.slice().buffer;
  const init: ToWorker = { kind: 'init', wasm };
  worker.postMessage(init, [wasm]);
  return { worker, ready };
}

function workerReader(src: Sources): Reader & { dispose(): void } {
  const url = URL.createObjectURL(new Blob([src.occt, '\n', src.worker], { type: 'text/javascript' }));
  let worker: Worker, ready: Promise<void>, job: Job | null = null, failed = false;
  const callbacks: WorkerCallbacks = {
    onStage(text) { job?.stage(text); },
    onDone(data) { job?.resolve(data); job = null; },
    onError(error, fatal) {
      if (fatal) failed = true;
      job?.reject(error);
      job = null;
    },
  };
  const start = (): void => {
    failed = false;
    ({ worker, ready } = spawnWorker(url, src.wasm, callbacks));
  };
  const cancel = (): void => {
    if (!job) return;
    worker.terminate();
    job.reject(new Error(CANCELLED));
    job = null;
    start();
  };
  try {
    start();
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
  return {
    get ready() { return ready; },
    background: true,
    read(name, file, stage) {
      cancel();
      if (failed) start();
      return new Promise<ModelData>((resolve, reject) => {
        const mine: Job = { stage, resolve, reject };
        job = mine;
        ready.then(() => {
          if (job !== mine) return;
          const message: ToWorker = { kind: 'read', name, file };
          worker.postMessage(message, [file]);
        }, (e: unknown) => {
          if (job !== mine) return;
          job = null;
          reject(e instanceof Error ? e : new Error(String(e)));
        });
      });
    },
    cancel,
    dispose() {
      worker.terminate();
      URL.revokeObjectURL(url);
    },
  };
}

function pageReader(src: Sources): Reader {
  const script = document.createElement('script');
  script.text = src.occt;
  document.head.append(script);
  const occt = startOcct(Reflect.get(window, 'occtimportjs'), [{ wasmBinary: src.wasm }]);
  return {
    ready: occt.then(() => undefined),
    background: false,
    async read(name, file, stage) {
      const reader = await occt;
      stage('Reading ' + name);
      await new Promise((resolve) => setTimeout(resolve, 30));
      const out = readModel(reader, new Uint8Array(file), name, () => undefined);
      if (!out.ok) throw new Error(out.message);
      return out.data;
    },
    cancel() { return; },
  };
}

export async function startReader(src: Sources): Promise<Reader> {
  let bg: (Reader & { dispose(): void }) | null = null;
  try {
    bg = workerReader(src);
    await bg.ready;
    return bg;
  } catch {
    bg?.dispose();
    const reader = pageReader(src);
    await reader.ready;
    return reader;
  }
}
