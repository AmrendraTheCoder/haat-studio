import { env } from "@/lib/env";
import { requirePasscode } from "@/lib/guard";

/**
 * POST → { ok: true, required } when the passcode in the request's header is right (or none is set
 * on this server); 401 otherwise. The Settings panel calls it so a wrong passcode is caught when it
 * is saved, not later in the middle of making a photo. Creates nothing and spends nothing.
 */
export async function POST(req: Request) {
  const denied = requirePasscode(req);
  if (denied) return denied;
  return Response.json({ ok: true, required: Boolean(env().STUDIO_PASSCODE) });
}
