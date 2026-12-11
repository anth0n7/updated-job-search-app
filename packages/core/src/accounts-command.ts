import { addInvite, listInvites, removeInvite, setAiLimit, setDisabled } from "./accounts.ts";
import { AI_LIMITS_MICRO_USD } from "./ai-gateway.ts";
import type { Database } from "./db/client.ts";
import { listAddedCompanies, removeWatchedCompany } from "./fetching/add-company.ts";

const USAGE =
  "Usage: npm run accounts -- invite|uninvite|disable|enable|owner <email>, or: ai-limit <email> <dollars>, or: remove-company <provider>/<board>, or: invites, or: companies";

// Runs one of `npm run accounts`'s commands (accounts-cli.ts), printing what it did. Returns an error
// message, or null when it worked.
export async function runAccountsCommand(
  db: Database,
  [command, email, amount]: string[],
  print: (line: string) => void,
): Promise<string | null> {
  if (command === "invites") {
    for (const i of await listInvites(db)) {
      print(`${i.email}  ${i.usedAt ? `used ${i.usedAt.toISOString().slice(0, 10)}` : "not used"}`);
    }
    return null;
  }
  if (command === "companies") {
    for (const c of await listAddedCompanies(db)) {
      print(`${c.provider}/${c.board}  ${c.companyName}  added by ${c.addedBy ?? "a deleted account"}`);
    }
    return null;
  }
  if (!email) return USAGE;
  switch (command) {
    case "invite":
      await addInvite(db, email, new Date());
      print(`Invited ${email}`);
      return null;
    case "uninvite":
      return (await removeInvite(db, email)) ? null : `${email} isn't invited`;
    case "disable":
    case "enable":
      if (!(await setDisabled(db, email, command === "disable"))) return `No account for ${email}`;
      print(`${command === "disable" ? "Disabled" : "Enabled"} ${email}`);
      return null;
    case "owner":
      if (!(await setAiLimit(db, email, AI_LIMITS_MICRO_USD.owner, { isOwner: true }))) {
        return `No account for ${email}`;
      }
      print(`${email} is an owner, with the owner's AI limit`);
      return null;
    case "remove-company": {
      const closed = await removeWatchedCompany(db, email, new Date());
      if (closed === null) return `${email} isn't a Watched Company`;
      print(`No longer watching ${email}: ${closed} Job Listings closed`);
      return null;
    }
    case "ai-limit": {
      const limit = Math.round(Number(amount || NaN) * 1_000_000);
      const most = AI_LIMITS_MICRO_USD.wholeApp;
      if (!(limit >= 0 && limit <= most)) return `Give a limit from 0 to ${most / 1_000_000} dollars`;
      if (!(await setAiLimit(db, email, limit))) return `No account for ${email}`;
      print(`${email} can use $${limit / 1_000_000} of AI a month`);
      return null;
    }
    default:
      return USAGE;
  }
}
