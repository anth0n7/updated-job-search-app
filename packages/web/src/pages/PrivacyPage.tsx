import type { ReactNode } from "react";
import { Page } from "@/components/Page";

// Where questions and deletion requests go. Shown publicly on this page.
const CONTACT_EMAIL = "aethomas1028@gmail.com";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-6">
      <h2 className="mb-1.5 text-[15px] font-semibold">{title}</h2>
      <div className="space-y-2 text-sm leading-relaxed text-muted-foreground">{children}</div>
    </section>
  );
}

// The privacy policy. Anyone may read it without signing in; Google's consent screen links here.
export function PrivacyPage() {
  return (
    <Page title="Privacy" description="Last updated December 8, 2026.">
      <Section title="What Ardua keeps">
        <p>
          When you sign in with Google, Ardua keeps your name, email address and profile picture. It never
          sees your Google password.
        </p>
        <p>
          It also keeps what you add: your Resume, Profile, Saved Searches, Applications and notes. One cookie
          keeps you signed in for 30 days. There are no advertising or tracking cookies.
        </p>
      </Section>
      <Section title="Demo Accounts">
        <p>
          A Demo Account and everything in it is deleted 24 hours after it starts. To limit how many demos and
          live Matches one network can use, Ardua keeps a one-way hash of your IP address for 48 hours.
        </p>
      </Section>
      <Section title="Who else handles it">
        <p>
          Ardua runs on Vercel (hosting) and Neon (database). Google handles sign-in. To compare Job Listings
          with your Profile or Resume, Ardua sends them to Anthropic's Claude API, which doesn't use them to
          train its models.
        </p>
        <p>Ardua doesn't sell your data or share it for advertising.</p>
      </Section>
      <Section title="Deleting your account">
        <p>
          Email{" "}
          <a className="text-primary underline underline-offset-2" href={`mailto:${CONTACT_EMAIL}`}>
            {CONTACT_EMAIL}
          </a>{" "}
          from the address you sign in with, and your account and everything in it will be deleted.
        </p>
      </Section>
      <Section title="Questions">
        <p>
          Write to{" "}
          <a className="text-primary underline underline-offset-2" href={`mailto:${CONTACT_EMAIL}`}>
            {CONTACT_EMAIL}
          </a>
          .
        </p>
      </Section>
    </Page>
  );
}
