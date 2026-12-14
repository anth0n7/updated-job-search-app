// `npm run screenshots`: the main views, for pull-request evidence (docs/agents/pr-screenshots.md).
// Saves to screenshots/ (git-ignored), or SCREENSHOT_DIR.
import { type Locator, type Page } from "@playwright/test";
import { cardWithoutApplication, expect, test } from "../fixtures";
import path from "node:path";

const dir = process.env.SCREENSHOT_DIR ?? "screenshots";
const themes = ["light", "dark"] as const;
const tabs = [
  { slug: "for-you", name: "For you" },
  { slug: "new", name: "New" },
  { slug: "not-for-you", name: "Probably not for you" },
] as const;

// Layout shots capture the visible screen, as a person sees it: a full-page capture of a long feed
// is too tall to read and strands fixed bars mid-page.
async function shoot(page: Page, name: string) {
  await page.screenshot({ path: path.join(dir, `${name}.png`), animations: "disabled" });
}

// Close-ups capture one element, such as a card or a panel.
async function shootElement(element: Locator, name: string) {
  await element.screenshot({ path: path.join(dir, `${name}.png`), animations: "disabled" });
}

// The first card in For you, as the button that opens it.
const topCardIn = (page: Page) =>
  page.getByRole("tabpanel", { name: "For you" }).getByRole("listitem").first().getByRole("button").first();

async function useTheme(page: Page, theme: (typeof themes)[number]) {
  await page.evaluate((t) => localStorage.setItem("ardua-theme", t), theme);
  await page.reload();
}

test("main views", async ({ page }) => {
  await page.goto("/jobs");
  for (const theme of themes) {
    await useTheme(page, theme);
    await expect(page.getByRole("button", { name: "Try the demo" })).toBeVisible();
    await shoot(page, `landing-${theme}`);
  }

  await page.getByRole("button", { name: "Try the demo" }).click();
  await expect(page.getByRole("tabpanel", { name: "For you" }).getByRole("listitem").first()).toBeVisible();
  for (const theme of themes) {
    await useTheme(page, theme);
    for (const tab of tabs) {
      await page.getByRole("tab", { name: new RegExp(`^${tab.name}`) }).click();
      await expect(
        page.getByRole("tabpanel", { name: tab.name }).getByRole("listitem").first(),
      ).toBeVisible();
      await shoot(page, `${tab.slug}-${theme}`);
    }
    await shootElement(
      page.getByRole("tabpanel", { name: "Probably not for you" }).getByRole("listitem").first(),
      `job-card-${theme}`,
    );
  }

  // The demo's real Job Listings change with each snapshot, so the details are the top card's.
  await page.getByRole("tab", { name: /^For you/ }).click();
  const panel = page.getByRole("complementary", { name: "Job details" });
  const topCard = topCardIn(page);
  const topName = (await topCard.getAttribute("aria-label"))!;
  const topTitle = topName.slice(0, topName.lastIndexOf(" at "));
  await topCard.click();
  for (const theme of themes) {
    await useTheme(page, theme);
    await expect(panel.getByRole("heading", { name: topTitle, exact: true })).toBeVisible();
    await shoot(page, `job-details-${theme}`);
  }
  await page.keyboard.press("Escape");

  // The special cases real scoring rarely gives are on Job Listings the sample User added by hand.
  await page.goto("/applications");
  await page.getByRole("button", { name: "Software Developer at Granite Ridge Consulting" }).click();
  await panel.getByRole("tab", { name: /Match/ }).click();
  await expect(panel).toContainText("Check this");
  await shoot(page, "hand-added-special-cases");
  await page.keyboard.press("Escape");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/jobs");
  await expect(page.getByRole("tabpanel", { name: "For you" }).getByRole("listitem").first()).toBeVisible();
  await shoot(page, "for-you-phone");
  await page.getByRole("button", { name: topName, exact: true }).click();
  await expect(panel.getByRole("heading", { name: topTitle, exact: true })).toBeVisible();
  await shoot(page, "job-details-phone");
});

