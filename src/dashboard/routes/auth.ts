import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { buildAuthorizeUrl, generateState, completeLogin } from "@dashboard/auth";
import { getDashboardUser } from "@database/repositories/dashboardUsers";
import { doubleCsrfProtection } from "@dashboard/middleware/csrf";

const router = Router();

const authLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 20, standardHeaders: true, legacyHeaders: false });

router.get("/discord", authLimiter, (req, res) => {
  const state = generateState();
  req.session.oauthState = state;
  res.redirect(buildAuthorizeUrl(state));
});

router.get("/discord/callback", authLimiter, async (req, res) => {
  const { code, state } = req.query;
  if (!code || typeof code !== "string" || !state || state !== req.session.oauthState) {
    res.status(400).send("Invalid OAuth state - please try logging in again.");
    return;
  }
  req.session.oauthState = undefined;

  try {
    const userId = await completeLogin(code);
    const user = getDashboardUser(userId)!;
    await new Promise<void>((resolve, reject) => {
      req.session.regenerate((err) => (err ? reject(err) : resolve()));
    });
    req.session.userId = userId;
    req.session.username = user.username;
    req.session.avatarUrl = user.avatarUrl;
    req.session.save((err) => {
      if (err) {
        console.error("[auth:callback] session save failed");
        res.status(500).send("Login failed. Please try again.");
        return;
      }
      res.redirect("/guilds");
    });
  } catch (err) {
    console.error("[auth:callback]", err);
    res.status(500).send("Login failed. Please try again.");
  }
});

router.post("/logout", doubleCsrfProtection, (req, res) => {
  req.session.destroy(() => res.redirect("/"));
});

export default router;
