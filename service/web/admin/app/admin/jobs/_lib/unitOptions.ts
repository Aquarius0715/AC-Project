import type { SelectOption } from "@ac/web/components/ui";

/** The units of the job and plan forms as search-select options (IR1041): under their customer, with their place on
the second line, so typing a customer or a place finds its units. */
export function unitOptions(units: readonly { id: string; name: string; customer: string; place?: string }[]): SelectOption[] {
  return units.map((u) => ({ id: u.id, label: u.name, group: u.customer, ...(u.place && { detail: u.place }) }));
}
