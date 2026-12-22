import { and, isNotNull, ne } from "drizzle-orm";
import { applications } from "./db/schema.ts";

// Whether an Application shows its own copies, in a query. At Saved it may have ones set aside
// (frozen-applications.ts).
export const isFrozen = and(isNotNull(applications.frozenAt), ne(applications.stage, "saved"))!;
