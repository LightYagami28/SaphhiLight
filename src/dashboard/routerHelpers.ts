import { Request, Router } from "express";

/** Express 5's typings don't propagate a parent router's `mergeParams` params, so guildId isn't
 * visible on `req.params` at the type level even though it's populated at runtime. This helper
 * centralizes the (safe, since requireGuildAccess already validated it) cast in one place. */
export function guildRouter(): Router {
  return Router({ mergeParams: true });
}

export function gid(req: Request): string {
  return req.params.guildId as string;
}
