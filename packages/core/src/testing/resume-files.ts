import type { ResumeFiles } from "../resume-files.ts";

export interface FakeResumeFiles extends ResumeFiles {
  // What is stored, by path.
  stored: Map<string, Buffer>;
  // Makes every delete fail, or work again.
  failDeletes(fail: boolean): void;
}

export function createFakeResumeFiles(): FakeResumeFiles {
  const stored = new Map<string, Buffer>();
  let failing = false;
  return {
    stored,
    failDeletes: (fail) => void (failing = fail),
    put: async (path, bytes) => void stored.set(path, Buffer.from(bytes)),
    get: async (path) => stored.get(path) ?? null,
    delete: async (path) => {
      if (failing) throw new Error("The fake file store is down");
      stored.delete(path);
    },
  };
}
