import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Import this file first in every test that touches the database or env: each test file runs in its own process,
// so every file gets a private, empty SQLite database.
const dir = mkdtempSync(join(tmpdir(), "saphhilight-test-"));
process.env.DATABASE_PATH = join(dir, "test.sqlite");
process.env.SESSION_SECRET ??= "test-session-secret-0123456789abcdef0123456789abcdef";
