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
import { addInvite, listInvites, removeInvite, setAiLimit, setDisabled } from "./accounts.ts";
import { AI_LIMITS_MICRO_USD } from "./ai-gateway.ts";
import { listAddedCompanies, removeWatchedCompany } from "./fetching/add-company.ts";
import { connectDatabase } from "./db/client.ts";
import { loadLocalEnv, requireEnv } from "./env.ts";

const USAGE =
  "Usage: npm run accounts -- invite|uninvite|disable|enable|owner <email>, or: ai-limit <email> <dollars>, or: remove-company <provider>/<board>, or: invites, or: companies";

loadLocalEnv();
const [command, email, amount] = process.argv.slice(2);
const { db, close } = connectDatabase(requireEnv("DATABASE_URL"));

// Runs the command. Returns an error message, or null when it worked.
async function main(): Promise<string | null> {
  if (command === "invites") {
    for (const i of await listInvites(db)) {
      console.log(`${i.email}  ${i.usedAt ? `used ${i.usedAt.toISOString().slice(0, 10)}` : "not used"}`);
    }
    return null;
  }
  if (command === "companies") {
    for (const c of await listAddedCompanies(db)) {
      console.log(`${c.provider}/${c.board}  ${c.companyName}  added by ${c.addedBy ?? "a deleted account"}`);
    }
    return null;
  }
  if (!email) return USAGE;
  switch (command) {
    case "invite":
      await addInvite(db, email, new Date());
      console.log(`Invited ${email}`);
      return null;
    case "uninvite":
      return (await removeInvite(db, email)) ? null : `${email} isn't invited`;
    case "disable":
    case "enable":
      if (!(await setDisabled(db, email, command === "disable"))) return `No account for ${email}`;
      console.log(`${command === "disable" ? "Disabled" : "Enabled"} ${email}`);
      return null;
    case "owner":
      if (!(await setAiLimit(db, email, AI_LIMITS_MICRO_USD.owner, { isOwner: true }))) {
        return `No account for ${email}`;
      }
      console.log(`${email} is an owner, with the owner's AI limit`);
      return null;
    case "remove-company": {
      const closed = await removeWatchedCompany(db, email, new Date());
      if (closed === null) return `${email} isn't a Watched Company`;
      console.log(`No longer watching ${email}: ${closed} Job Listings closed`);
      return null;
    }
    case "ai-limit": {
      const limit = Math.round(Number(amount || NaN) * 1_000_000);
      const most = AI_LIMITS_MICRO_USD.wholeApp;
      if (!(limit >= 0 && limit <= most)) return `Give a limit from 0 to ${most / 1_000_000} dollars`;
      if (!(await setAiLimit(db, email, limit))) return `No account for ${email}`;
      console.log(`${email} can use $${limit / 1_000_000} of AI a month`);
      return null;
    }
    default:
      return USAGE;
  }
}

try {
  const error = await main();
  if (error) {
    console.error(error);
    process.exitCode = 1;
  }
} finally {
  await close();
}
