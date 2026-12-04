"use server";

// Server Actions of the customer Units & locations screen (FR-C02, FR-C14). Each one is a public endpoint: the DAL
// verifies the session and the Core API authorizes it (client:self-customer for renames, client:self-customer:owner for
// adding and removing, DEC-113, client:control.execute for commands) and checks the version.
import { refresh } from "next/cache";
import { coreOp } from "@ac/web/lib/dal";
import { actionFailure } from "@ac/web/lib/actionFailure";
import type { ApiCommand, ApiUnitDetail, UnitAction } from "@ac/web/lib/units";

export type ActionResult<T = null> = { ok: true; value: T } | { ok: false; messageKey: string; code: string; fieldErrors: Record<string, string>; retryAfterSeconds?: number | null };
const failure = (e: unknown): ActionResult<never> => actionFailure(e);

/** locations.rename: only the name changes (trimmed 1–120, unique among siblings, IR109). */
export async function renameLocation(kind: "property" | "space" | "unit", id: string, version: number, name: string): Promise<ActionResult> {
  try {
    await coreOp("locations.rename", { target: { kind, id }, name: name.trim() }, { write: true, expectedVersion: version });
    return { ok: true, value: null };
  } catch (error) {
    return failure(error);
  } finally {
    refresh();
  }
}
/** A location or aircon an owner adds (DEC-113): its new ID, which the tree selects. */
interface Added { id: string }
type LocationKind = "property" | "space" | "unit";

/** locations.addProperty: a home or office of the caller's customer, with an optional address. */
export async function addProperty(kind: "home" | "office", name: string, address: string): Promise<ActionResult<Added>> {
  try {
    const added = await coreOp<Added>("locations.addProperty", { kind, name: name.trim(), address: address.trim() || null }, { write: true });
    return { ok: true, value: { id: added.id } };
  } catch (error) {
    return failure(error);
  }
}

/** locations.addSpace: a floor, area, room or space under the property (parent null) or one of its spaces. */
export async function addSpace(input: { propertyId: string; parentSpaceId: string | null; kind: "floor" | "area" | "room" | "space"; name: string }): Promise<ActionResult<Added>> {
  try {
    const added = await coreOp<Added>("locations.addSpace", { ...input, name: input.name.trim() }, { write: true });
    return { ok: true, value: { id: added.id } };
  } catch (error) {
    return failure(error);
  }
}

/** locations.addUnit: an installed aircon with no device in the property (space null) or a space, its model from HQ's register. */
export async function addUnit(input: { propertyId: string; spaceId: string | null; displayName: string; modelId: string }): Promise<ActionResult<Added>> {
  try {
    const added = await coreOp<Added>("locations.addUnit", { ...input, displayName: input.displayName.trim() }, { write: true });
    return { ok: true, value: { id: added.id } };
  } catch (error) {
    return failure(error);
  }
}

/** locations.remove at the shown version: an empty property or space is archived, an aircon without history deleted. */
export async function removeLocation(kind: LocationKind, id: string, version: number): Promise<ActionResult> {
  try {
    await coreOp("locations.remove", { target: { kind, id } }, { write: true, expectedVersion: version });
    return { ok: true, value: null };
  } catch (error) {
    return failure(error);
  }
}

/** One commands.create for one AC and setting with its current unit version and its own idempotency key (FR-C14);
the browser follows the command with commands.get through the BFF. */
export async function sendCommand(unitId: string, action: UnitAction): Promise<ActionResult<ApiCommand>> {
  try {
    const unit = await coreOp<ApiUnitDetail>("units.get", { id: unitId });
    return { ok: true, value: await coreOp<ApiCommand>("commands.create", { unitId, action, expectedUnitVersion: unit.version }, { write: true, idempotencyKey: crypto.randomUUID() }) };
  } catch (error) {
    return failure(error);
  }
}
