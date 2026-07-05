import { doubleCsrf } from "csrf-csrf";
import { env } from "@shared/env";

export const { doubleCsrfProtection, generateCsrfToken } = doubleCsrf({
  getSecret: () => env.sessionSecret,
  getSessionIdentifier: (req) => req.session.id,
  cookieName: process.env.NODE_ENV === "production" ? "__Host-saphhilight.csrf" : "saphhilight.csrf",
  cookieOptions: {
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
  },
  getCsrfTokenFromRequest: (req) => (req.headers["x-csrf-token"] as string) ?? req.body?._csrf,
});
