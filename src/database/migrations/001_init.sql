-- ===== General settings =====
CREATE TABLE IF NOT EXISTS guild_config (
  guild_id TEXT PRIMARY KEY,
  duration_language TEXT NOT NULL DEFAULT 'en',
  date_format TEXT NOT NULL DEFAULT 'DD/MM/YYYY - HH:mm',
  error_log_enabled INTEGER NOT NULL DEFAULT 1,
  delete_data_on_kick INTEGER NOT NULL DEFAULT 0,
  manager_role_ids TEXT NOT NULL DEFAULT '[]',
  advanced_permissions TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS prefixes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id TEXT NOT NULL,
  prefix TEXT NOT NULL,
  UNIQUE(guild_id, prefix)
);

CREATE TABLE IF NOT EXISTS error_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id TEXT NOT NULL,
  message TEXT NOT NULL,
  context TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS config_backups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ===== Moderation =====
CREATE TABLE IF NOT EXISTS mod_settings (
  guild_id TEXT PRIMARY KEY,
  dm_on_punish INTEGER NOT NULL DEFAULT 1,
  dm_on_unpunish INTEGER NOT NULL DEFAULT 1,
  delete_command_message INTEGER NOT NULL DEFAULT 0,
  mandatory_reason INTEGER NOT NULL DEFAULT 0,
  use_discord_timeout INTEGER NOT NULL DEFAULT 1,
  allow_multiple_mutes INTEGER NOT NULL DEFAULT 0,
  default_mute_duration_ms INTEGER NOT NULL DEFAULT 3600000,
  mod_log_channel_id TEXT,
  report_channel_id TEXT,
  show_moderator_in_dm INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS immune_roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id TEXT NOT NULL,
  role_id TEXT NOT NULL,
  scope TEXT NOT NULL,
  respect_hierarchy INTEGER NOT NULL DEFAULT 1,
  UNIQUE(guild_id, role_id, scope)
);

CREATE TABLE IF NOT EXISTS predefined_reasons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id TEXT NOT NULL,
  type TEXT NOT NULL,
  reason TEXT NOT NULL,
  alias TEXT
);

CREATE TABLE IF NOT EXISTS cases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id TEXT NOT NULL,
  case_number INTEGER NOT NULL,
  type TEXT NOT NULL,
  user_id TEXT NOT NULL,
  moderator_id TEXT NOT NULL,
  reason TEXT,
  duration_ms INTEGER,
  proof TEXT,
  verified_proof INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '[]',
  active INTEGER NOT NULL DEFAULT 1,
  closed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT,
  UNIQUE(guild_id, case_number)
);

CREATE TABLE IF NOT EXISTS user_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id TEXT NOT NULL,
  reporter_id TEXT NOT NULL,
  target_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ===== Custom commands / templates =====
CREATE TABLE IF NOT EXISTS custom_commands (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id TEXT NOT NULL,
  name TEXT NOT NULL,
  aliases TEXT NOT NULL DEFAULT '[]',
  actions TEXT NOT NULL DEFAULT '[]',
  prefix_enabled INTEGER NOT NULL DEFAULT 1,
  slash_enabled INTEGER NOT NULL DEFAULT 0,
  ephemeral INTEGER NOT NULL DEFAULT 0,
  role_restrict TEXT NOT NULL DEFAULT '[]',
  channel_restrict TEXT NOT NULL DEFAULT '[]',
  cooldown_seconds INTEGER NOT NULL DEFAULT 0,
  auto_delete_seconds INTEGER,
  auto_reply INTEGER NOT NULL DEFAULT 0,
  UNIQUE(guild_id, name)
);

CREATE TABLE IF NOT EXISTS default_command_settings (
  guild_id TEXT NOT NULL,
  command_name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  aliases TEXT NOT NULL DEFAULT '[]',
  role_restrict TEXT NOT NULL DEFAULT '[]',
  channel_restrict TEXT NOT NULL DEFAULT '[]',
  cooldown_seconds INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (guild_id, command_name)
);

CREATE TABLE IF NOT EXISTS templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id TEXT NOT NULL,
  name TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '{}',
  sticky INTEGER NOT NULL DEFAULT 0,
  scheduled_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(guild_id, name)
);

-- ===== Auto moderation =====
CREATE TABLE IF NOT EXISTS automod_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  config TEXT NOT NULL DEFAULT '{}',
  actions TEXT NOT NULL DEFAULT '[]',
  include_roles TEXT NOT NULL DEFAULT '[]',
  exclude_roles TEXT NOT NULL DEFAULT '[]',
  include_channels TEXT NOT NULL DEFAULT '[]',
  exclude_channels TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS join_guard_config (
  guild_id TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 0,
  min_account_age_hours INTEGER NOT NULL DEFAULT 24,
  block_default_avatar INTEGER NOT NULL DEFAULT 0,
  block_generated_name INTEGER NOT NULL DEFAULT 0,
  flagged_name_patterns TEXT NOT NULL DEFAULT '[]',
  block_unverified_bots INTEGER NOT NULL DEFAULT 1,
  action TEXT NOT NULL DEFAULT 'kick',
  log_channel_id TEXT
);

