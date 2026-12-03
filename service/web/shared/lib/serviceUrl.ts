// The addresses of the services the BFF calls, as the environment configures them (IR945): the Core API, the identity
// provider's server-to-server address and the gateway the portal relays. A configured address is used only when it is a
// plain http(s) base URL: no user name or password, query or fragment, so a mistaken or altered setting cannot make the
// server send its requests, and the users' tokens with them, somewhere it can name only in part.

/** Whether `raw` is an http(s) base URL without credentials, query or fragment. */
export function isValidServiceUrl(raw: string): boolean {
  if (!URL.canParse(raw)) return false;
  const u = new URL(raw);
  const web = u.protocol === "http:" || u.protocol === "https:";
  // "?" and "#" are checked on the text: an empty query or fragment leaves search and hash empty
  return web && `${u.username}${u.password}` === "" && !/[?#]/.test(raw);
}

/** `raw` without its trailing slashes; throws when it is not a service URL (the request is not sent). */
export function serviceBase(raw: string): string {
  if (!isValidServiceUrl(raw)) throw new Error("a configured service address is not an http(s) base URL");
  let end = raw.length;
  while (end > 0 && raw[end - 1] === "/") end--;
  return raw.slice(0, end);
}

/** The Core API's base URL (CORE_API_URL; the local gateway by default). */
export const coreApiUrl = (env: Readonly<Record<string, string | undefined>> = process.env): string => serviceBase(env.CORE_API_URL ?? "http://localhost:8080");
