import { Router } from "express";
import { verifyCredentials } from "@supabase/server/core";
import { env } from "@shared/env";

const router = Router();

/**
 * Example external/automation endpoint secured via @supabase/server's secret-key auth mode,
 * for monitoring integrations that shouldn't need a full Discord OAuth session. Requires
 * SUPABASE_URL + SUPABASE_SECRET_KEY; returns 503 if Supabase isn't configured on this instance.
 */
router.get("/health", async (req, res) => {
  if (!env.supabaseUrl || !env.supabaseSecretKey) {
    res.status(503).json({ error: "Supabase is not configured on this instance." });
    return;
  }

  const { data: auth, error } = await verifyCredentials(
    { token: null, apikey: (req.headers["apikey"] as string) ?? null },
    { auth: "secret" },
  );
  if (!auth) {
    // Verification yields exactly one of data/error; the real AuthError always carries a status.
    res.status(error!.status!).json({ message: error!.message, code: error!.code });
    return;
  }

  res.json({ status: "ok", authMode: auth.authMode, time: new Date().toISOString() });
});

export default router;
