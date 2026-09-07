type Job = {
  key: string;
  controller: AbortController;
  consumers: number;
  started: boolean;
  promise: Promise<ArrayBuffer>;
  resolve: (data: ArrayBuffer) => void;
  reject: (error: unknown) => void;
  produce: (signal: AbortSignal) => Promise<ArrayBuffer>;
};
const aborted = () =>
  new DOMException('Tile no longer requested', 'AbortError');
/** A bounded, shared job queue. Cancellation releases a subscriber; the last
 * subscriber cancels the actual job. Buffers are copied before transfer. */
export class TileStore {
  private cache = new Map<string, ArrayBuffer>();
  private pending = new Map<string, Job>();
  private queue: Job[] = [];
  private active = 0;
  private bytes = 0;
  private budget: number;
  private concurrency: number;
  constructor(budget = 32 * 1024 * 1024, concurrency = 4) {
    this.budget = budget;
    this.concurrency = concurrency;
  }
  get(
    key: string,
    produce: (signal: AbortSignal) => Promise<ArrayBuffer>,
    signal?: AbortSignal,
  ): Promise<ArrayBuffer> {
    if (signal?.aborted) return Promise.reject(aborted());
    const cached = this.cache.get(key);
    if (cached) {
      this.cache.delete(key);
      this.cache.set(key, cached);
      return Promise.resolve(cached.slice(0));
    }
    let job = this.pending.get(key);
    if (!job) {
      let resolve!: Job['resolve'], reject!: Job['reject'];
      const promise = new Promise<ArrayBuffer>((yes, no) => {
        resolve = yes;
        reject = no;
      });
      job = {
        key,
        controller: new AbortController(),
        consumers: 0,
        started: false,
        promise,
        resolve,
        reject,
        produce,
      };
      this.pending.set(key, job);
      this.queue.push(job);
    }
    const current = job;
    current.consumers++;
    const result = new Promise<ArrayBuffer>((resolve, reject) => {
      let done = false;
      const release = () => {
        signal?.removeEventListener('abort', cancel);
        current.consumers--;
      };
      const cancel = () => {
        if (done) return;
        done = true;
        release();
        reject(aborted());
        if (current.consumers === 0) {
          current.controller.abort();
          if (this.pending.get(key) === current) this.pending.delete(key);
          if (!current.started) {
            this.queue = this.queue.filter((j) => j !== current);
            current.reject(aborted());
          }
        }
      };
      signal?.addEventListener('abort', cancel, { once: true });
      current.promise.then(
        (data) => {
          if (done) return;
          done = true;
          release();
          resolve(data.slice(0));
        },
        (error) => {
          if (done) return;
          done = true;
          release();
          reject(error);
        },
      );
    });
    this.pump();
    return result;
  }
  private pump() {
    while (this.active < this.concurrency && this.queue.length) {
      const job = this.queue.shift()!;
      job.started = true;
      this.active++;
      Promise.resolve()
        .then(() => {
          if (job.controller.signal.aborted) throw aborted();
          return job.produce(job.controller.signal);
        })
        .then((data) => {
          if (job.controller.signal.aborted) {
            job.reject(aborted());
            return;
          }
          this.cache.set(job.key, data);
          this.bytes += data.byteLength;
          while (this.bytes > this.budget && this.cache.size) {
            const key = this.cache.keys().next().value!;
            this.bytes -= this.cache.get(key)!.byteLength;
            this.cache.delete(key);
          }
          job.resolve(data);
        }, job.reject)
        .finally(() => {
          this.active--;
          if (this.pending.get(job.key) === job) this.pending.delete(job.key);
          this.pump();
        });
    }
  }
  clear() {
    for (const job of this.pending.values()) {
      job.controller.abort();
      if (!job.started) job.reject(aborted());
    }
    this.queue = [];
    this.pending.clear();
    this.cache.clear();
    this.bytes = 0;
  }
}