test("Applications views", async ({ page }) => {
  await page.goto("/jobs");
  await page.getByRole("button", { name: "Try the demo" }).click();
  const feed = page.getByRole("tabpanel", { name: "For you" });
  await expect(feed.getByRole("listitem").first()).toBeVisible();
  const { card } = await cardWithoutApplication(feed);

  // Save on a card shows on hover; once saved, the card shows its Stage.
  await card.hover();
  await shootElement(card, "job-card-save-hover");
  await card.getByRole("button", { name: "Save" }).click();
  await expect(card).toContainText("Saved");
  await shootElement(card, "job-card-saved");

  // The Application tab, after a Stage change and a note.
  await card.click();
  const panel = page.getByRole("complementary", { name: "Job details" });
  await panel.getByRole("button", { name: /Application · Saved/ }).click();
  await panel.getByRole("combobox", { name: "Stage" }).selectOption("applied");
  await panel.getByRole("textbox", { name: "New note" }).fill("Recruiter call Friday at 2pm.");
  await panel.getByRole("button", { name: "Add note" }).click();
  await expect(panel.getByRole("list", { name: "Timeline" })).toContainText("Recruiter call Friday");
  for (const theme of themes) {
    await useTheme(page, theme);
    // A reload reopens the panel on its Match tab.
    await panel.getByRole("tab", { name: /Application/ }).click();
    await expect(panel.getByRole("list", { name: "Timeline" })).toContainText("Moved to Applied");
    await shoot(page, `application-tab-${theme}`);
  }

  await page.goto("/applications");
  await expect(page.getByRole("region", { name: "Saved" }).getByRole("listitem").first()).toBeVisible();
  for (const theme of themes) {
    await useTheme(page, theme);
    await expect(page.getByRole("region", { name: "Applied" }).getByRole("listitem").first()).toBeVisible();
    await shoot(page, `applications-${theme}`);
  }

  await page.getByRole("button", { name: "Add a job you found elsewhere" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Job title" }).fill("Junior Developer");
  await dialog.getByRole("textbox", { name: "Company" }).fill("Corner Bakery Software");
  await dialog.getByRole("textbox", { name: "Location" }).fill("Columbus, OH");
  await shoot(page, "add-elsewhere-dialog");
  await dialog.getByRole("button", { name: "Add as Saved" }).click();
  await expect(page.getByRole("region", { name: "Saved" })).toContainText("Corner Bakery Software");
  await page.getByRole("button", { name: "Junior Developer at Corner Bakery Software" }).click();
  await expect(panel.getByRole("button", { name: "Delete Application" })).toBeVisible();
  await shoot(page, "hand-added-application");
  await panel.getByRole("tab", { name: /Match/ }).click();
  await expect(panel).toContainText("Not scored in the demo");
  await shootElement(panel.getByRole("tabpanel"), "hand-added-not-scored");
  await page.keyboard.press("Escape");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.getByRole("region", { name: "Saved" }).getByRole("listitem").first()).toBeVisible();
  await shoot(page, "applications-phone");
});

// Nothing closes or changes on the screenshot server, so these views say it did.
test("Closed and changed Job Listing views", async ({ page }) => {
  const marks = { closedAt: "2026-12-05T12:00:00.000Z", listingChangedAt: "2026-12-03T12:00:00.000Z" };
  await page.route(/\/api\/job-listings\/[^/?]+$/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), ...marks } });
  });
  await page.route("**/api/applications", async (route) => {
    const response = await route.fetch();
    const found = await response.json();
    for (const a of found.applications) if (a.stage === "applied") Object.assign(a.jobListing, marks);
    await route.fulfill({ response, json: found });
  });
  await page.goto("/jobs");
  await page.getByRole("button", { name: "Try the demo" }).click();
  await expect(page.getByRole("tabpanel", { name: "For you" }).getByRole("listitem").first()).toBeVisible();
  await page.goto("/applications");
  const row = page.getByRole("region", { name: "Applied" }).getByRole("listitem").first();
  const panel = page.getByRole("complementary", { name: "Job details" });
  for (const theme of themes) {
    await useTheme(page, theme);
    await expect(row).toContainText("No longer listed");
    await shoot(page, `applications-closed-${theme}`);
    await row.getByRole("button").click();
    await expect(panel).toContainText("The listing changed on");
    await shoot(page, `application-closed-${theme}`);
    await page.keyboard.press("Escape");
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await row.getByRole("button").click();
  await expect(panel).toContainText("The listing changed on");
  await shoot(page, "application-closed-phone");
});

