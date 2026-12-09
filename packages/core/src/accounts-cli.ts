// The owner's account tools, run against DATABASE_URL (.env, so the development database;
// set DATABASE_URL to production's to act there). Prints for a person, not a log.
//
//   npm run accounts -- invite <email>      let this Google address create an account
//   npm run accounts -- uninvite <email>    take an invite back (an account it made stays)
//   npm run accounts -- invites             list invites and whether each was used
//   npm run accounts -- disable <email>     end the account's sessions and block sign-in
//   npm run accounts -- enable <email>      let a disabled account sign in again
import { addInvite, listInvites, removeInvite, setDisabled } from "./accounts.ts";
import { connectDatabase } from "./db/client.ts";
import { loadLocalEnv, requireEnv } from "./env.ts";

const USAGE = "Usage: npm run accounts -- invite|uninvite|disable|enable <email>, or: invites";

loadLocalEnv();
const [command, email] = process.argv.slice(2);
const { db, close } = connectDatabase(requireEnv("DATABASE_URL"));

// Runs the command. Returns an error message, or null when it worked.
async function main(): Promise<string | null> {
  if (command === "invites") {
    for (const i of await listInvites(db)) {
      console.log(`${i.email}  ${i.usedAt ? `used ${i.usedAt.toISOString().slice(0, 10)}` : "not used"}`);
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
