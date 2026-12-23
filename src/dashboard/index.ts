import "@database/db";
import path from "node:path";
import express from "express";
import session from "express-session";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { assertDashboardEnv, env } from "@shared/env";
import { SqliteSessionStore } from "./sessionStore";
import { doubleCsrfProtection } from "./middleware/csrf";
import { requireAuth } from "./middleware/requireAuth";
import { requireGuildAccess } from "./middleware/requireGuildAccess";
import authRouter from "./routes/auth";
import guildsRouter from "./routes/guilds";
import appealRouter from "./routes/appeal";
import stripeWebhookRouter from "./routes/stripeWebhook";
import generalApiRouter from "./routes/api/general";
import moderationApiRouter from "./routes/api/moderation";
import loggingApiRouter from "./routes/api/logging";
import brandingApiRouter from "./routes/api/branding";
import appealsApiRouter from "./routes/api/appeals";
import modulesApiRouter from "./routes/api/modules";
import externalApiRouter from "./routes/api/external";

assertDashboardEnv();

const app = express();
app.set("trust proxy", 1);
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

// Stripe needs the raw body for signature verification, so this is mounted before the JSON parser.
app.use("/webhooks/stripe", express.raw({ type: "application/json" }), stripeWebhookRouter);

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "https://cdn.discordapp.com", "data:"],
        connectSrc: ["'self'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: [],
      },
    },
    strictTransportSecurity: {
      maxAge: 63_072_000,
      includeSubDomains: true,
      preload: true,
    },
  }),
);
// Helmet 8 non espone più Permissions-Policy: impostiamo l'header esplicitamente.
app.use((_req, res, next) => {
  res.setHeader(
    "Permissions-Policy",
    "accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), midi=(), payment=(), usb=(), fullscreen=(self)",
  );
  next();
});
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, "public")));

app.use(
  session({
    store: new SqliteSessionStore(),
    secret: env.sessionSecret,
    name: "saphhilight.sid",
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    },
  }),
);

const apiLimiter = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false });
app.use("/api", apiLimiter);

// CSRF: every mutating /api request must carry the token issued alongside the page that calls it.
app.use("/api", (req, res, next) => {
  if (req.method === "GET" || req.method === "HEAD") return next();
  return doubleCsrfProtection(req, res, next);
});

app.get("/", (req, res) => {
  if (req.session.userId) return res.redirect("/guilds");
  res.render("login");
});

app.use("/auth", authRouter);
app.use("/guilds", guildsRouter);
app.use("/appeal", appealRouter);

app.use("/api/guilds/:guildId/general", requireAuth, requireGuildAccess, generalApiRouter);
app.use("/api/guilds/:guildId/moderation", requireAuth, requireGuildAccess, moderationApiRouter);
app.use("/api/guilds/:guildId/logging", requireAuth, requireGuildAccess, loggingApiRouter);
app.use("/api/guilds/:guildId/branding", requireAuth, requireGuildAccess, brandingApiRouter);
app.use("/api/guilds/:guildId/appeals", requireAuth, requireGuildAccess, appealsApiRouter);
app.use("/api/guilds/:guildId", requireAuth, requireGuildAccess, modulesApiRouter);
app.use("/api/external", externalApiRouter);

app.use((req, res) => {
  res.status(404).send("Not found");
});

app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (res.headersSent) return next(err);
  console.error("[dashboard] unhandled error", err);
  res.status(500).send("Something went wrong.");
});

app.listen(env.dashboardPort, () => {
  console.log(`[dashboard] listening on http://localhost:${env.dashboardPort}`);
});
