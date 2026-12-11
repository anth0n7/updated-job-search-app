import type { BoardProvider } from "@ardua/shared";
import type { Database } from "../db/client.ts";
import { watchedCompanies } from "../db/schema.ts";

// The Watched Companies the app starts with. Every fetch adds any that aren't there yet, and leaves
// alone any that are, inactive ones included.
const SEED: [provider: BoardProvider, board: string, companyName: string, companyDomain: string][] = [
  ["greenhouse", "gitlab", "GitLab", "gitlab.com"],
  ["greenhouse", "cloudflare", "Cloudflare", "cloudflare.com"],
  ["greenhouse", "databricks", "Databricks", "databricks.com"],
  ["greenhouse", "stripe", "Stripe", "stripe.com"],
  ["greenhouse", "figma", "Figma", "figma.com"],
  ["greenhouse", "mongodb", "MongoDB", "mongodb.com"],
  ["greenhouse", "datadog", "Datadog", "datadoghq.com"],
  ["greenhouse", "elastic", "Elastic", "elastic.co"],
  ["greenhouse", "grafanalabs", "Grafana Labs", "grafana.com"],
  ["greenhouse", "twilio", "Twilio", "twilio.com"],
  ["greenhouse", "dropbox", "Dropbox", "dropbox.com"],
  ["greenhouse", "asana", "Asana", "asana.com"],
  ["greenhouse", "duolingo", "Duolingo", "duolingo.com"],
  ["greenhouse", "wikimedia", "Wikimedia Foundation", "wikimediafoundation.org"],
  ["greenhouse", "khanacademy", "Khan Academy", "khanacademy.org"],
  ["greenhouse", "affirm", "Affirm", "affirm.com"],
  ["greenhouse", "gusto", "Gusto", "gusto.com"],
  ["greenhouse", "instacart", "Instacart", "instacart.com"],
  ["greenhouse", "oscar", "Oscar Health", "hioscar.com"],
  ["greenhouse", "toast", "Toast", "toasttab.com"],
];

export async function addSeedCompanies(db: Database): Promise<void> {
  await db
    .insert(watchedCompanies)
    .values(
      SEED.map(([provider, board, companyName, companyDomain]) => ({
        provider,
        board,
        companyName,
        companyDomain,
      })),
    )
    .onConflictDoNothing();
}
