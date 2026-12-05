import path from "node:path";
import type { NextConfig } from "next";

// Technician web app (technician): one Next.js app per entry point (IR178, service/web/technician). Shared code comes from the @ac/web workspace
// package (Next.js docs: transpilePackages for monorepo packages); tracing starts at the workspace root so the
// standalone server includes it.
const nextConfig: NextConfig = {
  env: {
    AC_APP_ROLE: "technician", // this app's role (session cookie name, sign-in checks)
    AC_APP_VERSION: process.env.APP_VERSION ?? "dev", // the build (the image's APP_VERSION argument): the reload offer after a deployment (IR856)
  },
  output: "standalone", // self-contained server bundle for the Docker image (container design §3)
  poweredByHeader: false, // no X-Powered-By: Next.js on responses (it names the framework to attackers)
  transpilePackages: ["@ac/web"],
  outputFileTracingRoot: path.join(__dirname, ".."),
  turbopack: { root: path.join(__dirname, "..") },
  // the security headers of network architecture §6 on every response (IR354); the page CSP comes from proxy.ts
  headers: () => Promise.resolve([{ source: "/:path*", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "X-Frame-Options", value: "DENY" },
      // the apps use none of these browser features, so a page cannot ask for them even if a script were injected
      // (IR383); the simulated QR camera needs no camera. A real scanner would allow camera=(self) on its app only.
      // Geolocation is this app's own: the site check-in reads the device's fix (DEC-109, IR825)
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self), payment=(), usb=(), display-capture=()" },
    ] }, {
      // the BFF answers carry the session and Core API data: never stored by the browser, as the gateway's (IR407, IR434)
      source: "/bff/:path*", headers: [{ key: "Cache-Control", value: "no-store" }],
    }, {
      // HSTS on every answer that came over HTTPS through the edge, the static files and the BFF too; proxy.ts adds it to
      // the pages (IR1029)
      source: "/:path*", has: [{ type: "header", key: "x-forwarded-proto", value: "https" }],
      headers: [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }],
    }]),
  // report photos and the sign-off reach the Server Actions as files (JPEG/PNG up to 5 MiB, DD-T09 / DD-T15)
  experimental: { serverActions: { bodySizeLimit: "12mb" } },
};

export default nextConfig;
