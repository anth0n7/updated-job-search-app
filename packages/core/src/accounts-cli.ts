// The owner's account tools, run against DATABASE_URL (.env, so the development database;
// set DATABASE_URL to production's to act there). Prints for a person, not a log.
//
//   npm run accounts -- invite <email>      let this Google address create an account
//   npm run accounts -- uninvite <email>    take an invite back (an account it made stays)
//   npm run accounts -- invites             list invites and whether each was used
//   npm run accounts -- disable <email>     end the account's sessions and block sign-in
//   npm run accounts -- enable <email>      let a disabled account sign in again
//   npm run accounts -- ai-limit <email> <dollars>   set the account's monthly AI limit
//   npm run accounts -- companies           list Watched Companies Users added
//   npm run accounts -- remove-company <provider>/<board>   stop watching one, for everyone
//   npm run accounts -- owner <email>       make it the owner's, with the owner's AI limit
import { runAccountsCommand } from "./accounts-command.ts";
import { connectDatabase } from "./db/client.ts";
import { loadLocalEnv, requireEnv } from "./env.ts";

loadLocalEnv();
const { db, close } = connectDatabase(requireEnv("DATABASE_URL"));

try {
  const error = await runAccountsCommand(db, process.argv.slice(2), (line) => console.log(line));
  if (error) {
    console.error(error);
    process.exitCode = 1;
  }
} finally {
  await close();
}
