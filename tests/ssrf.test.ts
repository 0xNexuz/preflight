import dns from "node:dns";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isBlockedIp } from "../netlify/lib/ip";
import { FetchPolicyError, LIMITS, assertSafeUrl, htmlToText, safeFetchText, safeLookup, type FetchDeps } from "../netlify/lib/safe-fetch";

afterEach(() => vi.restoreAllMocks());

describe("IP classification", () => {
  it.each([
    "127.0.0.1", "127.255.255.254", "0.0.0.0", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254",
    "100.64.0.1", "224.0.0.1", "255.255.255.255", "::1", "::", "fe80::1", "fc00::1", "fd12:3456::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:169.254.169.254", "not-an-ip",
    // embedded-IPv4 transition ranges found by the audit (6to4, SIIT, NAT64, IPv4-compatible)
    "2002:7f00:1::1", "2002:a9fe:a9fe::1", "2002:0a00:0001::1", "::ffff:0:7f00:1", "::ffff:0:a9fe:a9fe", "64:ff9b::7f00:1", "64:ff9b:1::1", "::7f00:1", "::127.0.0.1",
  ])("blocks %s", (ip) => expect(isBlockedIp(ip)).toBe(true));
  it.each(["8.8.8.8", "1.1.1.1", "93.184.216.34", "172.32.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8", "2a00:1450:4009:81f::200e", "2620:fe::fe"])("allows public %s", (ip) => expect(isBlockedIp(ip)).toBe(false));
});

describe("assertSafeUrl", () => {
  it.each([
    "http://127.0.0.1/", "http://localhost/", "http://LOCALHOST./x", "http://169.254.169.254/latest/meta-data/", "http://2130706433/", "http://0x7f.0.0.1/",
    "http://017700000001/", "http://[::1]/", "http://[::ffff:127.0.0.1]/", "http://[::ffff:7f00:1]/", "http://10.0.0.5/", "http://0/", "http://100.64.0.1/",
    "http://metadata.google.internal/", "http://intranet/", "http://printer.local/", "ftp://example.com/", "file:///etc/passwd", "javascript:alert(1)",
    "http://user:pw@example.com/", "https://example.com:8443/", "http://example.com:22/", "not a url",
  ])("rejects %s", (u) => expect(() => assertSafeUrl(u)).toThrow(FetchPolicyError));
  it.each(["https://example.com/rules", "http://example.com:80/x", "https://sub.example.co.uk/a?b=c"])("accepts %s", (u) => expect(() => assertSafeUrl(u)).not.toThrow());
});

const lookup = (host: string, opts: { all?: boolean } = {}) =>
  new Promise<unknown>((resolve, reject) => safeLookup(host, opts, (err, ...rest) => (err ? reject(err) : resolve(rest))));

describe("connect-time DNS validation (anti-rebinding)", () => {
  it("rejects a hostname that really resolves to loopback", async () => {
    await expect(lookup("localhost")).rejects.toBeInstanceOf(FetchPolicyError);
  });
  it("ATTACK: rejects mixed record sets where one address is private", async () => {
    vi.spyOn(dns, "lookup").mockImplementation(((_h: string, _o: unknown, cb: (...a: unknown[]) => void) =>
      cb(null, [{ address: "93.184.216.34", family: 4 }, { address: "10.0.0.1", family: 4 }])) as never);
    await expect(lookup("evil.example.com", { all: true })).rejects.toBeInstanceOf(FetchPolicyError);
  });
  it("ATTACK: rejects a public-looking name that resolves to the cloud metadata address", async () => {
    vi.spyOn(dns, "lookup").mockImplementation(((_h: string, _o: unknown, cb: (...a: unknown[]) => void) => cb(null, [{ address: "169.254.169.254", family: 4 }])) as never);
    await expect(lookup("rebind.example.com")).rejects.toBeInstanceOf(FetchPolicyError);
  });
  it("passes an all-public record set", async () => {
    vi.spyOn(dns, "lookup").mockImplementation(((_h: string, _o: unknown, cb: (...a: unknown[]) => void) => cb(null, [{ address: "93.184.216.34", family: 4 }])) as never);
    await expect(lookup("ok.example.com")).resolves.toEqual(["93.184.216.34", 4]);
  });
});

const fakeFetch = (responses: Response[]): { deps: FetchDeps; calls: string[] } => {
  const calls: string[] = [];
  return {
    calls,
    deps: {
      fetch: async (url) => {
        calls.push(url);
        const r = responses.shift();
        if (!r) throw new Error("unexpected extra request");
        return r;
      },
    },
  };
};
const redirect = (to: string) => new Response(null, { status: 302, headers: { location: to } });
const html = (body: string, type = "text/html; charset=utf-8") => new Response(body, { status: 200, headers: { "content-type": type } });

