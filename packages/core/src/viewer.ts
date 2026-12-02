import type { AccountKind } from "@ardua/shared";

// The signed-in account a request acts for. Every personal query is scoped to it.
export interface Viewer {
  userId: string;
  name: string;
  kind: AccountKind;
  // When a Demo Account expires; null for real Users.
  expiresAt: Date | null;
  createdAt: Date;
}
