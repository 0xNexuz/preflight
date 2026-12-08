export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };

export const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers });
export const fail = (status: number, code: string, message: string) => json({ error: { code, message } }, status);

export async function readJson(req: Request, maxChars = 250_000): Promise<unknown> {
  const text = await req.text();
  if (text.length > maxChars) throw new HttpError(413, "too_large", "Request body is too large.");
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, "bad_json", "Body must be valid JSON.");
  }
}

export function bearer(req: Request): string | null {
  const h = req.headers.get("authorization") ?? "";
  const m = /^Bearer ([A-Za-z0-9_-]{20,100})$/.exec(h);
  return m ? m[1]! : null;
}
