// What the fake AI reads from the fictional nurse's Resume (packages/core/src/fixtures/resumes).
const job = { field: "Nursing", kind: "professional", partTime: false };

export const NURSE_READ = {
  homeCity: "Dayton",
  homeState: "OH",
  targetTitles: ["Registered Nurse"],
  level: "mid",
  experience: [
    {
      ...job,
      quote: "Registered Nurse, Dayton General Hospital, March 2021 – Present",
      title: "Registered Nurse",
      organization: "Dayton General Hospital",
      startDate: "2021-03",
      endDate: "",
    },
    {
      ...job,
      quote: "Medical Assistant, Riverside Family Clinic, 2018 – 2021",
      title: "Medical Assistant",
      organization: "Riverside Family Clinic",
      startDate: "2018",
      endDate: "2021",
    },
    // Not in the Resume, so it's left out.
    {
      ...job,
      quote: "Head Nurse, Mercy Hospital, 2016 to 2018",
      title: "Head Nurse",
      organization: "Mercy Hospital",
      startDate: "2016",
      endDate: "2018",
    },
  ],
  education: [
    {
      quote: "B.S. Nursing, Wright State University, 2020",
      school: "Wright State University",
      credential: "B.S.",
      field: "Nursing",
      endDate: "2020",
    },
  ],
  certifications: [
    { quote: "BLS and ACLS certified", name: "BLS", issuer: "", earnedDate: "" },
    { quote: "BLS and ACLS certified", name: "ACLS", issuer: "", earnedDate: "" },
  ],
  skills: [
    { quote: "Epic charting", name: "Epic charting" },
    { quote: "30-bed surgical ward", name: "Surgical nursing" },
  ],
  projects: [],
};
