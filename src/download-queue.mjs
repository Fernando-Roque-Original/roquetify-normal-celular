// One full-file transfer at a time, independent of browser or native storage.
// No count/size quota and no eviction. Failure never blocks later tasks.
export function createDownloadQueue() {
  let tail = Promise.resolve();
  const tasks = new Map();
  return {
    add(key, task) {
      if (tasks.has(key)) return tasks.get(key);
      const result = tail.then(task);
      tasks.set(key, result);
      const cleanup = () => tasks.delete(key);
      tail = result.then(cleanup, cleanup);
      return result;
    },
    get size() { return tasks.size; }
  };
}
