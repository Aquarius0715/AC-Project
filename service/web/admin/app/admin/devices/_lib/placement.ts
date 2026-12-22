import type { ApiIoTModel } from "@ac/web/lib/devices";
import type { ApiUnitDetail } from "@ac/web/lib/units";

/** The unit a device is on or planned for, as units.get answers it: with its customer organization and property. */
export type PlacedUnit = ApiUnitDetail & { customerOrgId: string; propertyId: string };

/** Where a device is installed (IR1058): the customer, the property, the room (the spaces under the property, "1F ›
Study") and the AC unit, each with the id its screen opens by; planned while the device is not bound yet. The customer
id is null when the session may not read the customers (the name then stays a plain text). */
export interface DevicePlace {
  customer: { id: string | null; name: string } | null;
  property: { id: string; name: string };
  space: { id: string; path: string } | null;
  unit: { id: string; name: string };
  planned: boolean;
}

/** A device's two models, labelled apart (IR1058): the IoT model it was registered with, and the aircon model of its unit. */
export interface DeviceModels {
  iot: { id: string; label: string } | null;
  ac: { id: string; label: string } | null;
}

/** "Manufacturer Model v3": an IoT model at the version a device was registered with (the model's own when not recorded). */
export function iotModelLabel(models: readonly ApiIoTModel[], id: string | null | undefined, version: number | null | undefined): string | null {
  const m = id ? models.find((k) => k.id === id) : undefined;
  return m ? `${m.manufacturer} ${m.model} v${String(version ?? m.version)}` : null;
}

/** The place of the unit: its customer found by organization in `customers` (null: not readable). */
export function devicePlace(unit: PlacedUnit, customers: readonly { id: string; name: string; organizationId: string }[] | null, planned: boolean): DevicePlace {
  const [property = "", ...spaces] = unit.location.pathLabels;
  const customer = customers?.find((c) => c.organizationId === unit.customerOrgId);
  return {
    customer: customer ? { id: customer.id, name: customer.name } : null,
    property: { id: unit.propertyId, name: property },
    space: unit.spaceId && spaces.length > 0 ? { id: unit.spaceId, path: spaces.join(" › ") } : null,
    unit: { id: unit.id, name: unit.displayName },
    planned,
  };
}

/** The device's IoT model and its unit's aircon model. */
export function deviceModels(models: readonly ApiIoTModel[], device: { iotModelId?: string | null; iotModelVersion?: number | null }, unit: PlacedUnit | null): DeviceModels {
  const label = iotModelLabel(models, device.iotModelId, device.iotModelVersion);
  return {
    iot: label && device.iotModelId ? { id: device.iotModelId, label } : null,
    ac: unit ? { id: unit.modelId, label: `${unit.capabilities.manufacturer} ${unit.capabilities.model} v${String(unit.capabilityVersion)}` } : null,
  };
}

/** The units page of a place: the customer, its property, its room or its unit (the keys the units page reads). */
export const placeHref = (customerId: string, key?: "propertyId" | "locationId" | "unitId", id?: string) =>
  `/admin/units?customerId=${encodeURIComponent(customerId)}${key && id ? `&${key}=${encodeURIComponent(id)}` : ""}`;
