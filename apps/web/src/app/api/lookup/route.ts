import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { lookupLink, type FetchedPage } from "@cohivra/shared";

/** Largest page or PDF the server will read. Bigger files can be imported from the computer instead. */
const MOST_BYTES = 40 * 1024 * 1024;

// The server must never be talked into reading addresses inside this computer or its network.
const blocked = new BlockList();
for (const [address, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]] as const) blocked.addSubnet(address, bits, "ipv4");
for (const [address, bits] of [["::", 127], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["64:ff9b::", 96]] as const) blocked.addSubnet(address, bits, "ipv6");

async function assertPublic(url: URL) {
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Only web links can be read.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const found = isIP(host) ? [{ address: host, family: isIP(host) }] : await lookup(host, { all: true }).catch(() => { throw new Error("That website could not be found."); });
  if (found.some((a) => blocked.check(a.address, a.family === 6 ? "ipv6" : "ipv4"))) throw new Error("Links to private network addresses cannot be read.");
}

async function fetchPage(address: string): Promise<FetchedPage> {
  let url = new URL(address);
  for (let hop = 0; hop < 8; hop += 1) {
    await assertPublic(url);
    const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(20_000), headers: { "user-agent": "Mozilla/5.0 (compatible; reference-lookup)", accept: "text/html,application/pdf,application/json;q=0.9,*/*;q=0.5" } });
    const next = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && next) { url = new URL(next, url); continue; }
    if (!response.ok) throw new Error(`The website did not allow reading this page (${response.status}). Download the file and import it, or fill in the details by hand.`);
    const chunks: Uint8Array[] = [];
    let total = 0;
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      total += chunk.length;
      if (total > MOST_BYTES) throw new Error("That page is too large to read from a link. Download it and import the file.");
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    return { url: url.toString(), contentType: response.headers.get("content-type") ?? "", text: async () => bytes.toString("utf8"), bytes: async () => bytes };
  }
  throw new Error("That link redirects too many times.");
}

/**
 * Whether the caller is a signed-in person. The token is checked with Supabase itself, never just read.
 * A deployment that is online only (NEXT_PUBLIC_COHIVRA_CLOUD=1) refuses everyone else. A personal-mode computer has no accounts.
 */
async function allowed(request: Request): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return process.env.NEXT_PUBLIC_COHIVRA_CLOUD !== "1";
  if (!url || !key) return false;
  const response = await fetch(`${url.replace(/\/$/, "")}/auth/v1/user`, { headers: { apikey: key, authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) }).catch(() => null);
  return !!response?.ok;
}

export async function POST(request: Request) {
  // Only this app's own pages may ask.
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return Response.json({ error: "Not allowed." }, { status: 403 });
  if (!request.headers.get("content-type")?.startsWith("application/json")) return Response.json({ error: "Not allowed." }, { status: 415 });
  if (!(await allowed(request))) return Response.json({ error: "Log in to read links." }, { status: 401 });
  try {
    const { input } = (await request.json()) as { input?: unknown };
    if (typeof input !== "string" || !input.trim()) return Response.json({ error: "Paste a link or DOI first." }, { status: 400 });
    const { reference, pdf } = await lookupLink(input, fetchPage);
    return Response.json({ reference, pdf: pdf ? Buffer.from(pdf).toString("base64") : undefined });
  } catch (error) {
    const message = error instanceof Error && !["TypeError", "SyntaxError", "TimeoutError"].includes(error.name) ? error.message : "That link could not be read. Check it, or fill in the details by hand.";
    return Response.json({ error: message }, { status: 422 });
  }
}
