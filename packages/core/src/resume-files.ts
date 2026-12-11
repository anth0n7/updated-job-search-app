import { BlobNotFoundError, del, get, put } from "@vercel/blob";

// Where uploaded Resume files are kept: a private Vercel Blob store, or a fake in tests. Nothing here
// knows whose file is whose, so callers check that first.
export interface ResumeFiles {
  put(path: string, bytes: Buffer, contentType: string): Promise<void>;
  // Null when there is no such file.
  get(path: string): Promise<Buffer | null>;
  delete(path: string): Promise<void>;
}

// The store for the token in the environment, or null without one: uploading a file is then refused.
export function resumeFilesFromEnv(): ResumeFiles | null {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  return token ? vercelBlob(token) : null;
}

function vercelBlob(token: string): ResumeFiles {
  const access = "private";
  return {
    put: async (path, bytes, contentType) => {
      await put(path, bytes, { access, contentType, token });
    },
    get: async (path) => {
      const found = await get(path, { access, token });
      if (!found?.stream) return null;
      return Buffer.from(await new Response(found.stream).arrayBuffer());
    },
    delete: async (path) => {
      try {
        await del(path, { token });
      } catch (err) {
        if (!(err instanceof BlobNotFoundError)) throw err;
      }
    },
  };
}
