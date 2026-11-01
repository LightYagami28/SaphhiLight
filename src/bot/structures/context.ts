import {
  BaseMessageOptions,
  ChatInputCommandInteraction,
  Guild,
  GuildMember,
  GuildTextBasedChannel,
  Message,
  Role,
  User,
} from "discord.js";
import { ParsedArgs } from "./args";
import { BotClient } from "./botClient";

export type ReplyPayload = string | (BaseMessageOptions & { ephemeral?: boolean });

export interface CommandContext {
  readonly isSlash: boolean;
  readonly client: BotClient;
  readonly guild: Guild;
  readonly channel: GuildTextBasedChannel;
  readonly member: GuildMember;
  readonly user: User;
  reply(payload: ReplyPayload): Promise<Message | null>;
  getString(name: string): string | null;
  getInteger(name: string): number | null;
  getNumber(name: string): number | null;
  getBoolean(name: string): boolean | null;
  getUser(name: string): User | null;
  getMember(name: string): GuildMember | null;
  getRole(name: string): Role | null;
  getChannel(name: string): GuildTextBasedChannel | null;
  getSubcommand(): string | null;
}

export class SlashContext implements CommandContext {
  readonly isSlash = true;
  constructor(private readonly interaction: ChatInputCommandInteraction<"cached">) {}

  get client() {
    return this.interaction.client as BotClient;
  }
  get guild() {
    return this.interaction.guild!;
  }
  get channel() {
    return this.interaction.channel as GuildTextBasedChannel;
  }
  get member() {
    return this.interaction.member as GuildMember;
  }
  get user() {
    return this.interaction.user;
  }

  async reply(payload: ReplyPayload): Promise<Message | null> {
    const normalized = typeof payload === "string" ? { content: payload } : payload;
    if (this.interaction.deferred || this.interaction.replied) {
      return this.interaction.followUp(normalized) as unknown as Promise<Message>;
    }
    await this.interaction.reply(normalized);
    return this.interaction.fetchReply().catch(() => null);
  }

  getString(name: string) {
    return this.interaction.options.getString(name);
  }
  getInteger(name: string) {
    return this.interaction.options.getInteger(name);
  }
  getNumber(name: string) {
    return this.interaction.options.getNumber(name);
  }
  getBoolean(name: string) {
    return this.interaction.options.getBoolean(name);
  }
  getUser(name: string) {
    return this.interaction.options.getUser(name);
  }
  getMember(name: string) {
    return this.interaction.options.getMember(name) as GuildMember | null;
  }
  getRole(name: string) {
    return this.interaction.options.getRole(name) as Role | null;
  }
  getChannel(name: string) {
    return this.interaction.options.getChannel(name) as unknown as GuildTextBasedChannel | null;
  }
  getSubcommand() {
    try {
      return this.interaction.options.getSubcommand(false);
    } catch {
      return null;
    }
  }
}

export class PrefixContext implements CommandContext {
  readonly isSlash = false;
  constructor(
    private readonly message: Message<true>,
    private readonly values: ParsedArgs,
  ) {}

  get client() {
    return this.message.client as BotClient;
  }
  get guild() {
    return this.message.guild!;
  }
  get channel() {
    return this.message.channel as GuildTextBasedChannel;
  }
  get member() {
    return this.message.member!;
  }
  get user() {
    return this.message.author;
  }

  reply(payload: ReplyPayload): Promise<Message | null> {
    const normalized = typeof payload === "string" ? { content: payload } : payload;
    const rest: Record<string, unknown> = { ...normalized };
    delete rest.ephemeral;
    return this.message.reply({ ...rest, allowedMentions: { repliedUser: false } });
  }

  getString(name: string) {
    const v = this.values[name];
    return typeof v === "string" ? v : null;
  }
  getInteger(name: string) {
    const v = this.values[name];
    return typeof v === "number" ? Math.trunc(v) : null;
  }
  getNumber(name: string) {
    const v = this.values[name];
    return typeof v === "number" ? v : null;
  }
  getBoolean(name: string) {
    const v = this.values[name];
    return typeof v === "boolean" ? v : null;
  }
  getUser(name: string) {
    const v = this.values[name];
    return v instanceof User ? v : null;
  }
  getMember(name: string) {
    const v = this.values[name];
    return v instanceof GuildMember ? v : null;
  }
  getRole(name: string) {
    const v = this.values[name];
    return v instanceof Role ? v : null;
  }
  getChannel(name: string) {
    const v = this.values[name];
    return (v ?? null) as GuildTextBasedChannel | null;
  }
  getSubcommand() {
    const v = this.values.__subcommand;
    return typeof v === "string" ? v : null;
  }
}
