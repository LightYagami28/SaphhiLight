import { PermissionsBitField } from "discord.js";
import { BotEvent } from "@bot/handlers/eventHandler";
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

const event: BotEvent<"messageCreate"> = {
  name: "messageCreate",
  async execute(client, message) {
    if (!message.inGuild() || message.author.bot) return;
    if (!client.ownsGuild(message.guildId)) return;

    await scanMessage(message).catch((err) => console.error("[automod]", err));

    const prefixes = getPrefixes(message.guildId);
    const usedPrefix = resolvePrefix(message.content, prefixes, client.user!.id);
    if (!usedPrefix) return;

    const withoutPrefix = message.content.slice(usedPrefix.length).trim();
    if (!withoutPrefix) return;
    const [rawName, ...rest] = withoutPrefix.split(/\s+/);
    const name = rawName.toLowerCase();

    const registered = client.commands.get(name) ?? client.commands.get(client.aliases.get(name) ?? "");
    if (registered && registered.kind === "simple") {
      if (registered.ownerOnly && !isOwner(message.author.id)) return;
      if (
        registered.requiredPermissions?.length &&
        !isServerManager(message.member!) &&
        !message.member!.permissions.has(new PermissionsBitField(registered.requiredPermissions))
      ) {
        await message.reply({ embeds: [errorEmbed("You do not have permission to use this command.")] });
        return;
      }

      const settings = getDefaultCommandSettings(message.guildId, registered.name);
      if (!settings.enabled) return;
      if (
        settings.roleRestrict.length &&
        !message.member!.roles.cache.some((r) => settings.roleRestrict.includes(r.id)) &&
        !isServerManager(message.member!)
      ) {
        return;
      }
      if (settings.channelRestrict.length && !settings.channelRestrict.includes(message.channelId)) return;

      const cooldown = checkCooldown(client, registered.name, message.author.id, settings.cooldownSeconds);
      if (cooldown > 0) {
        await message.reply({ embeds: [errorEmbed(`Please wait ${cooldown}s before using this again.`)] });
        return;
      }

      const parsed = await parsePrefixArgs(message, rest, registered.args ?? []);
      if (!parsed.ok) {
        await message.reply({ embeds: [errorEmbed(parsed.error!)] });
        return;
      }
      try {
        await registered.execute(new PrefixContext(message as any, parsed.values));
      } catch (err) {
        console.error(`[command:${registered.name}]`, err);
        await message.reply({ embeds: [errorEmbed("Something went wrong running that command.")] });
      }
      return;
    }

    const custom = getCustomCommandByNameOrAlias(message.guildId, name);
    if (custom && custom.prefixEnabled) {
      if (custom.roleRestrict.length && !message.member!.roles.cache.some((r) => custom.roleRestrict.includes(r.id))) return;
      if (custom.channelRestrict.length && !custom.channelRestrict.includes(message.channelId)) return;
      const cooldown = checkCooldown(client, `custom:${custom.name}`, message.author.id, custom.cooldownSeconds);
      if (cooldown > 0) return;

      await executeActions(custom.actions, { member: message.member!, channel: message.channel as any });
      if (custom.autoDeleteSeconds) {
        setTimeout(() => message.delete().catch(() => null), custom.autoDeleteSeconds * 1000);
      }
    }
  },
};

export default event;
