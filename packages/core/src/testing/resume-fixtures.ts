import { readFileSync } from "node:fs";

export { FICTIONAL_RESUMES, NOT_A_RESUME, SCANNED_RESUME } from "../fixtures/resumes/resumes.ts";

// One of the fictional Resume files.
export function readFixture(file: string): Buffer {
  return readFileSync(new URL(`../fixtures/resumes/${file}`, import.meta.url));
}
