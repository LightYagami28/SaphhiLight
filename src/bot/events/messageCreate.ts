import { Message, PermissionsBitField } from "discord.js";
import { BotEvent } from "@bot/handlers/eventHandler";
import { SimpleCommand } from "@bot/structures/command";
import { PrefixContext } from "@bot/structures/context";
import { parsePrefixArgs } from "@bot/structures/args";
import { checkCooldown } from "@bot/utils/cooldowns";
import { isOwner, isServerManager } from "@bot/utils/permissions";
import { errorEmbed } from "@bot/utils/embeds";
import { getPrefixes } from "@database/repositories/guildConfig";
import { getCustomCommandByNameOrAlias, getDefaultCommandSettings } from "@database/repositories/commands";
import { executeActions } from "@bot/modules/actions";
import { scanMessage } from "@bot/modules/automod/engine";

function resolvePrefix(content: string, prefixes: string[], mentionId: string): string | null {
  const mentionPrefixes = [`<@${mentionId}>`, `<@!${mentionId}>`];
  for (const p of [...mentionPrefixes, ...prefixes]) {
    if (content.toLowerCase().startsWith(p.toLowerCase())) return p;
  }
  return null;
}

type Client = Parameters<BotEvent<"messageCreate">["execute"]>[0];
type GuildMessage = Message<true>;
type Denial = { silent: true } | { silent: false; reply: string } | null;

const SILENT: Denial = { silent: true };

function hasAllowedRole(message: GuildMessage, roleRestrict: string[]): boolean {
  if (!roleRestrict.length) return true;
  return message.member!.roles.cache.some((r) => roleRestrict.includes(r.id)) || isServerManager(message.member!);
}

function lacksPermission(command: SimpleCommand, message: GuildMessage): boolean {
  return (
    !!command.requiredPermissions?.length &&
    !isServerManager(message.member!) &&
    !message.member!.permissions.has(new PermissionsBitField(command.requiredPermissions))
  );
}

/** Why a prefix command invocation is refused: silently, with a reply, or not at all (null). */
function prefixCommandDenial(client: Client, command: SimpleCommand, message: GuildMessage): Denial {
  if (command.ownerOnly && !isOwner(message.author.id)) return SILENT;
  if (lacksPermission(command, message)) return { silent: false, reply: "You do not have permission to use this command." };

  const settings = getDefaultCommandSettings(message.guildId, command.name);
  if (!settings.enabled || !hasAllowedRole(message, settings.roleRestrict)) return SILENT;
  if (settings.channelRestrict.length && !settings.channelRestrict.includes(message.channelId)) return SILENT;

  const cooldown = checkCooldown(client, command.name, message.author.id, settings.cooldownSeconds);
  return cooldown > 0 ? { silent: false, reply: `Please wait ${cooldown}s before using this again.` } : null;
}

async function runPrefixCommand(client: Client, command: SimpleCommand, message: GuildMessage, rest: string[]): Promise<void> {
  const denial = prefixCommandDenial(client, command, message);
  if (denial) {
    if (!denial.silent) await message.reply({ embeds: [errorEmbed(denial.reply)] });
    return;
  }
  const parsed = await parsePrefixArgs(message, rest, command.args ?? []);
  if (!parsed.ok) {
    await message.reply({ embeds: [errorEmbed(parsed.error!)] });
    return;
  }
  try {
    await command.execute(new PrefixContext(message as any, parsed.values));
  } catch (err) {
    console.error(`[command:${command.name}]`, err);
    await message.reply({ embeds: [errorEmbed("Something went wrong running that command.")] });
  }
}

async function runCustomCommand(client: Client, message: GuildMessage, name: string): Promise<void> {
  const custom = getCustomCommandByNameOrAlias(message.guildId, name);
  if (!custom?.prefixEnabled) return;
  if (custom.roleRestrict.length && !message.member!.roles.cache.some((r) => custom.roleRestrict.includes(r.id))) return;
  if (custom.channelRestrict.length && !custom.channelRestrict.includes(message.channelId)) return;
  if (checkCooldown(client, `custom:${custom.name}`, message.author.id, custom.cooldownSeconds) > 0) return;

  await executeActions(custom.actions, { member: message.member!, channel: message.channel as any });
  if (custom.autoDeleteSeconds) {
    setTimeout(() => message.delete().catch(() => null), custom.autoDeleteSeconds * 1000);
  }
}

const event: BotEvent<"messageCreate"> = {
  name: "messageCreate",
  async execute(client, message) {
    if (!message.inGuild() || message.author.bot) return;
    if (!client.ownsGuild(message.guildId)) return;

    await scanMessage(message).catch((err) => console.error("[automod]", err));

    const usedPrefix = resolvePrefix(message.content, getPrefixes(message.guildId), client.user!.id);
    if (!usedPrefix) return;

    const withoutPrefix = message.content.slice(usedPrefix.length).trim();
    if (!withoutPrefix) return;
    const [rawName, ...rest] = withoutPrefix.split(/\s+/);
    const name = rawName.toLowerCase();

    const registered = client.commands.get(name) ?? client.commands.get(client.aliases.get(name) ?? "");
    if (registered?.kind === "simple") await runPrefixCommand(client, registered, message, rest);
    else await runCustomCommand(client, message, name);
  },
};

export default event;
