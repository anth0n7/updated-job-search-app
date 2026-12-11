import type { ResumeFiles } from "../resume-files.ts";

export interface FakeResumeFiles extends ResumeFiles {
  // What is stored, by path.
  stored: Map<string, Buffer>;
}

export function createFakeResumeFiles(): FakeResumeFiles {
  const stored = new Map<string, Buffer>();
  return {
    stored,
    put: async (path, bytes) => void stored.set(path, Buffer.from(bytes)),
    get: async (path) => stored.get(path) ?? null,
    delete: async (path) => void stored.delete(path),
  };
}
