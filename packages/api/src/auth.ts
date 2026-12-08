import {
  DEMO_LIFETIME_MS,
  DEMO_USER_NAME,
  isDisabled,
  isInvited,
  markInviteUsed,
  type Clock,
  type Database,
  type Viewer,
} from "@ardua/core";
import type { AccountKind, SignInError } from "@ardua/shared";
import { accounts, sessions, users, verifications } from "@ardua/core/schema";
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { fromNodeHeaders } from "better-auth/node";
import { anonymous } from "better-auth/plugins/anonymous";
import type { IncomingHttpHeaders } from "node:http";

export const SESSION_COOKIE_NAME = "better-auth.session_token";
const DAY_S = 24 * 60 * 60;

// A Google OAuth client (Google Cloud console). Null turns Google sign-in off, as on
// pull-request previews.
export interface GoogleClient {
  clientId: string;
  clientSecret: string;
}

// Google sign-in's client from the environment, or null when it's not set. Pull-request
// previews never offer Google sign-in, whatever their environment holds (#14).
export function googleFromEnv(env: NodeJS.ProcessEnv = process.env): GoogleClient | null {
  if (env.VERCEL_ENV === "preview") return null;
  const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret } = env;
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export interface AuthDeps {
  db: Database;
  clock: Clock;
  secret: string;
  google: GoogleClient | null;
}

// Why a sign-in was refused, as the API reports it to the browser.
export const INVITE_ONLY: SignInError = "invite_only";
export const ACCOUNT_DISABLED: SignInError = "account_disabled";

// Better Auth owns sessions, Google sign-in, and the anonymous users behind Demo Accounts.
// Only its Google callback is mounted (app.ts): Demo Accounts are created through POST /api/demo,
// which also copies the sample data, and Google sign-in starts at POST /api/sign-in/google.
export function createAuth({ db, clock, secret, google }: AuthDeps) {
  return betterAuth({
    secret,
    socialProviders: google ? { google: { ...google, prompt: "select_account" } } : {},
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: { users, sessions, accounts, verifications },
      usePlural: true,
    }),
    // 30 days, renewed for another 30 by any request a day or more after the last renewal.
    session: { expiresIn: 30 * DAY_S, updateAge: DAY_S },
    user: {
      additionalFields: {
        kind: { type: "string", input: false, defaultValue: "real" },
        disabled: { type: "boolean", input: false, defaultValue: false },
        expiresAt: { type: "date", required: false, input: false },
      },
    },
    databaseHooks: {
      session: {
        create: {
          // Every sign-in makes a session, so this is where a disabled account is stopped.
          before: async (session) => {
            if (await isDisabled(db, session.userId)) {
              throw new APIError("FORBIDDEN", {
                code: ACCOUNT_DISABLED,
                message: "This account is disabled",
              });
            }
            return { data: session };
          },
        },
      },
      user: {
        create: {
          // Anonymous users are Demo Accounts: mark them before they're written.
          before: async (user) => {
            if (!(user as { isAnonymous?: boolean }).isAnonymous) {
              // A real account: only for an invited address that Google has verified. Existing
              // accounts never get here, so removing an invite doesn't lock anyone out.
              if (!user.emailVerified || !(await isInvited(db, user.email))) {
                // The callback route shows the address back to the visitor (app.ts).
                throw new APIError("FORBIDDEN", { code: INVITE_ONLY, message: user.email });
              }
              return { data: user };
            }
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
          after: async (user) => {
            if (!(user as { isAnonymous?: boolean }).isAnonymous) {
              await markInviteUsed(db, user.email, clock.now());
            }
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

export type Authentication = (
  { viewer: Viewer; refusal?: never } | { viewer?: never; refusal: "signed_out" | "demo_expired" }
) & {
  // Cookies to send back: a renewed session cookie, when the session was renewed.
  setCookies: string[];
};

// Who a request acts for. An expired Demo Account counts as refused, whatever its session says:
// Better Auth's session outlives the demo, and the hourly job deletes the account later.
export async function authenticate(
  auth: Auth,
  headers: IncomingHttpHeaders,
  now: Date,
): Promise<Authentication> {
  const { viewer, setCookies } = await getViewer(auth, headers);
  if (!viewer) return { refusal: "signed_out", setCookies };
  if (viewer.kind === "demo" && (!viewer.expiresAt || viewer.expiresAt <= now))
    return { refusal: "demo_expired", setCookies };
  return { viewer, setCookies };
}

// The account behind a request's session, or null. Doesn't check Demo Account expiry: use authenticate.
async function getViewer(
  auth: Auth,
  headers: IncomingHttpHeaders,
): Promise<{ viewer: Viewer | null; setCookies: string[] }> {
  const { headers: responseHeaders, response: result } = await auth.api.getSession({
    headers: fromNodeHeaders(headers),
    returnHeaders: true,
  });
  const setCookies = responseHeaders.getSetCookie();
  if (!result) return { viewer: null, setCookies };
  const user = result.user as typeof result.user & {
    kind: AccountKind;
    expiresAt?: Date | null;
    disabled: boolean;
  };
  // Disabling deletes the account's sessions; this also covers one disabled some other way.
  if (user.disabled) return { viewer: null, setCookies };
  return {
    viewer: {
      userId: user.id,
      name: user.name,
      kind: user.kind,
      expiresAt: user.expiresAt ?? null,
      createdAt: new Date(user.createdAt),
    },
    setCookies,
  };
}
