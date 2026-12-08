import dns from "node:dns";
import { isIP } from "node:net";
import { Agent, fetch as undiciFetch } from "undici";
import { isBlockedIp } from "./ip";

export class FetchPolicyError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export const LIMITS = { maxBytes: 1_500_000, timeoutMs: 8_000, maxRedirects: 4 } as const;
const ALLOWED_TYPE = /^(text\/(html|plain|markdown)|application\/(xhtml\+xml|json))\b/i;

/** Static checks that need no network. Hostnames are additionally checked at connect time. */
export function assertSafeUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new FetchPolicyError("bad_url", "That is not a valid URL.");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new FetchPolicyError("bad_scheme", "Only http(s) URLs are allowed.");
  if (u.username || u.password) throw new FetchPolicyError("credentials", "URLs with embedded credentials are not allowed.");
  const port = u.port ? Number(u.port) : u.protocol === "https:" ? 443 : 80;
  if (port !== 80 && port !== 443) throw new FetchPolicyError("bad_port", "Only ports 80 and 443 are allowed.");
  const host = u.hostname.replace(/^\[|\]$/g, "").replace(/\.+$/, "").toLowerCase(); // "localhost." is localhost
  const isLiteral = isIP(host) !== 0;
  if (isLiteral) {
    if (isBlockedIp(host)) throw new FetchPolicyError("blocked_ip", "That address is private or reserved.");
  } else {
    const internal = host === "localhost" || /\.(localhost|local|internal|lan|home|corp|intranet)$/.test(host) || !host.includes(".");
    if (internal) throw new FetchPolicyError("blocked_host", "Internal hostnames are not allowed.");
  }
  return u;
}

/** DNS lookup that rejects if ANY resolved address is non-public. Runs on every connection, so a
 *  hostname that resolves to a public IP at check time cannot rebind to a private one at connect time. */
export function safeLookup(hostname: string, options: { family?: number; all?: boolean }, cb: (...args: unknown[]) => void): void {
  dns.lookup(hostname, { all: true, verbatim: true, family: options?.family ?? 0 }, (err, addrs) => {
    if (err) return cb(err);
    const list = addrs as dns.LookupAddress[];
    if (list.length === 0 || list.some((a) => isBlockedIp(a.address))) {
      return cb(new FetchPolicyError("blocked_ip", `"${hostname}" resolves to a private or reserved address.`));
    }
    if (options?.all) cb(null, list);
    else cb(null, list[0]!.address, list[0]!.family);
  });
}

type FetchFn = (url: string, init: Record<string, unknown>) => Promise<Response>;
export interface FetchDeps {
  fetch: FetchFn;
}

let agent: Agent | undefined;
const realDeps: FetchDeps = {
  fetch: (url, init) => {
    agent ??= new Agent({ connect: { lookup: safeLookup as never }, headersTimeout: LIMITS.timeoutMs, bodyTimeout: LIMITS.timeoutMs });
    return undiciFetch(url, { ...init, dispatcher: agent } as never) as unknown as Promise<Response>;
  },
};

export interface FetchedPage {
  url: string;
  contentType: string;
  text: string;
  truncated: boolean;
}

