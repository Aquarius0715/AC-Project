// The reads that go over the history (IR995): what the pages ask for that lists, searches or sums up past visits,
// invoices, alerts, commands, audit records and power readings. One person makes them one after the other, so the times
// are those of the calls alone; deploy/load/years.sql fills the database with three years of use first.
import { call, type Call } from "./api.ts";
import type { User } from "./manifest.ts";

const DAY = 86_400_000;
const LIST = "limit=20";

function period(days: number): string {
  const to = Math.floor(Date.now() / 60_000) * 60_000;
  return `from=${encodeURIComponent(new Date(to - days * DAY).toISOString())}&to=${encodeURIComponent(new Date(to).toISOString())}`;
}

const get = (name: string, path: string): Call => ({ method: "GET", name, path });

/** The calls of each kind of user; `name` is the line of the report. */
function calls(user: User): Call[] {
  const unit = user.unitIds[0] ?? "";
  const job = user.jobIds[0] ?? "";
  // a list of IDs in a query is a repeated parameter (the Core API's REST routes)
  const units = user.unitIds.map((id) => `unitIds=${id}`).join("&");
  switch (user.group) {
    case "customer": {
      return [
        get("customer energy 7 days", `/v1/energy/summary?${period(7)}&${units}`),
        get("customer energy 1 month", `/v1/energy/summary?${period(30)}&${units}`),
        get("customer energy 1 year", `/v1/energy/summary?${period(365)}&${units}`),
        get("customer summary", "/v1/summaries/customer"),
        get("customer units", `/v1/units?${LIST}`),
        get("customer unit", `/v1/units/${unit}`),
        get("customer jobs", `/v1/jobs?${LIST}`),
        get("customer jobs of a unit", `/v1/jobs?${LIST}&unitId=${unit}`),
        get("customer alerts", `/v1/alerts?${LIST}`),
        get("customer alerts 1 year", `/v1/alerts?${LIST}&${period(365)}`),
        get("customer invoices", `/v1/invoices?${LIST}`),
        get("customer contracts", `/v1/contracts?${LIST}`),
        get("customer commands", `/v1/commands?${LIST}&unitId=${unit}`),
        get("customer notifications", `/v1/notifications?${LIST}`),
        get("customer filter care", `/v1/filter-care?${LIST}`),
        get("customer start proposals", "/v1/automations/start-proposals"),
      ];
    }
    case "partner": {
      return [
        get("partner summary", "/v1/summaries/partner"),
        get("partner jobs", `/v1/jobs?${LIST}`),
        get("partner completed jobs", `/v1/jobs?${LIST}&status=completed`),
        get("partner job", `/v1/jobs/${job}`),
        get("partner units", `/v1/units?${LIST}`),
        get("partner members", `/v1/members?${LIST}`),
        get("partner capacity", `/v1/members/capacity?${LIST}&date=${new Date().toISOString().slice(0, 10)}`),
        get("partner payouts", `/v1/payouts?${LIST}`),
        get("partner notifications", `/v1/notifications?${LIST}`),
      ];
    }
    case "technician": {
      return [
        get("technician summary", "/v1/summaries/technician"),
        get("technician jobs", `/v1/jobs?${LIST}`),
        get("technician alerts", `/v1/alerts?${LIST}`),
        get("technician units", `/v1/units?${LIST}`),
        get("technician notifications", `/v1/notifications?${LIST}`),
      ];
    }
    case "hq": {
      return [
        get("hq summary 1 month", `/v1/admin/summary?${period(30)}`),
        get("hq summary 1 year", `/v1/admin/summary?${period(365)}`),
        get("hq customers", `/v1/customers?${LIST}`),
        get("hq units", `/v1/units?${LIST}`),
        get("hq coverage", `/v1/units/coverage?${LIST}`),
        get("hq jobs", `/v1/jobs?${LIST}`),
        get("hq completed jobs", `/v1/jobs?${LIST}&status=completed`),
        get("hq overdue jobs", `/v1/jobs?${LIST}&overdueOnly=true`),
        get("hq alerts", `/v1/alerts?${LIST}`),
        get("hq resolved alerts", `/v1/alerts?${LIST}&status=resolved`),
        get("hq invoices", `/v1/invoices?${LIST}`),
        get("hq overdue invoices", `/v1/invoices?${LIST}&overdueOnly=true`),
        get("hq contracts", `/v1/contracts?${LIST}`),
        get("hq audit 1 month", `/v1/audit?${LIST}&${period(30)}`),
        get("hq audit 1 year", `/v1/audit?${LIST}&${period(365)}`),
        get("hq scorecard 3 months", `/v1/sla/scorecard?${period(90).replace("from=", "period.from=").replace("to=", "period.to=")}`),
        get("hq payouts", `/v1/payouts?${LIST}`),
      ];
    }
  }
}

/** Makes each call of the user once. */
export function readHistory(user: User): void {
  for (const c of calls(user)) call(user, c);
}

/** The names of the calls, for the thresholds of the scenario: `calls` gives the same for every user of a kind. */
export function historyCalls(users: User[]): string[] {
  return users.flatMap((user) => calls(user).map((c) => c.name));
}
