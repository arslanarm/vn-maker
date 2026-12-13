type Loader = (path: string) => Promise<string | null>;

export interface PreviewCache {
  get(path: string): Promise<string | null>;
  invalidate(path: string): void;
  clear(): void;
}

export function createPreviewCache(loader: Loader, limit = 4): PreviewCache {
  const pending = new Map<string, Promise<string | null>>();
  const resolved = new Map<string, string | null>();
  const queue: { path: string; resolve: (url: string | null) => void }[] = [];
  let active = 0;

  function run() {
    while (active < limit && queue.length > 0) {
      const job = queue.shift()!;
      active += 1;
      loader(job.path)
        .then((url) => {
          resolved.set(job.path, url);
          job.resolve(url);
        })
        .catch(() => {
          pending.delete(job.path);
          job.resolve(null);
        })
        .finally(() => {
          active -= 1;
          run();
        });
    }
  }

  function get(path: string) {
    const existing = pending.get(path);
    if (existing) return existing;
    const promise = new Promise<string | null>((resolve) => {
      queue.push({ path, resolve });
    });
    pending.set(path, promise);
    run();
    return promise;
  }

  function invalidate(path: string) {
    pending.delete(path);
    const url = resolved.get(path);
    if (url?.startsWith("blob:")) URL.revokeObjectURL(url);
    resolved.delete(path);
  }

  return {
    get,
    invalidate,
    clear() {
      for (const path of [...pending.keys()]) invalidate(path);
    },
  };
}

