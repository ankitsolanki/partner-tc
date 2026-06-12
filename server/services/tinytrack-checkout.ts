import { log, verbose, error } from "../utils/logger";

// tiny-track (billing engine) owns Stripe. It exposes a PUBLIC endpoint that
// reads a Checkout Session so we can verify payment + read the tier/email after
// the buyer is redirected here. Base URL matches services/track.ts.
const TRACK_BASE = process.env.TRACK_API_URL || "https://app-credify.tinycommand.com";

export class CheckoutVerifyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CheckoutVerifyError";
  }
}

export interface LifetimeSession {
  paid: boolean;
  tier: string | null;
  email: string | null;
  stripeCustomerId: string | null;
  amountTotal: number | null;
  currency: string | null;
}

// GET {TRACK_BASE}/api/checkout/session/:id — see tiny-track checkout.routes.js
export async function verifyLifetimeSession(sessionId: string): Promise<LifetimeSession> {
  const P = "Track:verifySession";
  const url = `${TRACK_BASE}/api/checkout/session/${encodeURIComponent(sessionId)}`;
  log(P, "Verifying checkout session", sessionId.slice(0, 12) + "...");
  verbose(P, "URL:", url);

  let res: Response;
  try {
    res = await fetch(url, { method: "GET" });
  } catch (e) {
    error(P, "Network error:", (e as Error).message);
    throw new CheckoutVerifyError("Could not reach the billing service. Please try again.");
  }

  verbose(P, "Response status:", res.status);

  if (!res.ok) {
    const body = await res.text();
    error(P, "FAILED:", `${res.status} ${body}`);
    throw new CheckoutVerifyError(`Could not verify your payment (status ${res.status}).`);
  }

  const data = (await res.json()) as Record<string, unknown>;
  verbose(P, "Response:", JSON.stringify(data).slice(0, 400));

  return {
    paid: data.paid === true,
    tier: (data.tier as string) ?? null,
    email: (data.email as string) ?? null,
    stripeCustomerId: (data.stripeCustomerId as string) ?? null,
    amountTotal: typeof data.amountTotal === "number" ? data.amountTotal : null,
    currency: (data.currency as string) ?? null,
  };
}
