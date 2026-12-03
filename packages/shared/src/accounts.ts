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
    })
    .nullable(),
});
export type ViewerResponse = z.infer<typeof viewerResponse>;

export const startDemoResponse = z.object({
  resumed: z.boolean(),
  expiresAt: z.iso.datetime(),
});
export type StartDemoResponse = z.infer<typeof startDemoResponse>;

// Live Matches each Demo Account may run. Reset demo doesn't refill them.
export const LIVE_MATCHES_PER_DEMO = 5;

export const demoStatusResponse = z.object({
  expiresAt: z.iso.datetime(),
  liveMatchesLeft: z.number().int(),
  liveMatchesPerDemo: z.number().int(),
});
export type DemoStatusResponse = z.infer<typeof demoStatusResponse>;
