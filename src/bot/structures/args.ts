import {
  ChannelType,
  Guild,
  GuildMember,
  Message,
  Role,
  SlashCommandBuilder,
  SlashCommandSubcommandBuilder,
  User,
} from "discord.js";

export type ArgType =
  | "string"
  | "integer"
  | "number"
  | "boolean"
  | "user"
  | "role"
  | "channel"
  | "string-rest";

export interface ArgSpec {
  name: string;
  description: string;
  type: ArgType;
  required?: boolean;
  choices?: { name: string; value: string }[];
  minValue?: number;
  maxValue?: number;
}

type Builder = SlashCommandBuilder | SlashCommandSubcommandBuilder;

export function applyArgsToBuilder<T extends Builder>(builder: T, args: ArgSpec[] = []): T {
  for (const arg of args) {
    const required = arg.required ?? false;
    switch (arg.type) {
      case "string":
      case "string-rest":
        builder.addStringOption((opt) => {
          opt.setName(arg.name).setDescription(arg.description).setRequired(required);
          if (arg.choices) opt.addChoices(...arg.choices);
          return opt;
        });
        break;
      case "integer":
        builder.addIntegerOption((opt) => {
          opt.setName(arg.name).setDescription(arg.description).setRequired(required);
          if (arg.minValue !== undefined) opt.setMinValue(arg.minValue);
          if (arg.maxValue !== undefined) opt.setMaxValue(arg.maxValue);
          return opt;
        });
        break;
      case "number":
        builder.addNumberOption((opt) =>
          opt.setName(arg.name).setDescription(arg.description).setRequired(required),
        );
        break;
      case "boolean":
        builder.addBooleanOption((opt) =>
          opt.setName(arg.name).setDescription(arg.description).setRequired(required),
        );
        break;
      case "user":
        builder.addUserOption((opt) =>
          opt.setName(arg.name).setDescription(arg.description).setRequired(required),
        );
        break;
      case "role":
        builder.addRoleOption((opt) =>
          opt.setName(arg.name).setDescription(arg.description).setRequired(required),
        );
        break;
      case "channel":
        builder.addChannelOption((opt) =>
          opt
            .setName(arg.name)
            .setDescription(arg.description)
            .setRequired(required)
            .addChannelTypes(
              ChannelType.GuildText,
              ChannelType.GuildVoice,
              ChannelType.GuildAnnouncement,
              ChannelType.PublicThread,
            ),
        );
        break;
    }
  }
  return builder;
}

const ID_RE = /^\d{15,25}$/;
const MENTION_RE = /^<(@!?|@&|#)(\d{15,25})>$/;

function extractId(token: string): string | null {
  const mention = token.match(MENTION_RE);
  if (mention) return mention[2];
  if (ID_RE.test(token)) return token;
  return null;
}

export interface ParsedArgs {
  [key: string]: string | number | boolean | User | GuildMember | Role | ReturnType<Guild["channels"]["cache"]["get"]> | null;
}

export interface ParseResult {
  ok: boolean;
  error?: string;
  values: ParsedArgs;
}

/** Parses positional text-command tokens against an ArgSpec[] the same way the slash builder was generated from. */
export async function parsePrefixArgs(message: Message, tokens: string[], args: ArgSpec[]): Promise<ParseResult> {
  const values: ParsedArgs = {};
  const guild = message.guild!;
  let cursor = 0;

  for (let i = 0; i < args.length; i++) {
    const spec = args[i];
    const isLast = i === args.length - 1;
    const remaining = tokens.slice(cursor);

    if (remaining.length === 0) {
      if (spec.required) return { ok: false, error: `Missing required argument: \`${spec.name}\``, values };
      values[spec.name] = null;
      continue;
    }

    if (spec.type === "string-rest" || (isLast && spec.type === "string" && spec.required && args.length === cursor + 1)) {
      values[spec.name] = remaining.join(" ");
      cursor = tokens.length;
      continue;
    }

    const token = remaining[0];
    cursor += 1;

    switch (spec.type) {
      case "string":
        values[spec.name] = token;
        break;
      case "integer": {
        const n = parseInt(token, 10);
        if (Number.isNaN(n)) return { ok: false, error: `\`${spec.name}\` must be a whole number.`, values };
        values[spec.name] = n;
        break;
      }
      case "number": {
        const n = Number(token);
        if (Number.isNaN(n)) return { ok: false, error: `\`${spec.name}\` must be a number.`, values };
        values[spec.name] = n;
        break;
      }
      case "boolean":
        values[spec.name] = ["true", "yes", "y", "1"].includes(token.toLowerCase());
        break;
      case "user": {
        const id = extractId(token);
        if (!id) return { ok: false, error: `\`${spec.name}\` must be a user mention or ID.`, values };
        const member = await guild.members.fetch(id).catch(() => null);
        if (!member) return { ok: false, error: `Could not find a member for \`${spec.name}\`.`, values };
        values[spec.name] = member.user;
        break;
      }
      case "role": {
        const id = extractId(token);
        if (!id) return { ok: false, error: `\`${spec.name}\` must be a role mention or ID.`, values };
        const role = guild.roles.cache.get(id) ?? (await guild.roles.fetch(id).catch(() => null));
        if (!role) return { ok: false, error: `Could not find a role for \`${spec.name}\`.`, values };
        values[spec.name] = role;
        break;
      }
      case "channel": {
        const id = extractId(token);
        if (!id) return { ok: false, error: `\`${spec.name}\` must be a channel mention or ID.`, values };
        const channel = guild.channels.cache.get(id) ?? (await guild.channels.fetch(id).catch(() => null));
        if (!channel) return { ok: false, error: `Could not find a channel for \`${spec.name}\`.`, values };
        values[spec.name] = channel;
        break;
      }
    }
  }
  return { ok: true, values };
}