test("Hiding views", async ({ page }) => {
  await page.goto("/jobs");
  await page.getByRole("button", { name: "Try the demo" }).click();
  const feed = page.getByRole("tabpanel", { name: "For you" });
  await expect(feed.getByRole("listitem").first()).toBeVisible();
  const { card, title, companyName } = await cardWithoutApplication(feed);
  const notice = page.getByRole("status").filter({ hasText: "hidden" });
  await card.hover();
  await card.getByRole("button", { name: "Hide" }).click();
  await expect(notice).toContainText(`${title} hidden`);
  await expect(card).toBeHidden();
  await shoot(page, "hide-notice");
  await shootElement(notice, "hide-notice-close-up");
  await page.setViewportSize({ width: 390, height: 844 });
  await shoot(page, "hide-notice-phone");
  await page.setViewportSize({ width: 1280, height: 800 });
  await notice.getByRole("button", { name: `Hide all jobs from ${companyName}?` }).click();
  await expect(notice).toContainText(`${companyName} hidden`);

  await page.goto("/settings");
  for (const theme of themes) {
    await useTheme(page, theme);
    await expect(page.getByRole("region", { name: "Hidden" })).toContainText(companyName);
    await shoot(page, `settings-hidden-${theme}`);
  }
});

test("Profile views", async ({ page }) => {
  await page.goto("/jobs");
  await page.getByRole("button", { name: "Try the demo" }).click();
  await expect(page.getByRole("tabpanel", { name: "For you" }).getByRole("listitem").first()).toBeVisible();
  await page.goto("/profile");
  const prefs = page.getByRole("region", { name: "What you're looking for" });
  for (const theme of themes) {
    await useTheme(page, theme);
    await expect(prefs).toContainText("Work modes and places");
    await shoot(page, `profile-${theme}`);
    await shootElement(prefs, `profile-preferences-${theme}`);
    await shootElement(page.getByRole("region", { name: "Skills" }), `profile-skills-${theme}`);
  }

  // A skill's delete button shows on hover; Delete is also in its dialog, for touch screens.
  const skills = page.getByRole("region", { name: "Skills" });
  await skills.getByRole("button", { name: "Edit Docker" }).hover();
  await shootElement(skills, "profile-skill-hover");
  await skills.getByRole("button", { name: "Edit CSS" }).click();
  await shootElement(page.getByRole("dialog"), "profile-skill-dialog");
  await page.keyboard.press("Escape");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(prefs).toContainText("Work modes and places");
  await shoot(page, "profile-phone");
  await shootElement(skills, "profile-skills-phone");
});

