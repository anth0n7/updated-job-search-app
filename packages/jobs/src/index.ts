// Scheduled jobs, run by GitHub Actions against the database via @ardua/core.
// The fetch run arrives with its ticket.
export { runHourlyJob, type HourlyJobDeps } from "./hourly.ts";
