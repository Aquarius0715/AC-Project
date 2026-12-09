// @vitest-environment jsdom
import { pick } from "@ac/web/lib/tests/choose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ActionFailure } from "@ac/web/lib/actionMessage";

// An owner's structure dialogs on Units & locations (FR-C02, DEC-113): the local name and address checks, the input each
// one sends, the new ID it hands back, and the refusals it keeps on screen with their reasons
type Done<T> = { ok: true; value: T } | ({ ok: false } & ActionFailure);
const actions = vi.hoisted(() => ({
  addProperty: vi.fn<(kind: string, name: string, address: string) => Promise<Done<{ id: string }>>>(),
  addSpace: vi.fn<(input: unknown) => Promise<Done<{ id: string }>>>(),
  addUnit: vi.fn<(input: unknown) => Promise<Done<{ id: string }>>>(),
  removeLocation: vi.fn<(kind: string, id: string, version: number) => Promise<Done<null>>>(),
}));
vi.mock("../app/customer/properties/actions", () => actions);
const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const runs = vi.hoisted((): { toasts: string[] } => ({ toasts: [] }));
vi.mock("@ac/web/lib/useAction", () => ({
  useAction: () => [false, <T,>(fn: () => Promise<Done<T>>, ok: string | ((v: T) => string), after?: (v: T) => void, failed?: (f: ActionFailure) => void) => {
    void fn().then((r) => {
      if (r.ok) { runs.toasts.push(typeof ok === "string" ? ok : ok(r.value)); after?.(r.value); } else failed?.(r);
    });
  }] as const,
}));

import { AddLocationModal, AddPropertyModal, AddUnitModal, RemoveModal, type Place } from "../app/customer/properties/_components/structure-modals";

const refused = (messageKey: string): Done<never> => ({ messageKey, ok: false, code: "CONFLICT", fieldErrors: {} });
const dialog = () => within(screen.getByRole("dialog"));
const press = (name: string) => { fireEvent.click(dialog().getByRole("button", { name })); };
const label = (name: string) => dialog().getByLabelText((content) => content.startsWith(name));
const type = (name: string, value: string) => { fireEvent.change(label(name), { target: { value } }); };
const home: Place = { propertyId: "p-home", spaceId: null, where: "Home", parentKind: "property" };
const hall: Place = { propertyId: "p-home", spaceId: "s-hall", where: "Home › 1F › Hall", parentKind: "area" };

beforeEach(() => {
  runs.toasts = [];
  router.refresh.mockReset();
  for (const f of Object.values(actions)) f.mockReset();
});
afterEach(cleanup);

describe("AddPropertyModal", () => {
  it("checks the name and address, sends the kind, and hands back the new property", async () => {
    const onClose = vi.fn();
    const onAdded = vi.fn();
    actions.addProperty.mockResolvedValue({ ok: true, value: { id: "p-new" } });
    render(<AddPropertyModal onClose={onClose} onAdded={onAdded} />);
    press("Add property");
    expect(dialog().getByText("1–120 characters")).toBeDefined();
    type("Address (optional)", "x".repeat(501));
    type("Name", "Villa");
    press("Add property");
    expect(dialog().getByText("Up to 500 characters")).toBeDefined();
    expect(actions.addProperty).not.toHaveBeenCalled();
    type("Address (optional)", "Jl. Melati 3");
    fireEvent.change(label("Type"), { target: { value: "office" } });
    press("Add property");
    await waitFor(() => { expect(onAdded).toHaveBeenCalledWith("p-new"); });
    expect(actions.addProperty).toHaveBeenCalledWith("office", "Villa", "Jl. Melati 3");
    expect(onClose).toHaveBeenCalled();
    expect(runs.toasts).toStrictEqual(["“Villa” added"]);
  });

  it("keeps the input when a sibling has the name", async () => {
    actions.addProperty.mockResolvedValue(refused("error.duplicateSiblingName"));
    render(<AddPropertyModal onClose={vi.fn()} onAdded={vi.fn()} />);
    type("Name", "Home");
    press("Add property");
    await waitFor(() => { expect(dialog().getByText("“Home” already exists there — choose another name. Your input is kept.")).toBeDefined(); });
    expect(label("Name")).toHaveProperty("value", "Home");
  });
});

describe("AddLocationModal", () => {
  it("offers a floor under a property and a room under an area, and sends the parent", async () => {
    const onAdded = vi.fn();
    actions.addSpace.mockResolvedValue({ ok: true, value: { id: "s-new" } });
    const { rerender } = render(<AddLocationModal place={home} onClose={vi.fn()} onAdded={onAdded} />);
    expect(label("Type")).toHaveProperty("value", "floor");
    rerender(<AddLocationModal key="hall" place={hall} onClose={vi.fn()} onAdded={onAdded} />);
    expect(label("Type")).toHaveProperty("value", "room");
    expect(dialog().getByText("Home › 1F › Hall")).toBeDefined();
    type("Name", " Study ");
    press("Add location");
    await waitFor(() => { expect(onAdded).toHaveBeenCalledWith("s-new"); });
    expect(actions.addSpace).toHaveBeenCalledWith({ propertyId: "p-home", parentSpaceId: "s-hall", kind: "room", name: " Study " });
  });

  it("says a bad name the server refused, and clears it on typing", async () => {
    actions.addSpace.mockResolvedValue({ ok: false, code: "VALIDATION", messageKey: "error.validation", fieldErrors: { name: "error.length" } });
    render(<AddLocationModal place={home} onClose={vi.fn()} onAdded={vi.fn()} />);
    type("Name", "1F");
    press("Add location");
    await waitFor(() => { expect(dialog().getByText("1–120 characters")).toBeDefined(); });
    type("Name", "2F");
    expect(dialog().queryByText("1–120 characters")).toBeNull();
  });
});

