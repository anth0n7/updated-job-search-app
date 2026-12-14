# Updated Job Search App

A personal job search app that finds job listings, ranks them by how well a user matches, and tracks the user's applications.

## People

**User**:
A person with their own account who runs their own job search in the app.
_Avoid_: Customer, member, job seeker

**Demo Account**:
A temporary account holding one visitor's own copy of the sample data, entered without signing up and deleted when it expires.
_Avoid_: Guest account, test account

## About the user

**Profile**:
A User's structured, editable picture of themselves: skills, experience, projects, job titles, education, location, and what they're looking for.
_Avoid_: Account page, bio

**Employment type**:
The kinds of work a User's Profile accepts: full-time, part-time, contract, or internship.
_Avoid_: Job type

**Resume**:
A document a User uploads or generates, describing their qualifications.
_Avoid_: CV

**Primary Resume**:
The one Resume a User has marked as theirs by default; it is the evidence every Match is scored against.
_Avoid_: Main resume, default resume, master resume

**Tailored Resume**:
A copy of a Resume adapted to one Job Listing, belonging to a single Application.
_Avoid_: Custom resume, targeted resume, resume version

**Resume Change**:
One visible edit in a Tailored Resume, paired with the reason it was made.
_Avoid_: Suggestion, diff, revision

## Jobs

**Job Listing**:
A single job opening found by the app or added by hand.
_Avoid_: Job post, posting, opening, job

**Job Source**:
A place the app gets Job Listings from.
_Avoid_: Feed, provider, job board

**Watched Company**:
A company whose own job board the app checks on a schedule, shared by all Users; its board is one kind of Job Source.
_Avoid_: Followed company, tracked company, company board

**Saved Search**:
A set of search criteria the app reruns on a schedule to bring new Job Listings to the User.
_Avoid_: Alert, filter, subscription

**New**:
A Job Listing that arrived after the User's previous visit to the Jobs feed; a visit ends after an hour away from the feed.
_Avoid_: Unseen, unread

**Match**:
How well a User fits a particular Job Listing, judged mainly from their Primary Resume, among the Job Listings their Profile lets through; expressed as a label (Strong, Good, Stretch, or Unlikely) backed by a checklist of requirements.
_Avoid_: Fit, compatibility, relevance, score

**Loose Match**:
A Match judged from the Profile alone, because the User has no Resume; only Possible or Unlikely.
_Avoid_: Partial match, estimated match

## Applications

**Application**:
A User's pursuit of one Job Listing, tracked from Saved through to an end state.
_Avoid_: Job application record, tracked job

**Stage**:
Where an Application currently stands: Saved, Applied, Interviewing, Offer, Rejected, or Withdrawn.
_Avoid_: Status, phase, step
