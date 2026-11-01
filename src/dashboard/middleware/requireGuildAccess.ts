import { userCanManageGuild } from "@dashboard/auth";
import type { NextFunction, Request, Response } from "express";

const SNOWFLAKE_RE = /^\d{15,25}$/;

/**
 * Re-verifies (live, against Discord) that the logged-in user actually has Manage Server
 * permission on `req.params.guildId` before any guild-scoped route runs. Never trusts the
 * guildId in the URL by itself - a user could otherwise edit any server's config by guessing IDs.
 */
export async function requireGuildAccess(req: Request, res: Response, next: NextFunction): Promise<void> {
  const guildId = req.params.guildId as string | undefined;
  if (!guildId || !SNOWFLAKE_RE.test(guildId)) {
    res.status(400).json({ error: "Invalid guild ID" });
    return;
  }

  try {
    const allowed = await userCanManageGuild(req.session.userId!, guildId);
    if (!allowed) {
      res.status(403).json({ error: "You do not have permission to manage this server." });
      return;
    }
    next();
  } catch (err) {
    console.error("[requireGuildAccess]", err);
    res.status(500).json({ error: "Could not verify permissions with Discord." });
  }
}
