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
