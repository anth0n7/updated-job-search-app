import type { ComponentProps } from "react";
import { useGoogleSignInOffered } from "@/lib/api";
import { useSignInRefusal } from "@/lib/sign-in";
import { Button } from "./ui/button";

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-4" aria-hidden>
      <path
        fill="currentColor"
        d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.3Z"
      />
      <path
        fill="currentColor"
        opacity=".7"
        d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22Z"
      />
      <path
        fill="currentColor"
        opacity=".5"
        d="M6.4 14c-.2-.6-.3-1.3-.3-2s.1-1.4.3-2V7.4H3.1a10 10 0 0 0 0 9.2L6.4 14Z"
      />
      <path
        fill="currentColor"
        opacity=".85"
        d="M12 6c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 0 0 3.1 7.4L6.4 10C7.2 7.7 9.4 6 12 6Z"
      />
    </svg>
  );
}

// Sign in with Google: a plain form post. The API answers with a redirect to Google, and Google
// sends the browser back to /jobs, or to the landing page with the reason it was refused.
// Renders nothing where Google sign-in is off. `confirmFirst` asks before leaving.
export function GoogleSignInForm({
  confirmFirst,
  icon = true,
  ...button
}: { confirmFirst?: string; icon?: boolean } & Pick<
  ComponentProps<typeof Button>,
  "size" | "variant" | "className"
>) {
  if (!useGoogleSignInOffered()) return null;
  return (
    <form
      method="post"
      action="/api/sign-in/google"
      onSubmit={(e) => {
        if (confirmFirst && !window.confirm(confirmFirst)) e.preventDefault();
      }}
    >
      <Button type="submit" variant="outline" {...button}>
        {icon ? <GoogleMark /> : null}
        Sign in with Google
      </Button>
    </form>
  );
}

const REFUSALS = {
  account_disabled: "This account is disabled.",
  failed: "Google sign-in didn't work. Try again.",
} as const;

// Why the last Google sign-in was refused, if it was. `demoOffer` is shown after an
// invite-only refusal: a way into the demo, or nothing when already in one.
export function SignInRefusalNotice({ demoOffer }: { demoOffer?: React.ReactNode }) {
  const refusal = useSignInRefusal();
  if (!refusal) return null;
  return (
    <div
      role="alert"
      className="flex max-w-lg items-start gap-3 rounded-lg border border-border bg-card px-4 py-3 text-[13px]"
    >
      {refusal.reason === "invite_only" ? (
        <p>
          Signup is invite-only.{" "}
          {refusal.email ? (
            <>
              <b className="font-medium">{refusal.email}</b> isn't on the list.{" "}
            </>
          ) : null}
          {demoOffer ?? null}
        </p>
      ) : (
        <p>{REFUSALS[refusal.reason]}</p>
      )}
    </div>
  );
}
