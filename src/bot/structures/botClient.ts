import { Client, Collection, GatewayIntentBits, Partials } from "discord.js";
import { BotCommand } from "./command";

export interface CooldownEntry {
  expiresAt: number;
}

export class BotClient extends Client {
  public readonly commands = new Collection<string, BotCommand>();
  public readonly aliases = new Collection<string, string>();
  public readonly cooldowns = new Collection<string, Map<string, CooldownEntry>>();
  /** Set only on branded instances: the exact guild(s) this dedicated token is responsible for. */
  public brandedGuildIds: Set<string> | null = null;
  /** Set only on the main bot: guilds that have an active Custom Branding subscription and are therefore handled by a dedicated instance instead. */
  public excludedGuildIds: Set<string> = new Set();
  public readonly isBranded: boolean;

  constructor(isBranded = false) {
    super({
      intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildModeration,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.GuildMessageReactions,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildVoiceStates,
        GatewayIntentBits.GuildPresences,
        GatewayIntentBits.GuildExpressions,
      ],
      partials: [Partials.Message, Partials.Channel, Partials.Reaction, Partials.GuildMember, Partials.User],
    });
    this.isBranded = isBranded;
  }

  /** Whether this client instance is responsible for handling events for a given guild (relevant when branded instances are running side-by-side with the main bot). */
  ownsGuild(guildId: string): boolean {
    if (this.brandedGuildIds) return this.brandedGuildIds.has(guildId);
    return !this.excludedGuildIds.has(guildId);
  }
}
