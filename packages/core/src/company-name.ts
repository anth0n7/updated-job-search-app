import { sql, type SQL, type SQLWrapper } from "drizzle-orm";

// A company's name as names are compared: "Café Robotics, Inc." and "CAFE ROBOTICS" are both
// "cafe robotics". Ignores capitals, accents, punctuation, and a legal ending. This is the one rule
// for whether two names are the same company. It builds Postgres SQL, so the database can keep
// normalized columns in step itself (jobListings.normalizedCompanyName): compare those columns
// with each other, or with normalizedCompanyName("Any Name").
// Changing the rule needs a migration that regenerates those columns.
export function normalizedCompanyName(name: string | SQLWrapper): SQL<string> {
  // NFKD splits an accented letter into the letter and its accent, which is then dropped, along
  // with periods and apostrophes: "L.L.C." is "llc", "Macy's" is "macys".
  const letters = sql`regexp_replace(lower(normalize(${name}::text, NFKD)), '[\\u0300-\\u036f.''’]', '', 'g')`;
  const words = sql`btrim(regexp_replace(replace(${letters}, '&', ' and '), '[[:space:][:punct:]]+', ' ', 'g'))`;
  const endings = "inc|incorporated|llc|ltd|limited|corp|corporation|co|company|plc|llp|lp|gmbh";
  const bare = sql`regexp_replace(${words}, ${sql.raw(`'( (${endings}))+$'`)}, '')`;
  // A name of nothing but punctuation stays itself, rather than matching every other such name.
  return sql<string>`coalesce(nullif(${bare}, ''), lower(btrim(${name}::text)))`;
}
