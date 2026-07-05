import { Router } from "express";
import { requireAuth } from "@dashboard/middleware/requireAuth";
import { requireGuildAccess } from "@dashboard/middleware/requireGuildAccess";
import { fetchManagedGuilds } from "@dashboard/auth";
import { fetchGuildChannels, fetchGuildRoles, fetchGuildSummary } from "@dashboard/discordApi";
import { MODULES } from "@dashboard/modules";
import { generateCsrfToken } from "@dashboard/middleware/csrf";
import { LOG_CATEGORIES } from "@shared/constants";
import { getLoggingConfig } from "@database/repositories/logging";
import { getGuildConfig } from "@database/repositories/guildConfig";
import { getModSettings, listImmuneRoles } from "@database/repositories/moderation";
import { getBrandingConfig } from "@database/repositories/branding";
import { BRANDING_TIERS } from "@shared/constants";
import { listAppealForms, listSubmissions } from "@database/repositories/appeals";
import { listReactionRoleMessages } from "@database/repositories/reactionRoles";

const router = Router();

router.get("/", requireAuth, async (req, res) => {
  try {
    const guilds = await fetchManagedGuilds(req.session.userId!);
    res.render("guilds", { guilds, username: req.session.username, csrfToken: generateCsrfToken(req, res) });
  } catch (err) {
    console.error("[guilds]", err);
    res.status(500).send("Could not load your servers from Discord. Try logging in again.");
  }
});

router.get("/:guildId", requireAuth, requireGuildAccess, async (req, res) => {
  const guildId = req.params.guildId as string;
  const summary = await fetchGuildSummary(guildId);
  res.render("guild-overview", { guildId, summary, username: req.session.username, modules: Object.values(MODULES) });
});

router.get("/:guildId/general", requireAuth, requireGuildAccess, (req, res) => {
  const guildId = req.params.guildId as string;
  res.render("guild-general", {
    guildId,
    config: getGuildConfig(guildId),
    csrfToken: generateCsrfToken(req, res),
  });
});

router.get("/:guildId/moderation", requireAuth, requireGuildAccess, (req, res) => {
  const guildId = req.params.guildId as string;
  res.render("guild-moderation", {
    guildId,
    settings: getModSettings(guildId),
    immuneRoles: listImmuneRoles(guildId),
    csrfToken: generateCsrfToken(req, res),
  });
});

router.get("/:guildId/logging", requireAuth, requireGuildAccess, async (req, res) => {
  const guildId = req.params.guildId as string;
  const channels = await fetchGuildChannels(guildId);
  res.render("guild-logging", {
    guildId,
    config: getLoggingConfig(guildId),
    categories: LOG_CATEGORIES,
    channels,
    csrfToken: generateCsrfToken(req, res),
  });
});

router.get("/:guildId/branding", requireAuth, requireGuildAccess, (req, res) => {
  const guildId = req.params.guildId as string;
  res.render("guild-branding", {
    guildId,
    branding: getBrandingConfig(guildId),
    tiers: BRANDING_TIERS,
    csrfToken: generateCsrfToken(req, res),
  });
});

router.get("/:guildId/reactionroles", requireAuth, requireGuildAccess, (req, res) => {
  const guildId = req.params.guildId as string;
  res.render("guild-reactionroles", {
    guildId,
    messages: listReactionRoleMessages(guildId),
  });
});

router.get("/:guildId/appeals", requireAuth, requireGuildAccess, (req, res) => {
  const guildId = req.params.guildId as string;
  res.render("guild-appeals", {
    guildId,
    forms: listAppealForms(guildId),
    submissions: listSubmissions(guildId, "pending"),
    csrfToken: generateCsrfToken(req, res),
  });
});

router.get("/:guildId/:moduleKey", requireAuth, requireGuildAccess, async (req, res) => {
  const guildId = req.params.guildId as string;
  const moduleKey = req.params.moduleKey as string;
  const def = MODULES[moduleKey];
  if (!def) return void res.status(404).render("guild-module-not-found");

  const [channels, roles] = await Promise.all([fetchGuildChannels(guildId), fetchGuildRoles(guildId)]);
  res.render("guild-module", {
    guildId,
    def,
    channels,
    roles,
    csrfToken: generateCsrfToken(req, res),
  });
});

export default router;
