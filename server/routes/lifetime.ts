import { Router } from "express";
import { lifetimeSignupSchema, LIFETIME_ORDER_STATUS } from "@shared/schema";
import { verifyLifetimeSession, CheckoutVerifyError } from "../services/tinytrack-checkout";
import {
  getLifetimeOrderBySession,
  upsertPaidLifetimeOrder,
  markLifetimeOrderProvisioned,
} from "../services/lifetime-orders";
import { provisionLifetimeAccount, HeimdallError } from "../services/heimdall";

const router = Router();

// ─── GET /api/lifetime/session-info?session_id=... ────────────────────────────
// Public. The buyer lands here straight from Stripe with ?session_id=cs_...
// We verify the session is paid, persist it (idempotent), and return enough to
// prefill the signup form (tier + payment email).
router.get("/session-info", async (req, res) => {
  const sessionId = String(req.query.session_id || "").trim();
  console.log("[Lifetime:session-info] session_id:", sessionId.slice(0, 14) + "...");

  if (!sessionId) {
    return res.status(400).json({ message: "Missing checkout session id." });
  }

  try {
    const session = await verifyLifetimeSession(sessionId);

    if (!session.paid) {
      console.log("[Lifetime:session-info] Session not paid");
      return res.status(402).json({ message: "Payment not completed for this session." });
    }

    const order = await upsertPaidLifetimeOrder(sessionId, session);
    const alreadyProvisioned = order.status === LIFETIME_ORDER_STATUS.PROVISIONED;

    console.log("[Lifetime:session-info] OK", { tier: session.tier, alreadyProvisioned });
    return res.json({
      tier: session.tier,
      email: session.email,
      amountTotal: session.amountTotal,
      currency: session.currency,
      alreadyProvisioned,
    });
  } catch (err) {
    if (err instanceof CheckoutVerifyError) {
      console.error("[Lifetime:session-info] Verify failed:", err.message);
      return res.status(502).json({ message: err.message });
    }
    console.error("[Lifetime:session-info] Unexpected error:", (err as Error).message);
    return res.status(500).json({ message: "Could not load your purchase. Please try again." });
  }
});

// ─── POST /api/lifetime/provision ─────────────────────────────────────────────
// Public. Creates the account + sets the lifetime plan. Stripe (re-verified
// here) is the source of truth; the order row makes it idempotent.
router.post("/provision", async (req, res) => {
  console.log("[Lifetime:provision] ─── POST /api/lifetime/provision ───");

  const parsed = lifetimeSignupSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: "Invalid input", error: parsed.error.flatten() });
  }
  const { sessionId, email, firstName, lastName, password } = parsed.data;
  console.log("[Lifetime:provision] Input:", { email, firstName, lastName, session: sessionId.slice(0, 14) + "..." });

  try {
    // 1. Re-verify with Stripe (never trust the client for payment state).
    const session = await verifyLifetimeSession(sessionId);
    if (!session.paid) {
      return res.status(402).json({ message: "Payment not completed for this session." });
    }
    if (!session.tier) {
      return res.status(400).json({ message: "This purchase has no plan tier. Please contact support." });
    }

    // 2. Idempotency: persist (no-op if it exists) and bail if already done.
    const order = await upsertPaidLifetimeOrder(sessionId, session);
    if (order.status === LIFETIME_ORDER_STATUS.PROVISIONED) {
      console.log("[Lifetime:provision] Already provisioned — returning success");
      return res.json({
        success: true,
        alreadyProvisioned: true,
        email: order.redeemerEmail || email,
        name: `${firstName} ${lastName}`.trim(),
        isNewUser: false,
      });
    }

    // 3. Provision on Heimdall with the LTD plan for this tier.
    console.log("[Lifetime:provision] Provisioning tier:", session.tier);
    const result = await provisionLifetimeAccount(
      email,
      firstName,
      lastName,
      session.tier,
      sessionId,
      password
    );
    console.log("[Lifetime:provision] Provisioning done:", {
      heimdallUserId: result.heimdallUserId,
      heimdallWorkspaceId: result.heimdallWorkspaceId,
      isNewUser: result.isNewUser,
    });

    // 4. Mark the order provisioned.
    await markLifetimeOrderProvisioned(sessionId, {
      redeemerEmail: email,
      heimdallUserId: result.heimdallUserId,
      heimdallWorkspaceId: result.heimdallWorkspaceId,
      previousPlanId: result.previousPlanId,
      previousPlanType: result.previousPlanType,
      provisionedAt: new Date(),
    });

    console.log("[Lifetime:provision] ─── SUCCESS ───");
    return res.json({
      success: true,
      isNewUser: result.isNewUser,
      email,
      name: `${firstName} ${lastName}`.trim(),
    });
  } catch (err) {
    if (err instanceof CheckoutVerifyError) {
      console.error("[Lifetime:provision] Verify failed:", err.message);
      return res.status(502).json({ message: err.message });
    }
    const message =
      err instanceof HeimdallError
        ? `Provisioning failed at step: ${err.step}. ${err.message}`
        : "Account provisioning failed. Please try again or contact support.";
    console.error("[Lifetime:provision] FAILED:", (err as Error).message);
    return res.status(500).json({ message });
  }
});

export default router;