test("Setup views", async ({ page, signInAsNewUser }) => {
  await signInAsNewUser();
  await page.goto("/jobs");
  const start = page.getByRole("heading", { name: "Start with your Resume" });
  for (const theme of themes) {
    await useTheme(page, theme);
    await expect(start).toBeVisible();
    await shoot(page, `setup-resume-${theme}`);
  }
  await page.getByRole("button", { name: /Paste the text/ }).click();
  await page.getByLabel("Resume file").setInputFiles("packages/core/src/fixtures/resumes/scanned.pdf");
  await expect(page.getByRole("alert")).toBeVisible();
  await shoot(page, "setup-unreadable");

  // Held up, so the reading screen can be seen.
  let carryOn = () => {};
  const held = new Promise<void>((resolve) => (carryOn = resolve));
  await page.route("**/api/resumes/*/parse", async (route) => {
    await held;
    await route.continue();
  });
  const reading = page.waitForRequest("**/api/resumes/*/parse");
  await page.getByLabel("Resume file").setInputFiles("packages/core/src/fixtures/resumes/nurse.pdf");
  await reading;
  await shoot(page, "setup-reading");
  carryOn();

  const review = page.getByRole("heading", { name: "Check your Profile" });
  await expect(review).toBeVisible();
  for (const theme of themes) {
    await useTheme(page, theme);
    // What was read is kept, so the Review opens again after the reload.
    await page.getByRole("button", { name: "Continue with this Resume" }).click();
    await expect(review).toBeVisible();
    // Whole page: what matters here runs below the fold.
    await page.screenshot({ path: path.join(dir, `setup-review-${theme}.png`), fullPage: true });
  }
  await page.getByRole("button", { name: "View the redacted copy" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await shoot(page, "setup-redacted-copy");
  await page.keyboard.press("Escape");

  await page.setViewportSize({ width: 390, height: 844 });
  await shoot(page, "setup-review-phone");
  await page.reload();
  await expect(start).toBeVisible();
  await shoot(page, "setup-resume-phone");
  await page.route("**/api/resumes/*/parse", (route) =>
    route.fulfill({ json: { parse: null, refusal: "paused" } }),
  );
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole("button", { name: "Continue with this Resume" }).click();
  await expect(page.getByText(/AI is paused/)).toBeVisible();
  await shoot(page, "setup-by-hand");
});

test("Resume management views", async ({ page, signInAsNewUser }) => {
  await signInAsNewUser();
  await page.goto("/jobs");
  // Set up by hand from a pasted Resume, so that a later one has something to add and change.
  const pasted = await page.request.post("/api/resumes/text", {
    data: { text: "Medical Assistant, Riverside Family Clinic, 2018 to 2020. ".repeat(4) },
  });
  expect(pasted.ok()).toBe(true);
  const saved = await page.request.post("/api/profile", {
    data: {
      homeCity: "Dayton",
      homeState: "OH",
      targetTitles: ["Registered Nurse"],
      level: "mid",
      workModes: ["on_site"],
      acceptablePlaces: ["Dayton, OH"],
      skills: [{ name: "Epic charting" }],
      experience: [
        {
          title: "Medical Assistant",
          organization: "Riverside Family Clinic",
          field: "Nursing",
          kind: "professional",
          startDate: "2018",
          endDate: "2020",
        },
      ],
    },
  });
  expect(saved.ok()).toBe(true);

  await page.goto("/profile");
  const resumes = page.getByRole("region", { name: "Resumes" });
  await resumes.getByRole("button", { name: "Upload" }).click();
  await expect(page.getByRole("dialog", { name: "Add a Resume" })).toBeVisible();
  await shoot(page, "resume-add");
  await page.getByLabel("Resume file").setInputFiles("packages/core/src/fixtures/resumes/nurse.pdf");
  await expect(page.getByRole("dialog", { name: "Update your Profile?" })).toBeVisible();
  await shoot(page, "resume-prompt");
  await page.getByRole("button", { name: "Not now" }).click();

  const later = resumes.getByRole("listitem", { name: "nurse.pdf" });
  const review = page.getByRole("dialog", { name: "Update Profile from this Resume" });
  for (const theme of themes) {
    await useTheme(page, theme);
    await expect(later).toBeVisible();
    await shoot(page, `resumes-${theme}`);
    await later.getByRole("button", { name: "Update Profile from this Resume" }).click();
    await expect(review.getByRole("checkbox").first()).toBeVisible();
    await shoot(page, `resume-review-${theme}`);
    await review.getByRole("button", { name: "Close for now" }).click();
  }
  await later.getByRole("button", { name: "Update Profile from this Resume" }).click();
  await review.getByRole("button", { name: "Apply selected" }).click();
  await expect(later.getByRole("button", { name: "Profile updated from this Resume" })).toBeVisible();
  await shootElement(resumes, "resume-used");
  await resumes.getByRole("button", { name: "Delete Pasted Resume" }).click();
  await shootElement(page.getByRole("dialog"), "resume-delete");
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 390, height: 844 });
  await later.scrollIntoViewIfNeeded();
  await shoot(page, "resumes-phone");
});

