import { describe, expect, it } from "vitest";
import { HSTS } from "@ac/web/lib/securityHeaders";
import nextConfig from "../next.config";

describe("the headers of every answer", () => {
  it("carry HSTS on whatever came over HTTPS through the edge, the static files too (IR1029)", async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    const hsts = rules.filter((r) => r.headers.some((h) => h.key === "Strict-Transport-Security"));
    expect(hsts).toStrictEqual([{ source: "/:path*", has: [{ type: "header", key: "x-forwarded-proto", value: "https" }], headers: [{ key: "Strict-Transport-Security", value: HSTS }] }]);
  });
});
