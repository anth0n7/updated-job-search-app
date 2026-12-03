import { DEMO_LIFETIME_MS, DEMO_USER_NAME, type Clock, type Database, type Viewer } from "@ardua/core";
import type { AccountKind } from "@ardua/shared";
import { accounts, sessions, users, verifications } from "@ardua/core/schema";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { fromNodeHeaders } from "better-auth/node";
import { anonymous } from "better-auth/plugins/anonymous";
import type { IncomingHttpHeaders } from "node:http";

export const SESSION_COOKIE_NAME = "better-auth.session_token";
const THIRTY_DAYS_S = 30 * 24 * 60 * 60;

export interface AuthDeps {
  db: Database;
  clock: Clock;
  secret: string;
}

// Better Auth owns sessions and the anonymous users behind Demo Accounts.
// Its HTTP handler is not mounted yet: Demo Accounts are only created through
// POST /api/demo, which also copies the sample data.
export function createAuth({ db, clock, secret }: AuthDeps) {
  return betterAuth({
    secret,
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: { users, sessions, accounts, verifications },
      usePlural: true,
    }),
    session: { expiresIn: THIRTY_DAYS_S },
    user: {
      additionalFields: {
        kind: { type: "string", input: false, defaultValue: "real" },
        expiresAt: { type: "date", required: false, input: false },
      },
    },
    databaseHooks: {
      user: {
        create: {
          // Anonymous users are Demo Accounts: mark them before they're written.
          before: async (user) => {
            if (!(user as { isAnonymous?: boolean }).isAnonymous) return { data: user };
            // Dated by our clock, like the sample data copied into it.
            const now = clock.now();
            return {
              data: {
                ...user,
                kind: "demo",
                createdAt: now,
                updatedAt: now,
                expiresAt: new Date(now.getTime() + DEMO_LIFETIME_MS),
              },
            };
          },
        },
      },
    },
    plugins: [anonymous({ generateName: () => DEMO_USER_NAME })],
    advanced: { ipAddress: { disableIpTracking: true } },
    telemetry: { enabled: false },
  });
}

export type Auth = ReturnType<typeof createAuth>;

export type Authentication =
  { viewer: Viewer; refusal?: never } | { viewer?: never; refusal: "signed_out" | "demo_expired" };

// Who a request acts for. An expired Demo Account counts as refused, whatever its session says:
// Better Auth's session outlives the demo, and the hourly job deletes the account later.
export async function authenticate(
  auth: Auth,
  headers: IncomingHttpHeaders,
  now: Date,
): Promise<Authentication> {
  const viewer = await getViewer(auth, headers);
  if (!viewer) return { refusal: "signed_out" };
  if (viewer.kind === "demo" && (!viewer.expiresAt || viewer.expiresAt <= now))
    return { refusal: "demo_expired" };
  return { viewer };
}

// The account behind a request's session, or null. Doesn't check Demo Account expiry: use authenticate.
async function getViewer(auth: Auth, headers: IncomingHttpHeaders): Promise<Viewer | null> {
  const result = await auth.api.getSession({ headers: fromNodeHeaders(headers) });
  if (!result) return null;
  const user = result.user as typeof result.user & { kind: AccountKind; expiresAt?: Date | null };
  return {
    userId: user.id,
    name: user.name,
    kind: user.kind,
    expiresAt: user.expiresAt ?? null,
    createdAt: new Date(user.createdAt),
  };
}
