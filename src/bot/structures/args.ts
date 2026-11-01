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
  const mention = MENTION_RE.exec(token);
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

type TokenResult = { value: ParsedArgs[string] } | { error: string };

async function parseEntityToken(spec: ArgSpec, token: string, guild: Guild): Promise<TokenResult> {
  const id = extractId(token);
  if (!id) return { error: `\`${spec.name}\` must be a ${spec.type} mention or ID.` };
  const notFound = { error: `Could not find a ${spec.type === "user" ? "member" : spec.type} for \`${spec.name}\`.` };
  if (spec.type === "user") {
    const member = await guild.members.fetch(id).catch(() => null);
    return member ? { value: member.user } : notFound;
  }
  if (spec.type === "role") {
    const role = guild.roles.cache.get(id) ?? (await guild.roles.fetch(id).catch(() => null));
    return role ? { value: role } : notFound;
  }
  const channel = guild.channels.cache.get(id) ?? (await guild.channels.fetch(id).catch(() => null));
  return channel ? { value: channel } : notFound;
}

function parseToken(spec: ArgSpec, token: string, guild: Guild): TokenResult | Promise<TokenResult> {
  switch (spec.type) {
    case "integer": {
      const n = Number.parseInt(token, 10);
      return Number.isNaN(n) ? { error: `\`${spec.name}\` must be a whole number.` } : { value: n };
    }
    case "number": {
      const n = Number(token);
      return Number.isNaN(n) ? { error: `\`${spec.name}\` must be a number.` } : { value: n };
    }
    case "boolean":
      return { value: ["true", "yes", "y", "1"].includes(token.toLowerCase()) };
    case "user":
    case "role":
    case "channel":
      return parseEntityToken(spec, token, guild);
    default:
      return { value: token };
  }
}

/** Parses positional text-command tokens against an ArgSpec[] the same way the slash builder was generated from. */
export function parsePrefixArgs(message: Message, tokens: string[], args: ArgSpec[]): Promise<ParseResult> {
  const values: ParsedArgs = {};
  const guild = message.guild!;

  const parseFrom = async (i: number, cursor: number): Promise<ParseResult> => {
    if (i >= args.length) return { ok: true, values };
    const spec = args[i];
    const remaining = tokens.slice(cursor);

    if (remaining.length === 0) {
      if (spec.required) return { ok: false, error: `Missing required argument: \`${spec.name}\``, values };
      values[spec.name] = null;
      return parseFrom(i + 1, cursor);
    }

    const isLast = i === args.length - 1;
    if (spec.type === "string-rest" || (isLast && spec.type === "string" && spec.required && args.length === cursor + 1)) {
      values[spec.name] = remaining.join(" ");
      return parseFrom(i + 1, tokens.length);
    }

    const parsed = await parseToken(spec, remaining[0], guild);
    if ("error" in parsed) return { ok: false, error: parsed.error, values };
    values[spec.name] = parsed.value;
    return parseFrom(i + 1, cursor + 1);
  };

  return parseFrom(0, 0);
}
