// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { scopeLists } from "@ac/web/lib/scopeLists";
import type { ActionFailure } from "@ac/web/lib/actionMessage";

// HQ makes the units and jobs of an installation request (FR-A06, DEC-107); the action makes them in parallel, so after
// a refusal some pairs exist and the dialog must not offer the old number again (R835)
const actions = vi.hoisted(() => ({ approveInstallationRequest: vi.fn(), approveExistingUnits: vi.fn(), declineInstallationRequest: vi.fn() }));
vi.mock("../app/admin/jobs/actions", () => actions);
vi.mock("../app/admin/jobs/_components/jobs-header", () => ({ JobsTabs: () => null }));
vi.mock("@ac/web/lib/useUrlPatch", () => ({ useUrlPatch: () => vi.fn() }));
type Result = { ok: true; value: { made: number } } | ({ ok: false } & ActionFailure);
vi.mock("@ac/web/lib/useAction", () => ({
  useAction: () => [false, (fn: () => Promise<Result>, _ok: unknown, after?: () => void, failed?: (f: ActionFailure) => void) => {
    void fn().then((r) => { if (r.ok) after?.(); else failed?.(r); });
  }] as const,
}));

import { InstallationsView } from "../app/admin/jobs/_components/installations-view";
import type { InstallationsLive } from "../app/admin/jobs/_lib/load";

afterEach(cleanup);

type Row = InstallationsLive["rows"][number];
const row = (jobIds: string[]): Row => ({
  jobIds, id: "0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b", version: 1, number: "0193a1b2", place: "Home › Living", quantity: 3, model: "Daikin FTKF", withIot: false,
  status: "approved", statusLabel: "Approved", tone: "ok", firstTime: "—", note: null, declineReason: null, customerOrgId: "org-c",
  propertyId: "prop-1", modelId: "model-1", unitIds: [], pendingUnits: [], slots: [{ startAt: "2026-11-30T23:00:00Z", endAt: "2026-12-01T01:00:00Z" }], contactWindow: null, customer: "Demo Customer A",
});
const live = (r: Row): InstallationsLive => ({
  now: "2026-11-17T00:00:00Z", counts: { jobs: 0, plans: 0, contractors: 0 }, scope: scopeLists([], [], [], {}), units: [], q: {},
  canDecline: true, canApprove: true, status: "all", statuses: ["all", "submitted", "approved", "declined", "cancelled"], rows: [r],
  models: [{ id: "model-1", name: "Daikin FTKF" }], spaceOf: {},
});

describe("Installation request approval", () => {
  it("closes the dialog on a refusal and offers only the units still to make once the list is refreshed", async () => {
    actions.approveInstallationRequest.mockResolvedValue({ ok: false, code: "CONFLICT", messageKey: "error.conflict", fieldErrors: {} });
    const view = render(<InstallationsView live={live(row([]))} />);
    fireEvent.click(screen.getByRole("button", { name: /Make units and jobs/ }));
    fireEvent.click(screen.getByRole("button", { name: "Make 3 units" }));
    expect(await screen.findByText("The units could not be made; what was made stays in the list.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Make 3 units" })).toBeNull();
    view.rerender(<InstallationsView live={live(row(["job-1", "job-2"]))} />); // the action refreshed: 2 pairs were made
    fireEvent.click(screen.getByRole("button", { name: /Make units and jobs/ }));
    expect(screen.getByRole("button", { name: "Make 1 units" })).toBeTruthy();
    expect(screen.queryByText("The units could not be made; what was made stays in the list.")).toBeNull();
  });

  it("makes a job on each named existing aircon still without one, and no unit (DEC-113)", async () => {
    actions.approveExistingUnits.mockResolvedValue({ ok: true, value: { made: 1 } });
    const named: Row = { ...row(["job-1"]), quantity: 2, modelId: null, withIot: true, unitIds: ["u-1", "u-2"], pendingUnits: [{ id: "u-2", name: "Desk AC" }] };
    render(<InstallationsView live={live(named)} />);
    expect(screen.queryByRole("button", { name: /Make units and jobs/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Make jobs/ }));
    expect(screen.getByText("Desk AC")).toBeTruthy();
    expect(screen.getByText(/preferred times: 1 Dec, 7:00 – 9:00 am MYT/)).toBeTruthy(); // Kuala Lumpur's day, not UTC's
    expect(screen.queryByLabelText("Model")).toBeNull();
    fireEvent.change(screen.getByLabelText(/Work description/), { target: { value: "short" } });
    fireEvent.click(screen.getByRole("button", { name: "Make 1 jobs" }));
    expect(screen.getByText("Symptoms must be 10–2000 characters")).toBeTruthy();
    expect(actions.approveExistingUnits).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Work description/), { target: { value: "Fit the IoT device to the aircon" } });
    fireEvent.click(screen.getByRole("button", { name: "Make 1 jobs" }));
    await vi.waitFor(() => { expect(screen.queryByRole("dialog")).toBeNull(); });
    expect(actions.approveExistingUnits).toHaveBeenCalledWith({ symptom: "Fit the IoT device to the aircon", requestId: named.id, slots: named.slots, contactWindow: "", unitIds: ["u-2"] });
  });

  it("closes the existing-aircon dialog on a refusal with its reason", async () => {
    actions.approveExistingUnits.mockResolvedValue({ ok: false, code: "CONFLICT", messageKey: "error.conflict", fieldErrors: {} });
    render(<InstallationsView live={live({ ...row([]), quantity: 1, modelId: null, withIot: true, unitIds: ["u-1"], pendingUnits: [{ id: "u-1", name: "Lobby AC" }] })} />);
    fireEvent.click(screen.getByRole("button", { name: /Make jobs/ }));
    fireEvent.click(screen.getByRole("button", { name: "Make 1 jobs" }));
    await vi.waitFor(() => { expect(screen.queryByRole("dialog")).toBeNull(); });
    expect(screen.getByText("The units could not be made; what was made stays in the list.")).toBeTruthy();
  });
});