// The screenshot server's AI only reads Resumes, so these views change its replies instead.
test("Match scoring views", async ({ page }) => {
  let unscored: object = { reason: "ready", detail: null };
  let refusal = "paused";
  let asReal = false;
  await page.route(/\/api\/job-listings\/[^/?]+$/, async (route) => {
    const response = await route.fetch();
    const job = { ...(await response.json()), match: null, unscored };
    await route.fulfill({ response, json: job });
  });
  await page.route(/\/api\/job-listings\/[^/]+\/score$/, async (route) => {
    const id = route.request().url().split("/").at(-2);
    const url = new URL(`/api/job-listings/${id}`, page.url()).href;
    const details = await page.request.get(url);
    const jobListing = { ...(await details.json()), match: null, unscored };
    await route.fulfill({ json: { jobListing, refusal } });
  });
  await page.route("**/api/session", async (route) => {
    const response = await route.fetch();
    if (!asReal) return route.fulfill({ response });
    const session = await response.json();
    const viewer = { ...session.viewer, kind: "real", expiresAt: null };
    await route.fulfill({ response, json: { ...session, viewer } });
  });
  await page.route("**/api/ai-usage", (route) =>
    route.fulfill({
      json: { usedMicroUsd: 420_000, limitMicroUsd: 1_000_000, resetsAt: "2027-01-01T00:00:00.000Z" },
    }),
  );

  await page.goto("/jobs");
  await page.getByRole("button", { name: "Try the demo" }).click();
  await topCardIn(page).click();
  const panel = page.getByRole("complementary", { name: "Job details" });
  for (const theme of themes) {
    await useTheme(page, theme);
    await expect(panel.getByRole("button", { name: "Score this job" })).toBeEnabled();
    await shoot(page, `score-this-job-${theme}`);
  }

  asReal = true;
  const shots = [
    {
      slug: "not-enough-detail",
      unscored: { reason: "not_enough_detail", detail: null },
      says: "Not enough",
    },
    {
      slug: "outside-profile",
      unscored: { reason: "outside_profile", detail: "It's a senior role." },
      says: "Outside your Profile",
    },
    { slug: "paused", refusal: "paused", says: "AI scoring is paused" },
    { slug: "capped", refusal: "capped", says: "Not scored yet" },
    { slug: "failed", refusal: "failed", says: "Try again" },
  ];
  for (const shot of shots) {
    unscored = shot.unscored ?? { reason: "ready", detail: null };
    refusal = shot.refusal ?? "paused";
    await page.reload();
    await expect(panel).toContainText(shot.says);
    await shootElement(panel, `match-${shot.slug}`);
  }

  unscored = shots[0]!.unscored!;
  await page.reload();
  await panel.getByRole("button", { name: "Paste full description" }).click();
  await shootElement(panel, "match-paste-description");
  await page.setViewportSize({ width: 390, height: 844 });
  await shoot(page, "match-paste-description-phone");
  await page.setViewportSize({ width: 1280, height: 800 });

  await page.goto("/settings");
  for (const theme of themes) {
    await useTheme(page, theme);
    await expect(page.getByRole("region", { name: "AI usage this month" })).toContainText("$0.42");
    await shoot(page, `settings-ai-usage-${theme}`);
  }
  await page.getByRole("button", { name: "Delete account" }).click();
  await shoot(page, "settings-delete-account");
});

