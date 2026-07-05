import { getLoggingConfig, setLoggingChannel } from "@database/repositories/logging";
import { LOG_CATEGORIES, LogCategory } from "@shared/constants";
import { guildRouter, gid } from "@dashboard/routerHelpers";

const router = guildRouter();

router.get("/", (req, res) => {
  res.json(getLoggingConfig(gid(req)));
});

router.patch("/:category", (req, res) => {
  const category = req.params.category as LogCategory;
  if (!LOG_CATEGORIES.includes(category)) return void res.status(400).json({ error: "Unknown category" });
  const { channelId, enabled } = req.body;
  const guildId = gid(req);
  setLoggingChannel(guildId, category, channelId || null, !!enabled);
  res.json(getLoggingConfig(guildId)[category]);
});

export default router;
