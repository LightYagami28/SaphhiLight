import { Router } from "express";
import Stripe from "stripe";
import { env } from "@shared/env";
import { BRANDING_TIERS } from "@shared/constants";
import { updateBrandingConfig } from "@database/repositories/branding";

const router = Router();

function brandingStatus(status: string): "active" | "past_due" | "canceled" {
  return status === "active" || status === "past_due" ? status : "canceled";
}
const stripe = env.stripeSecretKey ? new Stripe(env.stripeSecretKey) : null;

/**
 * Mounted with express.raw() BEFORE the global JSON body parser - Stripe's signature check
 * (`stripe.webhooks.constructEvent`) needs the exact raw request bytes, not a re-serialized object.
 */
router.post("/", async (req, res) => {
  if (!stripe || !env.stripeWebhookSecret) return void res.status(503).end();

  const signature = req.headers["stripe-signature"];
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(req.body, signature as string, env.stripeWebhookSecret);
  } catch (err) {
    console.error("[stripe:webhook] signature verification failed", err);
    res.status(400).send("Invalid signature");
    return;
  }

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session;
        const guildId = session.metadata?.guildId;
        const tier = BRANDING_TIERS.find((definition) => definition.key === session.metadata?.tier)?.key ?? null;
        if (guildId) {
          updateBrandingConfig(guildId, {
            tier,
            status: "active",
            stripeCustomerId: session.customer as string,
            stripeSubscriptionId: session.subscription as string,
          });
        }
        break;
      }
      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        const subscription = event.data.object as Stripe.Subscription;
        const { findGuildByStripeCustomer } = await import("@database/repositories/branding");
        const branding = findGuildByStripeCustomer(subscription.customer as string);
        if (branding) {
          // Stripe espone la fine del periodo sugli item, non più sulla subscription.
          const periodEnd = subscription.items.data.reduce(
            (max, item) => Math.max(max, item.current_period_end),
            0,
          );
          updateBrandingConfig(branding.guildId, {
            status: brandingStatus(subscription.status),
            currentPeriodEnd: periodEnd ? new Date(periodEnd * 1000).toISOString() : branding.currentPeriodEnd,
          });
        }
        break;
      }
    }
    res.json({ received: true });
  } catch (err) {
    console.error("[stripe:webhook] handler error", err);
    res.status(500).end();
  }
});

export default router;
