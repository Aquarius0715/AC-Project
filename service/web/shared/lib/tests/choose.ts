// Choosing in a search select (IR1041) the way a person does: the input opens the list, and a click on the option whose
// text starts with `label` (its details may follow) chooses it. Its text in the input is what a select's value was.
import { fireEvent, screen, within } from "@testing-library/react";

export async function choose(input: HTMLElement, label: string): Promise<void> {
  fireEvent.keyDown(input, { key: "ArrowDown" });
  const name = input.getAttribute("aria-label");
  const list = await screen.findByRole("listbox", name === null ? {} : { name });
  fireEvent.click(within(list).getAllByRole("option").find((o) => o.textContent.startsWith(label)) ?? list);
}

/** The labels a search select lists, in order (its groups' headings left out). */
export async function listed(input: HTMLElement): Promise<string[]> {
  fireEvent.keyDown(input, { key: "ArrowDown" });
  const name = input.getAttribute("aria-label");
  const list = await screen.findByRole("listbox", name === null ? {} : { name });
  // an option with details holds its label in the first line
  const options = within(list).getAllByRole("option").map((o) => o.querySelector(":scope .flex-col > span:first-child")?.textContent ?? o.textContent);
  fireEvent.keyDown(input, { key: "Escape" });
  return options;
}

/** A select's new value, as `fireEvent.change` set it: on a search select the option with that id is chosen. */
export async function pick(control: HTMLElement, value: string): Promise<void> {
  if (control.dataset.value === undefined) { // a native select, or another control
    fireEvent.change(control, { target: { value } });
    return;
  }
  fireEvent.keyDown(control, { key: "ArrowDown" });
  const name = control.getAttribute("aria-label");
  const list = await screen.findByRole("listbox", name === null ? {} : { name });
  const option = within(list).getAllByRole("option").find((o) => o.dataset.value === value);
  if (!option) throw new Error(`no option ${value} in ${name ?? "the list"}`);
  fireEvent.click(option);
}

/** A select's value: on a search select the id of its chosen option. */
export function chosen(control: HTMLElement): string {
  if (control instanceof HTMLSelectElement) return control.value;
  return control.dataset.value ?? (control instanceof HTMLInputElement ? control.value : "");
}

/** A search select's groups as its list shows them: each heading with the labels of its options. */
export async function groupsOf(input: HTMLElement): Promise<[string, string[]][]> {
  fireEvent.keyDown(input, { key: "ArrowDown" });
  const name = input.getAttribute("aria-label");
  const list = await screen.findByRole("listbox", name === null ? {} : { name });
  const groups = within(list).getAllByRole("group").map((g): [string, string[]] => [
    g.querySelector("[data-slot=combobox-label]")?.textContent ?? "",
    within(g).getAllByRole("option").map((o) => o.querySelector(":scope .flex-col > span:first-child")?.textContent ?? o.textContent),
  ]);
  fireEvent.keyDown(input, { key: "Escape" });
  return groups;
}
