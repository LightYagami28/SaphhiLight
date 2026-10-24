import { MODULES } from "@dashboard/modules";
import { validateModuleCreate } from "@dashboard/moduleGuards";
import { guildRouter, gid } from "@dashboard/routerHelpers";

const router = guildRouter();

router.get("/:moduleKey", (req, res) => {
  const def = MODULES[req.params.moduleKey as string];
  if (!def) return void res.status(404).json({ error: "Unknown module" });
  res.json(def.list(gid(req)).map(def.toRow));
});

router.post("/:moduleKey", async (req, res) => {
  const def = MODULES[req.params.moduleKey as string];
  if (!def) return void res.status(404).json({ error: "Unknown module" });
  try {
    const body = req.body && typeof req.body === "object" ? (req.body as Record<string, unknown>) : {};
    const verdict = await validateModuleCreate(def.key, gid(req), req.session.userId ?? "", body);
    if (!verdict.ok) {
      res.status(verdict.status).json({ error: verdict.error });
      return;
    }
    const created = def.create(gid(req), req.body);
    res.status(201).json(def.toRow(created));
  } catch (err) {
    console.error("[api:modules:create]", err);
    res.status(400).json({ error: "Could not create entry - check your input." });
  }
});

router.patch("/:moduleKey/:id", (req, res) => {
  const def = MODULES[req.params.moduleKey as string];
  if (!def || !def.toggle) return void res.status(404).json({ error: "Unknown module or unsupported action" });
  const updated = def.toggle(gid(req), Number(req.params.id), req.body.enabled === true || req.body.enabled === "true");
  if (!updated) return void res.status(404).json({ error: "Not found" });
  res.json(def.toRow(updated));
});

router.delete("/:moduleKey/:id", (req, res) => {
  const def = MODULES[req.params.moduleKey as string];
  if (!def) return void res.status(404).json({ error: "Unknown module" });
  const ok = def.remove(gid(req), Number(req.params.id));
  res.json({ ok });
});

export default router;