export async function safeFetchText(rawUrl: string, deps: FetchDeps = realDeps): Promise<FetchedPage> {
  let url = assertSafeUrl(rawUrl).toString();
  for (let hop = 0; hop <= LIMITS.maxRedirects; hop++) {
    let res: Response;
    try {
      res = await deps.fetch(url, {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(LIMITS.timeoutMs),
        headers: { "user-agent": "PreflightBot/0.1 (hackathon rules linter)", accept: "text/html,text/plain,text/markdown;q=0.9,*/*;q=0.1" },
      });
    } catch (e) {
      if (e instanceof FetchPolicyError) throw e;
      const cause = (e as { cause?: unknown }).cause;
      if (cause instanceof FetchPolicyError) throw cause;
      throw new FetchPolicyError("network", "The page could not be fetched.");
    }

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      await res.body?.cancel().catch(() => {});
      if (!loc) throw new FetchPolicyError("bad_redirect", "Redirect without a destination.");
      if (hop === LIMITS.maxRedirects) throw new FetchPolicyError("too_many_redirects", "Too many redirects.");
      url = assertSafeUrl(new URL(loc, url).toString()).toString(); // every hop is re-validated
      continue;
    }
    if (res.status < 200 || res.status >= 300) {
      await res.body?.cancel().catch(() => {});
      throw new FetchPolicyError("http_status", `The page answered with HTTP ${res.status}.`);
    }
    const contentType = res.headers.get("content-type") ?? "";
    if (!ALLOWED_TYPE.test(contentType)) {
      await res.body?.cancel().catch(() => {});
      throw new FetchPolicyError("content_type", "Only HTML, text, markdown or JSON pages are supported.");
    }

    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    let truncated = false;
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > LIMITS.maxBytes) {
          truncated = true;
          chunks.push(value.subarray(0, value.length - (total - LIMITS.maxBytes)));
          await reader.cancel().catch(() => {});
          break;
        }
        chunks.push(value);
      }
    }
    const raw = new TextDecoder("utf-8").decode(Buffer.concat(chunks));
    const text = /html|xml/i.test(contentType) ? htmlToText(raw) : raw;
    return { url, contentType, text, truncated };
  }
  throw new FetchPolicyError("too_many_redirects", "Too many redirects.");
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "-", mdash: "-", rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"' };

const RAW_TEXT_TAGS = new Set(["script", "style", "noscript", "template", "svg", "iframe", "head"]);
const BLOCK_CLOSERS = new Set(["p", "div", "li", "h1", "h2", "h3", "h4", "h5", "h6", "tr", "section", "article"]);
const isAsciiLetter = (c: number) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
const isNameChar = (c: number) => isAsciiLetter(c) || (c >= 48 && c <= 57) || c === 45;

/**
 * Single-pass HTML to text. Every index only moves forward and every indexOf search starts at or after the
 * cursor, so run time is linear in the input. (The earlier regex version was quadratic on unclosed tags.)
 * Unclosed comments and raw-text elements swallow the rest of the input, as a browser would.
 */
function stripTags(html: string): string {
  const lower = html.replace(/[A-Z]+/g, (m) => m.toLowerCase()); // ASCII-only, so indices stay aligned
  const lastGt = html.lastIndexOf(">");
  const out: string[] = [];
  let i = 0;
  let textFrom = 0;
  const flush = (to: number) => {
    if (to > textFrom) out.push(html.slice(textFrom, to));
  };
  while (i < html.length) {
    const lt = html.indexOf("<", i);
    if (lt === -1) break;
    const next = html.charCodeAt(lt + 1);
    if (html.startsWith("<!--", lt)) {
      flush(lt);
      const close = html.indexOf("-->", lt + 4);
      i = textFrom = close === -1 ? html.length : close + 3;
      out.push(" ");
      continue;
    }
    const closing = next === 47; // "/"
    const nameStart = lt + (closing ? 2 : 1);
    if (!(isAsciiLetter(html.charCodeAt(nameStart))) || lt > lastGt) {
      i = lt + 1; // a literal "<" (for example "a < b"), or no ">" anywhere after it
      continue;
    }
    let nameEnd = nameStart;
    while (nameEnd < html.length && isNameChar(html.charCodeAt(nameEnd))) nameEnd++;
    const name = lower.slice(nameStart, nameEnd);
    const gt = html.indexOf(">", nameEnd);
    flush(lt);
    let after = gt === -1 ? html.length : gt + 1;
    let sep = " ";
    if (!closing && RAW_TEXT_TAGS.has(name)) {
      const close = lower.indexOf(`</${name}`, after);
      if (close === -1) after = html.length;
      else {
        const closeGt = html.indexOf(">", close);
        after = closeGt === -1 ? html.length : closeGt + 1;
      }
    } else if (name === "br" || (closing && BLOCK_CLOSERS.has(name))) sep = "\n";
    out.push(sep);
    i = textFrom = after;
  }
  flush(html.length);
  return out.join("");
}

export function htmlToText(html: string): string {
  return stripTags(html)
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === "#") {
        const code = e[1]?.toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : " ";
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/[ \t\f\v\u00a0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