// Nothing has been fetched on the screenshot server, so these views supply the numbers.
test("Fetched Job Listing views", async ({ page }) => {
  const hoursAgo = (n: number) => new Date(Date.now() - n * 60 * 60 * 1000).toISOString();
  await page.route("**/api/how-it-works", (route) =>
    route.fulfill({
      json: {
        lastFetch: { at: hoursAgo(2), runUrl: "https://github.com/anth0n7/updated-job-search-app/actions" },
        overdue: false,
        activeJobListings: 3412,
        newToday: 127,
        matchesThisMonth: 290,
        sources: [
          { provider: "greenhouse", companies: 60, active: 3412, newToday: 127, failedBoards: 1 },
          { provider: "lever", companies: 12, active: 804, newToday: 31, failedBoards: 0 },
          { provider: "ashby", companies: 24, active: 1190, newToday: 44, failedBoards: 0 },
          { provider: "remotive", companies: 0, active: 9, newToday: 1, failedBoards: 0 },
          { provider: "remoteok", companies: 0, active: 412, newToday: 24, failedBoards: 0 },
          { provider: "usajobs", companies: 0, active: 212, newToday: 9, failedBoards: 0 },
        ],
        cutOffCompanies: ["Anduril"],
      },
    }),
  );
  await page.goto("/how-it-works");
  for (const theme of themes) {
    await useTheme(page, theme);
    await expect(page.getByRole("row", { name: /Greenhouse/ })).toBeVisible();
    await shoot(page, `how-it-works-${theme}`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await shoot(page, "how-it-works-phone");
  await page.setViewportSize({ width: 1280, height: 800 });

  await page.route("**/api/fetch-status", (route) =>
    route.fulfill({ json: { lastFetchedAt: hoursAgo(30), overdue: true } }),
  );
  await page.route(/\/api\/job-listings\/[^/?]+$/, async (route) => {
    const response = await route.fetch();
    const sources = ["greenhouse", "lever", "remoteok"].map((provider) => ({
      provider,
      url: `https://example.com/${provider}`,
      lastSeenAt: hoursAgo(30),
    }));
    const originalUrl = sources[0]!.url;
    await route.fulfill({
      response,
      json: { ...(await response.json()), sources, originalUrl, checkLocation: true },
    });
  });
  await page.goto("/jobs");
  await page.getByRole("button", { name: "Try the demo" }).click();
  await expect(page.getByText("Job Listings may be out of date")).toBeVisible();
  await shoot(page, "fetch-overdue");
  await topCardIn(page).click();
  const panel = page.getByRole("complementary", { name: "Job details" });
  await expect(panel.getByRole("link", { name: "Open original" })).toBeVisible();
  await shoot(page, "fetched-job-details");
});

test("Search and Saved Searches views", async ({ page }) => {
  // The screenshot server fetches nothing, so two results are shown as fetched Job Listings.
  await page.route(/\/api\/job-listings\?.*keywords=/, async (route) => {
    const response = await route.fetch();
    const found = await response.json();
    Object.assign(found.jobListings[1], {
      match: null,
      source: {
        name: "Greenhouse",
        url: "https://jobs.example.test/1",
        fetchedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
      },
    });
    Object.assign(found.jobListings[0], {
      source: {
        name: "Remotive",
        url: "https://jobs.example.test/2",
        fetchedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
      },
      credits: [{ provider: "remotive", url: "https://jobs.example.test/2" }],
    });
    await route.fulfill({ response, json: found });
  });
  await page.goto("/jobs");
  await page.getByRole("button", { name: "Try the demo" }).click();
  const feed = page.getByRole("tabpanel", { name: "For you" });
  await expect(feed.getByRole("listitem").first()).toBeVisible();

  await page.getByRole("textbox", { name: "Keywords" }).fill("frontend, web developer");
  await page.getByRole("textbox", { name: "Place" }).fill("Remote");
  await page.getByRole("button", { name: "Search" }).click();
  for (const theme of themes) {
    await useTheme(page, theme);
    await expect(page.getByRole("button", { name: "Save this search" })).toBeVisible();
    await shoot(page, `search-results-${theme}`);
  }
  await page.getByRole("button", { name: "Save this search" }).click();
  await shootElement(page.getByRole("dialog"), "saved-search-dialog");
  await page.keyboard.press("Escape");

  // USAJobs isn't asked either, so one Saved Search is shown as having found more than it gives.
  await page.route("**/api/saved-searches", async (route) => {
    const response = await route.fetch();
    const found = await response.json();
    found.savedSearches[0].usaJobsNewestOnly = true;
    await route.fulfill({ response, json: found });
  });
  for (const theme of themes) {
    await page.goto("/jobs/saved-searches");
    await useTheme(page, theme);
    const open = page.getByRole("button", { name: "Open Columbus area" });
    await expect(open).toBeVisible();
    await shoot(page, `saved-searches-${theme}`);
    await open.click();
    await expect(page.getByRole("region", { name: "Saved Search: Columbus area" })).toBeVisible();
    await expect(feed.getByRole("listitem").first()).toBeVisible();
    await shoot(page, `saved-search-open-${theme}`);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(feed.getByRole("listitem").first()).toBeVisible();
  await shoot(page, "saved-search-open-phone");
  await page.goto("/jobs/saved-searches");
  await expect(page.getByRole("button", { name: "Open Columbus area" })).toBeVisible();
  await shoot(page, "saved-searches-phone");
});

test("Watched Companies views", async ({ page }) => {
  // The screenshot server reaches no Job Sources and a visitor can't add any, so both are made up.
  await page.route("**/api/session", async (route) => {
    const response = await route.fetch();
    const session = await response.json();
    if (session.viewer) session.viewer.kind = "real";
    await route.fulfill({ response, json: session });
  });
  await page.goto("/jobs");
  await page.getByRole("button", { name: "Try the demo" }).click();
  await expect(page.getByRole("tabpanel", { name: "For you" })).toBeVisible();
  const names = ["Acme Robotics", "Bluebonnet Health", "Cedar & Pine", "Larkspur", "Riverbend Schools"];
  await page.route("**/api/watched-companies", (route) =>
    route.fulfill({
      json: {
        companies: names.map((companyName, i) => ({ id: `${i}`, companyName, provider: "greenhouse" })),
        additionsLeft: 9,
      },
    }),
  );
  await page.route("**/api/watched-companies/find", (route) =>
    route.fulfill({
      json: {
        boards: [
          {
            provider: "lever",
            board: "meadowlark",
            companyName: "Meadowlark Clinics",
            jobListings: 24,
            sampleTitles: ["Registered Nurse", "Front Desk Coordinator", "Data Analyst"],
            alreadyWatched: false,
          },
        ],
        problem: null,
      },
    }),
  );
  for (const theme of themes) {
    await page.goto("/jobs/companies");
    await useTheme(page, theme);
    await expect(page.getByText("Riverbend Schools")).toBeVisible();
    await shoot(page, `watched-companies-${theme}`);
  }
  await page.getByRole("button", { name: "Add a Watched Company" }).click();
  await page.getByRole("textbox", { name: "Company name or link" }).fill("Meadowlark Clinics");
  await page.getByRole("button", { name: "Find" }).click();
  await expect(page.getByText("Registered Nurse")).toBeVisible();
  await shootElement(page.getByRole("dialog"), "watched-company-dialog");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/jobs/companies");
  await expect(page.getByText("Riverbend Schools")).toBeVisible();
  await shoot(page, "watched-companies-phone");
  await page.goto("/jobs");
  await expect(page.getByRole("tabpanel", { name: "For you" }).getByRole("listitem").first()).toBeVisible();
  await shoot(page, "jobs-tabs-phone");
});

test("Job Listings not scored yet", async ({ page }) => {
  let standing = "ok";
  await page.route("**/api/scoring", (route) => route.fulfill({ json: { waiting: 12, standing } }));
  await page.goto("/jobs");
  await page.getByRole("button", { name: "Try the demo" }).click();
  await expect(page.getByText("12 new Job Listings are being checked")).toBeVisible();
  for (const theme of themes) {
    await useTheme(page, theme);
    await expect(page.getByText("12 new Job Listings are being checked")).toBeVisible();
    await expect(page.getByRole("tabpanel").getByRole("listitem").first()).toBeVisible();
    await shoot(page, `jobs-being-checked-${theme}`);
  }
  standing = "capped";
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.getByText("12 new Job Listings not scored yet")).toBeVisible();
  await shoot(page, "jobs-at-limit-phone");
});
