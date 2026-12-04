import { removeOwned } from "./opfsCache.mjs";
const prefix = "nuvio-remux-staging-";
export async function holdStaging(id) {
  const locks = globalThis.navigator?.locks;
  if (!locks?.request) return { release() {}, finished: () => Promise.resolve() };
  return new Promise((resolve, reject) => {
    let release;
    const held = new Promise((r) => (release = r));
    const finished = locks.request(prefix + id, { ifAvailable: true }, async (lock) => {
      if (!lock) throw Error("staging-in-use");
      resolve({ release, finished: () => finished });
      await held;
    });
    finished.catch(reject);
  });
}
let orphanSweep;
export function cleanOrphanStaging({ storage, locks } = globalThis.navigator ?? {}) {
  if (!storage?.getDirectory || !locks?.request) return;
  orphanSweep ??= sweepOrphans(storage, locks).finally(() => {
    orphanSweep = undefined;
  });
  return orphanSweep;
}

async function sweepOrphans(storage, locks) {
  let skipped = 0;
  let firstError;
  try {
    const root = await storage.getDirectory();
    const dir = await root.getDirectoryHandle("nuvio-remux-staging");
    for await (const name of dir.keys()) {
      if (!/^[a-z0-9-]{1,80}$/.test(name)) continue;
      try {
        await locks.request(prefix + name, { ifAvailable: true }, async (lock) => {
          if (lock) await removeOwned(dir, name);
        });
      } catch (error) {
        firstError ??= error;
        skipped++;
      }
    }
  } catch (error) {
    if (error?.name !== "NotFoundError") firstError ??= error;
  }
  if (firstError)
    console.warn("[ClientRemux] staging cleanup incomplete", {
      error: /^[A-Za-z]{1,40}$/.test(firstError.name) ? firstError.name : "Error",
      skipped
    });
}
