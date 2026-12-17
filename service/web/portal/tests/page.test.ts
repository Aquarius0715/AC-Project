import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import PortalPage from "@/app/page";

vi.mock("next/server", () => ({ connection: () => Promise.resolve() }));
vi.mock("next/headers", () => ({ headers: () => Promise.resolve(new Headers({ host: "localhost:3004" })) }));

afterEach(() => { vi.unstubAllEnvs(); });

describe("the service portal", () => {
  it("renders the public sign-in addresses with their service names and descriptions", async () => {
    vi.stubEnv("CUSTOMER_WEB_URL", "http://localhost:3000");
    vi.stubEnv("ADMIN_WEB_URL", "http://localhost:3003");
    const markup = renderToStaticMarkup(await PortalPage());
    expect(markup).toContain('aria-labelledby="g-apps"');
    expect(markup).toContain('href="http://localhost:3000/login"');
    expect(markup).toContain("Units, alerts, maintenance, billing");
    expect(markup).toContain('href="http://localhost:3003/login"');
    expect(markup).toContain("HQ Admin");
  });
});
