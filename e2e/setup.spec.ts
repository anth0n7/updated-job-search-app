import { expect, test } from "./fixtures";

test("a new User sets up from a Resume, and reaches the For you feed", async ({ page, signInAsNewUser }) => {
  await signInAsNewUser();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Start with your Resume" })).toBeVisible();

  // Resume
  const resumeFile = page.getByLabel("Resume file");
  await resumeFile.setInputFiles("packages/core/src/fixtures/resumes/scanned.pdf");
  await expect(page.getByRole("alert")).toHaveText(
    "We couldn't read this file. Paste the text or upload another.",
  );
  await resumeFile.setInputFiles("packages/core/src/fixtures/resumes/nurse.pdf");

  // Review
  await expect(page.getByRole("heading", { name: "Check your Profile" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Home city" })).toHaveValue("Dayton");
  await expect(page.getByText("Registered Nurse · Dayton General Hospital")).toBeVisible();
  await expect(page.getByText("Head Nurse")).toBeHidden();
  await expect(page.getByText(/^1 fact was left out/)).toBeVisible();
  await page.getByRole("button", { name: "View the redacted copy" }).click();
  const copy = page.getByRole("region", { name: "Redacted copy" });
  await expect(copy).toContainText("[ADDRESS], Dayton, OH");
  await expect(copy).not.toContainText("Delgado");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "On-site" }).click();
  await page.getByRole("textbox", { name: "Acceptable places" }).fill("Dayton, OH");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Save Profile" }).click();

  // Done
  await expect(page.getByRole("heading", { name: "You're set up" })).toBeVisible();
  await page.getByRole("button", { name: "Go to Jobs" }).click();
  await expect(page).toHaveURL(/\/jobs$/);
  await expect(page.getByRole("tab", { name: /^For you/, selected: true })).toBeVisible();
  await expect(page.getByRole("tabpanel", { name: "For you" })).toBeVisible();

  // A fact from the Resume isn't marked as only the Profile's.
  await page.goto("/profile");
  await expect(page.getByRole("region", { name: "Experience" })).toContainText("Medical Assistant");
  await expect(page.getByText("From your Profile")).toBeHidden();
});
