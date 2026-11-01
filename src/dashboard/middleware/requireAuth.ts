export function requireAuth(
  req: import("express").Request,
  res: import("express").Response,
  next: import("express").NextFunction,
): void {
  if (!req.session.userId) {
    res.redirect("/auth/discord");
    return;
  }
  next();
}
