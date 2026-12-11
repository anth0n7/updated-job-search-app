import { MAX_RESUME_BYTES, RESUME_TOO_BIG, type Resume } from "@ardua/shared";
import { useState } from "react";
import { ApiError, useAddResume } from "@/lib/api";

// What a file chooser offers for a Resume.
export const RESUME_TYPES = ".pdf,.docx,application/pdf";

// Taking in a Resume, from a file or pasted text: the Resume, or null with `error` set to what to say.
export function useResumeIntake() {
  const add = useAddResume();
  const [error, setError] = useState<string | null>(null);
  const take = async (from: File | string): Promise<Resume | null> => {
    setError(null);
    if (from instanceof File && from.size > MAX_RESUME_BYTES) {
      setError(RESUME_TOO_BIG);
      return null;
    }
    try {
      return await add.mutateAsync(from);
    } catch (err) {
      const said = err instanceof ApiError ? err.serverMessage : null;
      setError(said ?? "We couldn't add your Resume. Check your connection and try again.");
      return null;
    }
  };
  return { take, error, isPending: add.isPending };
}
