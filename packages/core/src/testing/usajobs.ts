import type { HttpFetcher } from "../fetching/source-client.ts";

export interface FakeUsaJobs {
  fetcher: HttpFetcher;
  // Every request made, in order.
  requests: { params: Record<string, string>; headers: Record<string, string> }[];
  // Answers queries from now on. The default finds nothing.
  answer(reply: (params: Record<string, string>) => Response): void;
}

// Stands in for USAJobs' Search API.
export function createFakeUsaJobs(): FakeUsaJobs {
  let reply: (params: Record<string, string>) => Response = () => usaJobsResults([]);
  const fake: FakeUsaJobs = {
    requests: [],
    answer: (next) => void (reply = next),
    async fetcher(url, { headers }) {
      const { origin, pathname, searchParams } = new URL(url);
      if (origin + pathname !== "https://data.usajobs.gov/api/Search") throw new Error(`Unexpected ${url}`);
      const params = Object.fromEntries(searchParams);
      fake.requests.push({ params, headers });
      return reply(params);
    },
  };
  return fake;
}

// An answer listing these, out of `total` there are.
export const usaJobsResults = (items: unknown[], total = items.length) =>
  Response.json({
    LanguageCode: "EN",
    SearchParameters: {},
    SearchResult: {
      SearchResultCount: items.length,
      SearchResultCountAll: total,
      SearchResultItems: items,
      UserArea: { NumberOfPages: "1", IsRadialSearch: false },
    },
  });

// One result as the Search API's documentation gives it. (No key to record a real one with.)
export function usaJob(id: number, overrides: Record<string, unknown> = {}) {
  return {
    MatchedObjectId: String(id),
    MatchedObjectDescriptor: {
      PositionID: `TEST-${id}`,
      PositionTitle: `IT Specialist ${id}`,
      PositionURI: `https://www.usajobs.gov/GetJob/ViewDetails/${id}`,
      ApplyURI: [`https://www.usajobs.gov/GetJob/ViewDetails/${id}?PostingChannelID=RESTAPI`],
      PositionLocationDisplay: "Point Loma Complex, San Diego, California",
      PositionLocation: [
        {
          LocationName: "Point Loma Complex, San Diego, California",
          CountryCode: "United States",
          CountrySubDivisionCode: "California",
          CityName: "Point Loma Complex, San Diego, California",
          Longitude: -117.194382,
          Latitude: 32.7042961,
        },
      ],
      OrganizationName: "Space and Naval Warfare Systems Command",
      DepartmentName: "Department of the Navy",
      JobCategory: [{ Name: "Information Technology Management", Code: "2210" }],
      JobGrade: [{ Code: "NO" }],
      PositionSchedule: [{ Name: "Full Time", Code: "1" }],
      PositionOfferingType: [{ Name: "Permanent", Code: "15317" }],
      QualificationSummary: "One year of specialized experience.",
      PositionRemuneration: [
        { MinimumRange: "92108", MaximumRange: "119746", RateIntervalCode: "PA", Description: "Per Year" },
      ],
      PositionStartDate: "2026-11-25T00:00:00Z",
      PositionEndDate: "2026-12-10T00:00:00Z",
      PublicationStartDate: "2026-11-25T00:00:00Z",
      ApplicationCloseDate: "2026-12-10T00:00:00Z",
      PositionFormattedDescription: [
        { Content: "This announcement", Label: "Dynamic Teaser", LabelDescription: "Hit highlighting." },
      ],
      UserArea: {
        Details: {
          MajorDuties: "Run the network.\nFix the servers.",
          Education: "<p>A degree, or experience.</p>",
          Requirements: "",
          Evaluations: "...",
          HowToApply: "Write to Pat Example at pat@example.com.",
          RequiredDocuments: "...",
          BenefitsUrl: "",
          KeyRequirements: [],
          JobSummary: "Join the team.",
          WhoMayApply: { Name: "United States Citizens", Code: "15514" },
          LowGrade: "05",
          HighGrade: "05",
        },
        IsRadialSearch: false,
      },
      ...overrides,
    },
    RelevanceRank: 0.0,
  };
}
