import { Router } from "express";
import rateLimit from "express-rate-limit";
import { getAppealForm, isUserBlocked, createSubmission } from "@database/repositories/appeals";
import { listCases } from "@database/repositories/moderation";
import { doubleCsrfProtection, generateCsrfToken } from "@dashboard/middleware/csrf";

const router = Router();
const submitLimiter = rateLimit({ windowMs: 60 * 60_000, limit: 5, standardHeaders: true, legacyHeaders: false });

router.get("/:guildId/:formId", (req, res) => {
  const form = getAppealForm(Number(req.params.formId));
  if (!form || form.guildId !== req.params.guildId || !form.published) {
    res.status(404).render("appeal-not-found");
    return;
  }
  res.render("appeal-form", {
    form,
    loggedIn: !!req.session.userId,
    blocked: req.session.userId ? isUserBlocked(req.params.guildId, req.session.userId) : false,
    csrfToken: generateCsrfToken(req, res),
  });
});

router.post("/:guildId/:formId", submitLimiter, doubleCsrfProtection, async (req, res) => {
  const form = getAppealForm(Number(req.params.formId));
  if (!form || form.guildId !== req.params.guildId || !form.published) return void res.status(404).send("Form not found");
  if (!req.session.userId) return void res.status(401).send("You must be logged in with Discord to submit an appeal.");
  if (isUserBlocked(req.params.guildId, req.session.userId)) return void res.status(403).send("You are blocked from submitting further appeals.");

  let caseId: number | undefined;
  if (form.requiresPunishment) {
    const activeCase = listCases(req.params.guildId, { userId: req.session.userId, activeOnly: true }, 1)[0];
    if (!activeCase) return void res.status(400).send("You have no active punishment to appeal.");
    caseId = activeCase.id;
  }

  const answers: Record<string, string> = {};
  for (const section of form.sections) {
    if (section.type !== "text") answers[section.id] = String(req.body[section.id] ?? "");
  }

  createSubmission({ formId: form.id, guildId: req.params.guildId, userId: req.session.userId, caseId, answers });
  res.render("appeal-submitted", { form });
});

export default router;
