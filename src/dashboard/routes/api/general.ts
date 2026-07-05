import { getGuildConfig, updateGuildConfig } from "@database/repositories/guildConfig";
import { guildRouter, gid } from "@dashboard/routerHelpers";

const router = guildRouter();

router.get("/", (req, res) => {
  res.json(getGuildConfig(gid(req)));
});

router.patch("/", (req, res) => {
  const { dateFormat, durationLanguage, deleteDataOnKick } = req.body;
  const updated = updateGuildConfig(gid(req), {
    ...(dateFormat ? { dateFormat } : {}),
    ...(durationLanguage ? { durationLanguage } : {}),
    ...(deleteDataOnKick !== undefined ? { deleteDataOnKick: !!deleteDataOnKick } : {}),
  });
  res.json(updated);
});

export default router;
