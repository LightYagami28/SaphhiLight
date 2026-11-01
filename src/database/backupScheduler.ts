import crypto from "node:crypto";
import fs from "node:fs";
import cron from "node-cron";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { env } from "@shared/env";

function backupEncryptionKey(): Buffer {
  const secret = process.env.ENCRYPTION_KEY;
  if (!secret) throw new Error("ENCRYPTION_KEY is not set - refusing to encrypt backups with a guessable key.");
  return crypto.createHash("sha256").update(secret).digest();
}

/** Encrypts the raw SQLite file bytes so a misconfigured/public Supabase bucket doesn't hand over plaintext user data. */
function encryptFile(buffer: Buffer): Buffer {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", backupEncryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(buffer), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([iv, authTag, ciphertext]);
}

async function runBackup(): Promise<void> {
  if (!env.supabaseUrl || !env.supabaseSecretKey) {
    console.warn("[backup] SUPABASE_URL / SUPABASE_SECRET_KEY not set - skipping scheduled backup.");
    return;
  }

  const supabase = createClient(env.supabaseUrl, env.supabaseSecretKey, {
    auth: { persistSession: false },
  });

  const raw = fs.readFileSync(env.databasePath);
  const encrypted = encryptFile(raw);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const objectPath = `sqlite/${stamp}.sqlite.enc`;

  const { error } = await supabase.storage.from(env.supabaseBackupBucket).upload(objectPath, encrypted, {
    contentType: "application/octet-stream",
    upsert: false,
  });
  if (error) {
    console.error("[backup] upload failed:", error.message);
    return;
  }
  console.log(`[backup] uploaded ${objectPath} (${(encrypted.length / 1024).toFixed(1)} KiB, encrypted)`);

  await pruneOldBackups(supabase);
}

async function pruneOldBackups(supabase: SupabaseClient): Promise<void> {
  const { data, error } = await supabase.storage.from(env.supabaseBackupBucket).list("sqlite", {
    sortBy: { column: "created_at", order: "asc" },
  });
  if (error || !data) return;

  const cutoff = Date.now() - env.backupRetentionDays * 86_400_000;
  const stale = data.filter((f) => f.created_at && new Date(f.created_at).getTime() < cutoff).map((f) => `sqlite/${f.name}`);
  if (stale.length) {
    await supabase.storage.from(env.supabaseBackupBucket).remove(stale);
    console.log(`[backup] pruned ${stale.length} backup(s) older than ${env.backupRetentionDays}d`);
  }
}

export function startBackupScheduler(): void {
  if (!env.supabaseUrl || !env.supabaseSecretKey) {
    console.warn("[backup] Supabase not configured - daily backups are disabled. Set SUPABASE_URL and SUPABASE_SECRET_KEY to enable.");
    return;
  }
  cron.schedule(env.backupCron, () => {
    runBackup().catch((err) => console.error("[backup] scheduled run failed", err));
  });
  console.log(`[backup] scheduled daily Supabase backup (cron: "${env.backupCron}")`);
}

export const runBackupNow = runBackup;
