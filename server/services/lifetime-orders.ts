import { eq } from "drizzle-orm";
import { db } from "../db";
import {
  lifetimeOrders,
  LIFETIME_ORDER_STATUS,
  type LifetimeOrder,
} from "@shared/schema";
import type { LifetimeSession } from "./tinytrack-checkout";

// Lifetime orders live in their own table (see schema) so the AppSumo storage
// layer stays untouched. Idempotency key = Stripe session id (unique column).

export async function getLifetimeOrderBySession(
  sessionId: string
): Promise<LifetimeOrder | undefined> {
  const [row] = await db
    .select()
    .from(lifetimeOrders)
    .where(eq(lifetimeOrders.stripeSessionId, sessionId))
    .limit(1);
  return row;
}

// Record a verified-paid session. Idempotent: if the row already exists we
// return it unchanged (never downgrade a provisioned order back to paid).
export async function upsertPaidLifetimeOrder(
  sessionId: string,
  session: LifetimeSession
): Promise<LifetimeOrder> {
  const existing = await getLifetimeOrderBySession(sessionId);
  if (existing) return existing;

  const [row] = await db
    .insert(lifetimeOrders)
    .values({
      stripeSessionId: sessionId,
      stripeCustomerId: session.stripeCustomerId ?? undefined,
      tier: session.tier ?? "unknown",
      paymentEmail: session.email ?? undefined,
      amountTotal: session.amountTotal ?? undefined,
      currency: session.currency ?? undefined,
      status: LIFETIME_ORDER_STATUS.PAID,
    })
    .onConflictDoNothing({ target: lifetimeOrders.stripeSessionId })
    .returning();

  // onConflictDoNothing returns nothing on a race — re-read to be safe.
  return row ?? (await getLifetimeOrderBySession(sessionId))!;
}

export async function markLifetimeOrderProvisioned(
  sessionId: string,
  updates: {
    redeemerEmail: string;
    heimdallUserId: string;
    heimdallWorkspaceId: string;
    previousPlanId: string | null;
    previousPlanType: string | null;
    provisionedAt: Date;
  }
): Promise<LifetimeOrder | undefined> {
  const [row] = await db
    .update(lifetimeOrders)
    .set({
      status: LIFETIME_ORDER_STATUS.PROVISIONED,
      redeemerEmail: updates.redeemerEmail,
      heimdallUserId: updates.heimdallUserId,
      heimdallWorkspaceId: updates.heimdallWorkspaceId,
      previousPlanId: updates.previousPlanId ?? undefined,
      previousPlanType: updates.previousPlanType ?? undefined,
      provisionedAt: updates.provisionedAt,
    })
    .where(eq(lifetimeOrders.stripeSessionId, sessionId))
    .returning();
  return row;
}
