// Fictional Resumes: every person, employer and contact detail is made up. The files beside this one
// are made from these by scripts/make-resume-fixtures.ts.

export interface FictionalResume {
  // Its file's name.
  file: string;
  // The account holder's name, as Google gives it.
  name: string;
  html: string;
  // Words that must not survive redaction.
  contact: string[];
  // Words the file's text must hold, unbroken, after redaction.
  keeps: string[];
}

const sideBySide = (left: string, right: string) =>
  `<div style="display:grid;grid-template-columns:34% 1fr;gap:24px"><div>${left}</div><div>${right}</div></div>`;
const table = (left: string, right: string) =>
  `<table><tr><td valign="top" width="220">${left}</td><td valign="top" width="420">${right}</td></tr></table>`;

export const FICTIONAL_RESUMES: FictionalResume[] = [
  {
    file: "nurse.pdf",
    name: "Maria Delgado",
    html: `<h1>Maria Delgado, RN</h1>
<p>1420 N. Maple Street, Apt 4B, Dayton, OH 45402 · (937) 555-0142 · maria.delgado@example.com</p>
<h2>Experience</h2>
<p><b>Registered Nurse, Dayton General Hospital</b>, March 2021 – Present</p>
<ul><li>Cared for up to six patients on a 30-bed surgical ward</li><li>Trained 12 new nurses on Epic charting</li></ul>
<p><b>Medical Assistant, Riverside Family Clinic</b>, 2018 – 2021</p>
<h2>Licenses</h2><p>Registered Nurse, Ohio; BLS and ACLS certified</p>
<h2>Education</h2><p>B.S. Nursing, Wright State University, 2020</p>`,
    contact: ["Delgado", "1420", "Maple Street", "Apt 4B", "45402", "555-0142", "example.com"],
    keeps: [
      "Dayton, OH",
      "Registered Nurse, Dayton General Hospital, March 2021 – Present",
      "Cared for up to six patients on a 30-bed surgical ward",
      "BLS and ACLS certified",
    ],
  },
  {
    // A sidebar of contact details and skills beside the jobs.
    file: "developer-two-columns.pdf",
    name: "Theo Lindqvist",
    html: sideBySide(
      `<h1>Theo<br>Lindqvist</h1><p>Portland, OR</p><p>theo.l@example.net</p><p>+1 503-555-0188</p>
<p>linkedin.com/in/theo-lindqvist</p><p>github.com/tlindqvist</p><p>https://theolindqvist.example/work</p>
<h2>Skills</h2><p>TypeScript</p><p>Node.js</p><p>ASP.NET Core</p><p>Socket.IO</p><p>PostgreSQL 16</p>`,
      `<h2>Experience</h2><p><b>Backend Developer, Fernhill Software</b><br>June 2022 – August 2026</p>
<ul><li>Built a REST API in Node.js and Express serving 40,000 requests a day</li>
<li>Moved three ASP.NET Core services to PostgreSQL without downtime</li></ul>
<p><b>Software Intern, Larch Labs</b><br>Summer 2021</p><ul><li>Wrote end-to-end tests with Playwright</li></ul>
<h2>Education</h2><p>B.S. Computer Science, Portland State University, 2022</p>`,
    ),
    contact: ["Lindqvist", "example.net", "503-555-0188", "linkedin.com", "tlindqvist", "theolindqvist"],
    keeps: [
      "Portland, OR",
      "ASP.NET Core",
      "Socket.IO",
      "Backend Developer, Fernhill Software",
      "Built a REST API in Node.js and Express serving 40,000 requests a day",
      "Wrote end-to-end tests with Playwright",
    ],
  },
  {
    file: "electrician.docx",
    name: "Marcus Boone",
    html: `<h1>MARCUS T. BOONE</h1><p>88 County Road 12, Tulsa, OK 74103</p><p>Cell: 918.555.0117 | Email: mboone77@example.org</p>
<h2>Work history</h2><p>Journeyman Electrician, Redbud Electric, 2016 to 2026</p>
<ul><li>Wired 480V three-phase panels in 25 commercial buildings</li><li>Led a crew of four apprentices</li></ul>
<h2>Licenses</h2><p>Oklahoma Journeyman Electrician license; OSHA 30</p>`,
    contact: ["Boone", "BOONE", "88 County Road", "74103", "918.555.0117", "mboone77"],
    keeps: [
      "Tulsa, OK",
      "Journeyman Electrician, Redbud Electric, 2016 to 2026",
      "Wired 480V three-phase panels in 25 commercial buildings",
      "OSHA 30",
    ],
  },
  {
    // Two columns made with a table, as Word templates do.
    file: "teacher-two-columns.docx",
    name: "Aisha Nkemelu",
    html: table(
      `<p>Aisha Nkemelu</p><p>Savannah, GA 31401</p><p>912-555-0163</p><p>aisha@example.com</p><p>Spanish, fluent</p>`,
      `<p>5th Grade Teacher, Live Oak Elementary, August 2019 – June 2026</p>
<p>Raised reading scores 14% in two years</p><p>Organized the 2022 Food Drive and the school's book fair</p>
<p>M.Ed. Curriculum and Instruction, Georgia Southern University, 2019</p>`,
    ),
    contact: ["Nkemelu", "31401", "912-555-0163", "aisha@"],
    keeps: [
      "Savannah, GA",
      "5th Grade Teacher, Live Oak Elementary, August 2019 – June 2026",
      "Organized the 2022 Food Drive",
      "Spanish, fluent",
    ],
  },
  {
    file: "accountant.pdf",
    name: "Rebecca O'Hara",
    html: `<h1>Rebecca O’Hara, CPA</h1><p>250 West Wacker Drive, Suite 900 | Chicago, IL | 312 555 0199 | rebecca.ohara@example.com | www.oharabooks.example</p>
<h2>Experience</h2><p>Senior Accountant, Lakefront Partners, Jan 2017 - Dec 2025</p>
<ul><li>Closed the books for 14 entities with $82 million in revenue</li><li>Cut month-end close from 9 days to 5</li></ul>
<p>Staff Accountant, Baker & Pohl LLP, 2013 - 2016</p><p>QuickBooks, NetSuite, Excel (pivot tables, Power Query)</p>`,
    contact: ["O’Hara", "O'Hara", "250 West", "Suite 900", "555 0199", "ohara"],
    keeps: [
      "Chicago, IL",
      "Closed the books for 14 entities with $82 million in revenue",
      "Staff Accountant, Baker & Pohl LLP, 2013 - 2016",
    ],
  },
  {
    // The holder's last name is also a job: only the name goes.
    file: "line-cook.docx",
    name: "Danny Cook",
    html: `<p>Danny Cook</p><p>77 Bayou St. New Orleans, LA · 504-555-0121</p><p>Line Cook, Magnolia Grill, 2022 – 2026</p>
<ul><li>Ran the grill station for 180 covers a night</li></ul><p>Prep Cook, St. Claude Cafe, 2020 – 2022</p>
<p>ServSafe Food Handler, 2023</p>`,
    contact: ["Danny", "77 Bayou", "504-555-0121"],
    keeps: [
      "New Orleans, LA",
      "Line Cook, Magnolia Grill, 2022 – 2026",
      "Ran the grill station for 180 covers a night",
      "Prep Cook, St. Claude Cafe, 2020 – 2022",
    ],
  },
  {
    file: "truck-driver.pdf",
    name: "Earl Whitcomb Jr.",
    html: `<h1>Earl Whitcomb</h1><p>P.O. Box 118, Amarillo, TX 79101-0118</p><p>Phone (806)555-0134</p>
<h2>Driving record</h2><p>CDL Class A with HazMat and tanker endorsements</p>
<p>Long-Haul Driver, Panhandle Freight, 2009 – 2026</p><ul><li>1,200,000 miles with no preventable accidents</li></ul>`,
    contact: ["Whitcomb", "Box 118", "79101", "555-0134"],
    keeps: [
      "Amarillo, TX",
      "CDL Class A with HazMat and tanker endorsements",
      "1,200,000 miles with no preventable accidents",
    ],
  },
  {
    // A name set one letter at a time, and a sidebar on the right.
    file: "designer-two-columns.pdf",
    name: "Juno Park",
    html: sideBySide(
      `<h2>Contact</h2><p>juno@example.studio</p><p>junopark.design</p><p>(213) 555-0175</p><p>Los Angeles, CA</p><p>Figma</p><p>Adobe InDesign</p>`,
      `<h1 style="letter-spacing:8px">J U N O P A R K</h1><p>Graphic Designer</p>
<p>Brand Designer, Poppyseed Studio, 2021 – 2026</p><ul><li>Designed packaging for nine snack brands sold in 2,000 stores</li></ul>
<p>B.F.A. Graphic Design, CalArts, 2021</p>`,
    ),
    contact: ["J U N O", "JUNO", "juno@", "junopark", "555-0175"],
    keeps: [
      "Los Angeles, CA",
      "Adobe InDesign",
      "Brand Designer, Poppyseed Studio, 2021 – 2026",
      "Designed packaging for nine snack brands sold in 2,000 stores",
    ],
  },
  {
    file: "store-manager.docx",
    name: "Priya Raman",
    html: `<h1>Raman, Priya</h1><p>9 Elm Ct, Columbus, OH 43215 — priya.raman@example.com — 614.555.0155 ext. 4</p>
<p>Store Manager, Hearthside Home Goods, 2018 – 2026</p><ul><li>Managed 22 associates and a $4.1M store</li><li>Opened 3 stores across St. Louis and Kansas City</li></ul>
<p>Assistant Manager, Amazon.com Books, 2015 – 2018</p>`,
    contact: ["Raman", "Priya", "9 Elm", "43215", "614.555.0155", "ext. 4"],
    keeps: [
      "Columbus, OH",
      "Managed 22 associates and a $4.1M store",
      "Opened 3 stores across St. Louis and Kansas City",
      "Amazon.com Books",
    ],
  },
  {
    // Accents in the Resume that the account's name lacks.
    file: "lab-scientist.docx",
    name: "Jose Garcia",
    html: `<h1>José Luis García, PhD</h1><p>Madison, WI · jose.garcia@example.edu · +44 20 7946 0958 · orcid.org/0000-0000-0000-0000</p>
<p>Research Scientist, Badger Biologics, 2020-2026</p><ul><li>Ran qPCR and flow cytometry on 3,000 samples</li></ul>
<p>PhD Microbiology, University of Wisconsin, 2014-2020</p>`,
    contact: ["García", "Garcia", "example.edu", "7946", "orcid"],
    keeps: [
      "Madison, WI",
      "Research Scientist, Badger Biologics, 2020-2026",
      "Ran qPCR and flow cytometry on 3,000 samples",
      "2014-2020",
    ],
  },
  {
    // The Resume uses a nickname the account doesn't.
    file: "receptionist.pdf",
    name: "Katherine Brennan",
    html: `<h1>Katie Brennan</h1><p>3301 Southeast 14th Avenue, Unit 2, Boise, ID</p><p>katie [at] example [dot] com</p><p>208-555-0109</p>
<p>Front Desk Receptionist, Foothill Dental, May 2023 – Present</p><ul><li>Scheduled 60 patients a day in Dentrix</li></ul>
<p>High school diploma, Boise High School, 2023</p>`,
    contact: ["Brennan", "Katie", "3301", "14th Avenue", "[at] example", "555-0109"],
    keeps: [
      "Boise, ID",
      "Front Desk Receptionist, Foothill Dental, May 2023 – Present",
      "Scheduled 60 patients a day in Dentrix",
    ],
  },
  {
    file: "welder.docx",
    name: "Sam Okafor",
    html: `<p>SAM OKAFOR</p><p>4521 STATE ROUTE 161, MOBILE, AL 36602</p><p>2515550166</p>
<p>MIG/TIG Welder, Gulf Shipyards, 2021 – 2026</p><ul><li>Welded hull plates to AWS D1.1 code</li><li>Passed 100% of X-ray inspections in 2024</li></ul>
<p>Welding certificate, Bishop State, 2021</p><p>Reference: ask for Sam Okafor at the union hall</p>`,
    contact: ["OKAFOR", "Okafor", "4521", "ROUTE 161", "36602", "2515550166"],
    keeps: [
      "MOBILE, AL",
      "MIG/TIG Welder, Gulf Shipyards, 2021 – 2026",
      "Welded hull plates to AWS D1.1 code",
    ],
  },
];

// Not Resumes: a scan (an image with no text), and a spreadsheet.
export const SCANNED_RESUME = "scanned.pdf";
export const NOT_A_RESUME = "spreadsheet.xlsx";
