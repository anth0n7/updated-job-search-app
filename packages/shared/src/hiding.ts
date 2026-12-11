import { z } from "zod";

// What a User has hidden, as Settings lists it.
export const hiddenJobListing = z.object({ id: z.string(), title: z.string(), companyName: z.string() });
export type HiddenJobListing = z.infer<typeof hiddenJobListing>;

export const hiddenCompany = z.object({ id: z.string(), companyName: z.string() });
export type HiddenCompany = z.infer<typeof hiddenCompany>;

// GET /api/hidden: most recently hidden first.
export const hiddenResponse = z.object({
  jobListings: z.array(hiddenJobListing),
  companies: z.array(hiddenCompany),
});
export type HiddenResponse = z.infer<typeof hiddenResponse>;

// POST /api/hidden-companies: hides the company of this Job Listing.
export const hideCompanyRequest = z.object({ jobListingId: z.uuid() });

// PUT or DELETE /api/job-listings/:id/hidden, and DELETE /api/hidden-companies/:id (undo).
export const hidingResponse = z.object({ hidden: z.boolean() });
export type HidingResponse = z.infer<typeof hidingResponse>;
