import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { redirect } from "next/navigation";
import { LoginScreen } from "@ac/web/screens/auth/login/page";
import { ROLE_KEY } from "@ac/web/lib/nav";

vi.mock("next/navigation", () => ({ redirect: vi.fn(() => { throw new Error("redirect"); }) }));
vi.mock("@ac/web/lib/dal", () => ({ coreDisplay: () => Promise.resolve({ locale: "en" }) }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.removeItem(ROLE_KEY);
});

describe("the sign-in screen", () => {
  it("continues to the identity provider without an intermediate screen for a normal sign-in", async () => {
    await expect(LoginScreen({ appRole: "client", api: true })).rejects.toThrow("redirect");
    expect(redirect).toHaveBeenCalledWith("/bff/auth/login?returnTo=%2Fcustomer");
  });

  it("shows a successful sign-out and preserves the return address when signing in again", async () => {
    render(await LoginScreen({ appRole: "admin", api: true, params: { signedOut: "1", reauth: "1", returnTo: ["/admin/energy", "/admin"] } }));
    expect(screen.getByRole("status").textContent).toContain("You signed out.");
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/bff/auth/login?returnTo=%2Fadmin%2Fenergy&reauth=1");
  });

  it("announces an error in place of the signed-out message and lets the user switch accounts", async () => {
    render(await LoginScreen({ appRole: "contractor", api: true, params: { error: "role", signedOut: "1" } }));
    expect(screen.getByRole("alert").textContent).toContain("This account belongs to another AC Project service");
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("link", { name: "Sign in with another account" }).getAttribute("href")).toBe("/bff/auth/login?returnTo=%2Fpartner&reauth=1");
    expect(screen.getByText(/change the e-mail address/)).toBeDefined();
  });

  it("opens the demo with the chosen role even when browser storage is blocked", async () => {
    render(await LoginScreen({ appRole: "technician", api: false }));
    const link = screen.getByRole("link", { name: "Continue" });
    link.addEventListener("click", (event) => { event.preventDefault(); }); // jsdom checks the click handler and the link's target
    expect(link.getAttribute("href")).toBe("/technician");
    fireEvent.click(link);
    expect(localStorage.getItem(ROLE_KEY)).toBe("technician");
    localStorage.removeItem(ROLE_KEY);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Storage is blocked"); });
    fireEvent.click(link);
    expect(localStorage.getItem(ROLE_KEY)).toBeNull();
    expect(link.getAttribute("href")).toBe("/technician");
  });
});