-- ===== Join roles =====
CREATE TABLE IF NOT EXISTS join_roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id TEXT NOT NULL,
  role_id TEXT NOT NULL,
  delay_seconds INTEGER NOT NULL DEFAULT 0,
  requires_rules_screening INTEGER NOT NULL DEFAULT 0,
  is_bot_role INTEGER NOT NULL DEFAULT 0,
  user_id TEXT
);

-- ===== Reaction roles =====
CREATE TABLE IF NOT EXISTS reaction_roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'normal',
  max_roles_per_user INTEGER,
  whitelist_role_ids TEXT NOT NULL DEFAULT '[]',
  blacklist_role_ids TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS reaction_role_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reaction_role_id INTEGER NOT NULL,
  emoji TEXT NOT NULL,
  role_id TEXT NOT NULL,
  remove_role_ids TEXT NOT NULL DEFAULT '[]',
  FOREIGN KEY (reaction_role_id) REFERENCES reaction_roles(id) ON DELETE CASCADE
);

-- ===== Welcome messages =====
CREATE TABLE IF NOT EXISTS welcome_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id TEXT NOT NULL,
  type TEXT NOT NULL,
  channel_id TEXT,
  is_dm INTEGER NOT NULL DEFAULT 0,
  content TEXT NOT NULL DEFAULT '{}',
  group_id TEXT,
  weight INTEGER NOT NULL DEFAULT 1,
  settings TEXT NOT NULL DEFAULT '{}',
  enabled INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS boost_history (
  guild_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  first_boosted_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (guild_id, user_id)
);

-- ===== Role connections =====
CREATE TABLE IF NOT EXISTS role_connections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id TEXT NOT NULL,
  main_role_id TEXT NOT NULL,
  logic TEXT NOT NULL DEFAULT 'AND',
  conditions TEXT NOT NULL DEFAULT '[]',
  enabled INTEGER NOT NULL DEFAULT 1
);

-- ===== Logging =====
CREATE TABLE IF NOT EXISTS logging_config (
  guild_id TEXT NOT NULL,
  category TEXT NOT NULL,
  channel_id TEXT,
  enabled INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (guild_id, category)
);

CREATE TABLE IF NOT EXISTS logging_ignore (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  UNIQUE(guild_id, target_type, target_id)
);

-- ===== Social notifications =====
CREATE TABLE IF NOT EXISTS social_subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  external_id TEXT NOT NULL,
  display_name TEXT,
  channel_id TEXT NOT NULL,
  webhook_url TEXT,
  message_template TEXT,
  ping_role_id TEXT,
  auto_publish INTEGER NOT NULL DEFAULT 0,
  delete_when_offline INTEGER NOT NULL DEFAULT 0,
  last_seen_id TEXT,
  live_message_id TEXT,
  is_live INTEGER NOT NULL DEFAULT 0,
  UNIQUE(guild_id, platform, external_id, channel_id)
);

-- ===== Custom branding =====
CREATE TABLE IF NOT EXISTS branding_config (
  guild_id TEXT PRIMARY KEY,
  tier TEXT,
  stripe_customer_id TEXT,
  stripe_subscription_id TEXT,
  status TEXT NOT NULL DEFAULT 'inactive',
  bot_username TEXT,
  bot_avatar_url TEXT,
  bot_status_text TEXT,
  bot_activity_type TEXT,
  disable_logging_webhooks INTEGER NOT NULL DEFAULT 0,
  global_user_tracking INTEGER NOT NULL DEFAULT 0,
  assigned_token_ref TEXT,
  current_period_end TEXT
);

-- ===== Appeals (in-house equivalent of appeal.gg) =====
CREATE TABLE IF NOT EXISTS appeal_forms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  icon_url TEXT,
  requires_punishment INTEGER NOT NULL DEFAULT 1,
  block_after_reject_count INTEGER NOT NULL DEFAULT 0,
  channel_id TEXT,
  create_thread INTEGER NOT NULL DEFAULT 0,
  sections TEXT NOT NULL DEFAULT '[]',
  published INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS appeal_submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  form_id INTEGER NOT NULL,
  guild_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  case_id INTEGER,
  answers TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending',
  resolved_by TEXT,
  resolved_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  resolved_at TEXT,
  FOREIGN KEY (form_id) REFERENCES appeal_forms(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS appeal_blocks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(guild_id, user_id)
);

-- ===== Dashboard auth cache =====
CREATE TABLE IF NOT EXISTS dashboard_users (
  discord_id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  avatar_url TEXT,
  access_token TEXT,
  refresh_token TEXT,
  token_expires_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
