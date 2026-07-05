import session from "express-session";
import { db } from "@database/db";

const cleanupStmt = db.prepare("DELETE FROM dashboard_sessions WHERE expires_at < ?");
setInterval(() => cleanupStmt.run(Date.now()), 15 * 60_000).unref();

/** Minimal express-session Store backed by the app's own SQLite database (avoids an extra native sqlite3 dependency). Table is created by migration 002_dashboard_sessions.sql. */
export class SqliteSessionStore extends session.Store {
  private readonly getStmt = db.prepare("SELECT sess, expires_at FROM dashboard_sessions WHERE sid = ?");
  private readonly upsertStmt = db.prepare(
    "INSERT INTO dashboard_sessions (sid, sess, expires_at) VALUES (?, ?, ?) ON CONFLICT(sid) DO UPDATE SET sess=excluded.sess, expires_at=excluded.expires_at",
  );
  private readonly destroyStmt = db.prepare("DELETE FROM dashboard_sessions WHERE sid = ?");
  private readonly touchStmt = db.prepare("UPDATE dashboard_sessions SET expires_at = ? WHERE sid = ?");

  get(sid: string, callback: (err: unknown, session?: session.SessionData | null) => void): void {
    try {
      const row = this.getStmt.get(sid) as { sess: string; expires_at: number } | undefined;
      if (!row || row.expires_at < Date.now()) return callback(null, null);
      callback(null, JSON.parse(row.sess));
    } catch (err) {
      callback(err);
    }
  }

  set(sid: string, sessionData: session.SessionData, callback?: (err?: unknown) => void): void {
    try {
      const maxAge = sessionData.cookie?.maxAge ?? 24 * 60 * 60 * 1000;
      this.upsertStmt.run(sid, JSON.stringify(sessionData), Date.now() + maxAge);
      callback?.();
    } catch (err) {
      callback?.(err);
    }
  }

  destroy(sid: string, callback?: (err?: unknown) => void): void {
    try {
      this.destroyStmt.run(sid);
      callback?.();
    } catch (err) {
      callback?.(err);
    }
  }

  touch(sid: string, sessionData: session.SessionData, callback?: () => void): void {
    try {
      const maxAge = sessionData.cookie?.maxAge ?? 24 * 60 * 60 * 1000;
      this.touchStmt.run(Date.now() + maxAge, sid);
    } finally {
      callback?.();
    }
  }
}
