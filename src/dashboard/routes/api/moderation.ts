import { getModSettings, updateModSettings, listCases } from "@database/repositories/moderation";
import { guildRouter, gid } from "@dashboard/routerHelpers";

const router = guildRouter();

router.get("/settings", (req, res) => {
  res.json(getModSettings(gid(req)));
});

router.patch("/settings", (req, res) => {
  const { dmOnPunish, dmOnUnpunish, mandatoryReason, useDiscordTimeout } = req.body;
  const updated = updateModSettings(gid(req), {
    ...(dmOnPunish !== undefined ? { dmOnPunish: !!dmOnPunish } : {}),
    ...(dmOnUnpunish !== undefined ? { dmOnUnpunish: !!dmOnUnpunish } : {}),
    ...(mandatoryReason !== undefined ? { mandatoryReason: !!mandatoryReason } : {}),
    ...(useDiscordTimeout !== undefined ? { useDiscordTimeout: !!useDiscordTimeout } : {}),
  });
  res.json(updated);
});

router.get("/cases", (req, res) => {
  const page = Math.max(0, Number(req.query.page ?? 0));
  const cases = listCases(gid(req), {}, 25, page * 25);
  res.json(cases);
});

export default router;
