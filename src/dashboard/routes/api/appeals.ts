import { listAppealForms, listSubmissions, resolveSubmission, getSubmission, blockUser, countRejectedSubmissions, getAppealForm } from "@database/repositories/appeals";
import { guildRouter, gid } from "@dashboard/routerHelpers";
import { APPEAL_STATUSES, parseChoice } from "@shared/constants";

const router = guildRouter();

router.get("/forms", (req, res) => {
  res.json(listAppealForms(gid(req)));
});

router.get("/submissions", (req, res) => {
  const rawStatus = req.query.status;
  const status = typeof rawStatus === "string" ? parseChoice(APPEAL_STATUSES, rawStatus, "Stato appello") : undefined;
  res.json(listSubmissions(gid(req), status));
});

router.post("/submissions/:id/resolve", (req, res) => {
  const guildId = gid(req);
  const id = Number(req.params.id);
  const submission = getSubmission(id);
  if (!submission || submission.guildId !== guildId) return void res.status(404).json({ error: "Not found" });

  const status = req.body.status === "accepted" ? "accepted" : "rejected";
  const updated = resolveSubmission(id, status, req.session.userId!, req.body.reason);

  if (status === "rejected") {
    const form = getAppealForm(submission.formId)!; // submissions cascade-delete with their form
    const rejectCount = countRejectedSubmissions(guildId, submission.userId);
    if (form.blockAfterRejectCount && rejectCount >= form.blockAfterRejectCount) {
      blockUser(guildId, submission.userId, "Exceeded rejected appeal limit");
    }
  }
  res.json(updated);
});

export default router;
