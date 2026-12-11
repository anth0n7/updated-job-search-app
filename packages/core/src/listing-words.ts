import { sql, type SQL, type SQLWrapper } from "drizzle-orm";

// Every word a Job Listing says, for finding it by them. The database function is in migration 0019.
// A word is letters and digits, with any + or # after them: "C++ and Node.js" says c++, and, node, js.
export const listingWords = (title: SQLWrapper, companyName: SQLWrapper, description: SQLWrapper): SQL =>
  sql`job_listing_words(${title}, ${companyName}, ${description})`;