describe("safeFetchText policy", () => {
  it("ATTACK: a redirect into the metadata IP is refused and never requested", async () => {
    const f = fakeFetch([redirect("http://169.254.169.254/latest/meta-data/")]);
    await expect(safeFetchText("https://example.com/rules", f.deps)).rejects.toMatchObject({ code: "blocked_ip" });
    expect(f.calls).toEqual(["https://example.com/rules"]);
  });
  it("ATTACK: a redirect to localhost by name is refused", async () => {
    const f = fakeFetch([redirect("http://localhost:80/admin")]);
    await expect(safeFetchText("https://example.com/", f.deps)).rejects.toMatchObject({ code: "blocked_host" });
  });
  it("follows safe relative redirects and returns text", async () => {
    const f = fakeFetch([redirect("/rules/2026"), html("<html><body><p>Deadline: Dec 14</p></body></html>")]);
    const page = await safeFetchText("https://example.com/rules", f.deps);
    expect(f.calls[1]).toBe("https://example.com/rules/2026");
    expect(page.text).toBe("Deadline: Dec 14");
  });
  it("stops redirect loops", async () => {
    const f = fakeFetch(Array.from({ length: LIMITS.maxRedirects + 2 }, () => redirect("https://example.com/again")));
    await expect(safeFetchText("https://example.com/", f.deps)).rejects.toMatchObject({ code: "too_many_redirects" });
  });
  it("rejects non-text content types and non-2xx statuses", async () => {
    await expect(safeFetchText("https://example.com/a.png", fakeFetch([html("x", "image/png")]).deps)).rejects.toMatchObject({ code: "content_type" });
    await expect(safeFetchText("https://example.com/missing", fakeFetch([new Response("no", { status: 404, headers: { "content-type": "text/html" } })]).deps)).rejects.toMatchObject({ code: "http_status" });
  });
  it("ATTACK: an oversized body is cut at the byte cap instead of buffered whole", async () => {
    const big = "a".repeat(LIMITS.maxBytes * 2);
    const page = await safeFetchText("https://example.com/big", fakeFetch([html(big, "text/plain")]).deps);
    expect(page.truncated).toBe(true);
    expect(page.text.length).toBeLessThanOrEqual(LIMITS.maxBytes);
  });
});

describe("htmlToText", () => {
  it("drops scripts, styles and comments and decodes entities", () => {
    const out = htmlToText(`<style>.x{}</style><script>steal()</script><!-- hidden --><h1>Rules &amp; Prizes</h1><p>Due&nbsp;Dec&#32;14</p>`);
    expect(out).toBe("Rules & Prizes\nDue Dec 14");
    expect(out).not.toMatch(/steal|hidden/);
  });

  it("keeps block structure, literal less-than signs and mixed-case tags", () => {
    expect(htmlToText("<DIV>One<br>Two</DIV><p>a < b and c > d</p><SCRIPT>x()</SCRIPT>End")).toBe("One\nTwo\na < b and c > d\nEnd");
    expect(htmlToText("<header>Keep me</header><head><title>gone</title></head>")).toBe("Keep me");
  });

  it("an unclosed comment or raw-text element swallows the rest, like a browser", () => {
    expect(htmlToText("before<!-- never closed. Deadline: Dec 14")).toBe("before");
    expect(htmlToText("before<script>never closed. Deadline: Dec 14")).toBe("before");
  });

  // Regression for the audit finding: the old regex stripper was quadratic (6.3 s at 320 KB). Linear now.
  // The bound is generous (the fix runs in single-digit milliseconds) so slow CI machines do not flake.
  it.each([
    ["unclosed <script", "<script ".repeat(40_000)],
    ["unclosed comment opener", "<!-- ".repeat(40_000)],
    ["tag openers with no >", "<a ".repeat(100_000)],
    ["tag openers with a late >", "<a ".repeat(100_000) + ">"],
    ["many closed scripts", "<script>x</script>".repeat(20_000)],
    ["entity-like noise", "&#x".repeat(100_000)],
    ["1.5 MB of unclosed <style", "<style ".repeat(Math.ceil(LIMITS.maxBytes / 7))],
  ])("stays linear on %s", (_name, input) => {
    const t0 = performance.now();
    htmlToText(input);
    expect(performance.now() - t0).toBeLessThan(500);
  });
});
