import { signInErrors, type SignInError } from "@ardua/shared";
import { createContext, useContext } from "react";

export interface SignInRefusal {
  reason: SignInError;
  // The address Google signed in with, for invite_only.
  email: string | null;
}

// After a refused Google sign-in, the API sends the browser to `/#sign-in-error=<reason>`
// (packages/api/src/app.ts). Reads that once and takes it out of the address bar, so the email
// doesn't linger in the browser's history.
export function takeSignInRefusal(): SignInRefusal | null {
  const params = new URLSearchParams(window.location.hash.slice(1));
  const reason = params.get("sign-in-error");
  if (!reason) return null;
  window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
  return {
    reason: signInErrors.find((e) => e === reason) ?? "failed",
    email: params.get("email"),
  };
}

const SignInRefusalContext = createContext<SignInRefusal | null>(null);
export const SignInRefusalProvider = SignInRefusalContext.Provider;

// Why the last Google sign-in was refused, if it was.
export function useSignInRefusal(): SignInRefusal | null {
  return useContext(SignInRefusalContext);
}
