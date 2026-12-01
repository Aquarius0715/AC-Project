// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const nav = vi.hoisted(() => ({ push: vi.fn<(href: string) => void>() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: nav.push }) }));

import { FindRoom } from "../app/customer/(overview)/_components/find-room";

afterEach(() => { cleanup(); nav.push.mockClear(); });

// The Overview's room search (IR901): Enter opens Units & locations with the search; an empty one goes nowhere.
describe("FindRoom", () => {
  it("opens Units & locations with the trimmed search, and nothing for blanks", () => {
    render(<FindRoom />);
    const form = screen.getByRole("search", { name: "Find a room or AC…" });
    fireEvent.submit(form);
    fireEvent.change(screen.getByPlaceholderText("Find a room or AC…"), { target: { value: " ".repeat(3) } });
    fireEvent.submit(form);
    expect(nav.push).not.toHaveBeenCalled();
    fireEvent.change(screen.getByPlaceholderText("Find a room or AC…"), { target: { value: " meeting room " } });
    fireEvent.submit(form);
    expect(nav.push).toHaveBeenCalledWith("/customer/properties?search=meeting%20room");
    // what is typed stays the search: "&" and "=" cannot add another key to the URL
    fireEvent.change(screen.getByPlaceholderText("Find a room or AC…"), { target: { value: "x&unitIds=u-9" } });
    fireEvent.submit(form);
    expect(nav.push).toHaveBeenLastCalledWith("/customer/properties?search=x%26unitIds%3Du-9");
  });
});
