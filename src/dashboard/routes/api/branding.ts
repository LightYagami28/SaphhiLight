import Stripe from "stripe";
import { getBrandingConfig } from "@database/repositories/branding";
import { env } from "@shared/env";
import { BRANDING_TIERS } from "@shared/constants";
import { guildRouter, gid } from "@dashboard/routerHelpers";

const router = guildRouter();
const stripe = env.stripeSecretKey ? new Stripe(env.stripeSecretKey) : null;

router.get("/", (req, res) => {
  res.json({ config: getBrandingConfig(gid(req)), tiers: BRANDING_TIERS, stripeConfigured: !!stripe });
});

router.post("/checkout", async (req, res) => {
  if (!stripe) return void res.status(503).json({ error: "Billing is not configured on this instance yet." });

  const { tier, period } = req.body as { tier: string; period: string };
  const tierKey = BRANDING_TIERS.find((definition) => definition.key === tier)?.key;
  const periodKey = period === "monthly" || period === "yearly" ? period : null;
  const priceId = tierKey && periodKey ? env.stripePriceIds[tierKey][periodKey] : undefined;
  if (!priceId) return void res.status(400).json({ error: "Unknown tier/period." });

  const guildId = gid(req);
  try {
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: `${env.dashboardBaseUrl}/guilds/${guildId}/branding?checkout=success`,
      cancel_url: `${env.dashboardBaseUrl}/guilds/${guildId}/branding?checkout=cancelled`,
      client_reference_id: guildId,
      metadata: { guildId, tier },
    });
    res.json({ url: session.url });
  } catch (err) {
    console.error("[stripe:checkout]", err);
    res.status(500).json({ error: "Could not start checkout." });
  }
});

export default router;
