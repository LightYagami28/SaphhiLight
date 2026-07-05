import "express-session";

declare module "express-session" {
  interface SessionData {
    userId?: string;
    username?: string;
    avatarUrl?: string | null;
    oauthState?: string;
  }
}
