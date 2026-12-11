import { z } from "zod";

export const accountKinds = ["real", "demo"] as const;
export type AccountKind = (typeof accountKinds)[number];

export const viewerResponse = z.object({
  viewer: z
    .object({
      name: z.string(),
      kind: z.enum(accountKinds),
      // When a Demo Account expires; null for real Users.
      expiresAt: z.iso.datetime().nullable(),
      // False until setup is finished; the app opens setup until then.
      hasProfile: z.boolean(),
    })
    .nullable(),
  // Whether to offer Sign in with Google. Off on pull-request previews.
  signInWithGoogle: z.boolean(),
});
export type ViewerResponse = z.infer<typeof viewerResponse>;

export const startDemoResponse = z.object({
  resumed: z.boolean(),
  expiresAt: z.iso.datetime(),
});
export type StartDemoResponse = z.infer<typeof startDemoResponse>;

// Live Matches each Demo Account may run. Reset demo doesn't refill them.
export const LIVE_MATCHES_PER_DEMO = 5;

// Live Matches per client address per day, across its Demo Accounts.
export const LIVE_MATCHES_PER_ADDRESS_PER_DAY = 10;

export const demoStatusResponse = z.object({
  expiresAt: z.iso.datetime(),
  liveMatchesLeft: z.number().int(),
  liveMatchesPerDemo: z.number().int(),
});
export type DemoStatusResponse = z.infer<typeof demoStatusResponse>;

// GET /api/ai-usage: this calendar month's AI spending (UTC), in millionths of a dollar.
export const aiUsageResponse = z.object({
  usedMicroUsd: z.number().int(),
  limitMicroUsd: z.number().int(),
  resetsAt: z.iso.datetime(),
});
export type AiUsageResponse = z.infer<typeof aiUsageResponse>;

// Why a Google sign-in was refused. The API sends the browser back to the landing page with
// `#sign-in-error=<reason>` (and `&email=<address>` for invite_only), which never reaches a server log.
export const signInErrors = ["invite_only", "account_disabled", "failed"] as const;
export type SignInError = (typeof signInErrors)[number];

// DELETE /api/account
export const deleteAccountResponse = z.object({ deleted: z.literal(true) });
export type DeleteAccountResponse = z.infer<typeof deleteAccountResponse>;

// POST /api/sign-out
export const signOutResponse = z.object({ signedOut: z.literal(true) });
export type SignOutResponse = z.infer<typeof signOutResponse>;
