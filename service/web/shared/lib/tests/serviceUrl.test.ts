// IR945: a configured service address is used only when it is a plain http(s) base URL.
import { describe, expect, it } from "vitest";
import { coreApiUrl, serviceBase } from "@ac/web/lib/serviceUrl";

describe("service addresses", () => {
  it("takes an http(s) base URL, without its trailing slashes", () => {
    expect(serviceBase("http://localhost:8080/")).toBe("http://localhost:8080");
    expect(serviceBase("https://id.example.com/realms/ac//")).toBe("https://id.example.com/realms/ac");
    expect([coreApiUrl({}), coreApiUrl({ CORE_API_URL: "https://api.example.com" })]).toStrictEqual(["http://localhost:8080", "https://api.example.com"]);
  });
  it("refuses another scheme, credentials, a query or a fragment", () => {
    for (const raw of ["", "gateway:8080", "file:///etc/passwd", "ws://localhost", "https://user:pw@host", "https://user@host", "https://host/?", "https://host/?a=1", "https://host/#"]) {
      expect(() => serviceBase(raw), raw).toThrow(/not an http\(s\) base URL/);
    }
    expect(() => coreApiUrl({ CORE_API_URL: "https://evil@host" })).toThrow(/not an http\(s\) base URL/);
  });
});
