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