describe("AddUnitModal", () => {
  const models = [{ id: "cap-1", label: "Daikin FTKF" }];

  it("needs a name and a model, sends both for the place, and closes", async () => {
    const onClose = vi.fn();
    actions.addUnit.mockResolvedValue({ ok: true, value: { id: "u-new" } });
    render(<AddUnitModal place={hall} models={models} onClose={onClose} />);
    press("Add aircon");
    expect(dialog().getByText("1–120 characters")).toBeDefined();
    expect(dialog().getByText("Choose a model")).toBeDefined(); // the error; the empty field says it as its placeholder
    type("Name", "Hall AC");
    await pick(label("Model"), "cap-1");
    press("Add aircon");
    await waitFor(() => { expect(onClose).toHaveBeenCalled(); });
    expect(actions.addUnit).toHaveBeenCalledWith({ propertyId: "p-home", spaceId: "s-hall", displayName: "Hall AC", modelId: "cap-1" });
  });

  it("says a model that left the register, and a sibling with the name", async () => {
    actions.addUnit.mockResolvedValueOnce({ ok: false, code: "VALIDATION", messageKey: "error.validation", fieldErrors: { modelId: "error.unknownModel" } })
      .mockResolvedValueOnce(refused("error.duplicateSiblingName"));
    render(<AddUnitModal place={home} models={models} onClose={vi.fn()} />);
    type("Name", "Hall AC");
    await pick(label("Model"), "cap-1");
    press("Add aircon");
    await waitFor(() => { expect(dialog().getByText("This model is no longer in the register — choose another.")).toBeDefined(); });
    press("Add aircon");
    await waitFor(() => { expect(dialog().getByText("“Hall AC” already exists there — choose another name. Your input is kept.")).toBeDefined(); });
    expect(dialog().queryByText("This model is no longer in the register — choose another.")).toBeNull();
  });
});

describe("RemoveModal", () => {
  const room = { kind: "space" as const, id: "s-bed", version: 2, name: "Bedroom", where: "Bedroom · Room in Home" };

  it("removes at the version and tells the panel", async () => {
    const onRemoved = vi.fn();
    const onClose = vi.fn();
    actions.removeLocation.mockResolvedValue({ ok: true, value: null });
    render(<RemoveModal r={room} onClose={onClose} onRemoved={onRemoved} />);
    expect(dialog().getByText("The place leaves your list. This can’t be undone.")).toBeDefined();
    press("Remove");
    await waitFor(() => { expect(onRemoved).toHaveBeenCalled(); });
    expect(actions.removeLocation).toHaveBeenCalledWith("space", "s-bed", 2);
    expect(onClose).toHaveBeenCalled();
    expect(runs.toasts).toStrictEqual(["“Bedroom” removed"]);
  });

  it.each([
    ["error.notEmpty", "space", "It still has rooms or aircons in it — remove them first."],
    ["error.unitInUse", "unit", "This aircon has a contract, jobs or device history, so it stays. Contact HQ if it was removed."],
    ["error.locationRequested", "space", "An installation request for this place is waiting for HQ — cancel it under Installations first."],
    ["error.versionConflict", "unit", "Someone changed this AC in the meantime — the page now shows its current name. Your input is kept."],
    ["error.versionConflict", "space", "Someone renamed it in the meantime — the tree now shows the current name. Your input is kept."],
  ] as const)("a refusal %s of a %s stays in the dialog, re-reads the page and turns Remove off", async (key, kind, text) => {
    const onRemoved = vi.fn();
    actions.removeLocation.mockResolvedValue(refused(key));
    render(<RemoveModal r={{ ...room, kind }} onClose={vi.fn()} onRemoved={onRemoved} />);
    press("Remove");
    await waitFor(() => { expect(dialog().getByText(text)).toBeDefined(); });
    expect(router.refresh).toHaveBeenCalled();
    expect(dialog().getByRole("button", { name: "Remove" })).toHaveProperty("disabled", true);
    expect(onRemoved).not.toHaveBeenCalled();
  });

  it("an unknown refusal leaves the dialog as it was", async () => {
    actions.removeLocation.mockResolvedValue(refused("error.unavailable"));
    render(<RemoveModal r={{ ...room, kind: "unit", name: "Porch AC" }} onClose={vi.fn()} onRemoved={vi.fn()} />);
    expect(dialog().getByText("The aircon leaves your list. This can’t be undone.")).toBeDefined();
    press("Remove");
    await waitFor(() => { expect(router.refresh).toHaveBeenCalled(); });
    expect(dialog().getByRole("button", { name: "Remove" })).toHaveProperty("disabled", false);
  });
});
