import { GuildMember, GuildTextBasedChannel, TextChannel } from "discord.js";
import { CustomCommandAction } from "@database/repositories/commands";
import { applyVariables } from "@shared/variables";

export interface ActionExecutionContext {
  member: GuildMember;
  channel: GuildTextBasedChannel;
}

function ctxVariables(ctx: ActionExecutionContext) {
  return {
    user: {
      id: ctx.member.id,
      username: ctx.member.user.username,
      displayName: ctx.member.displayName,
      mention: `<@${ctx.member.id}>`,
      avatarUrl: ctx.member.user.displayAvatarURL(),
      accountCreatedAt: ctx.member.user.createdAt,
    },
    guild: {
      id: ctx.member.guild.id,
      name: ctx.member.guild.name,
      memberCount: ctx.member.guild.memberCount,
      iconUrl: ctx.member.guild.iconURL() ?? "",
      boostCount: ctx.member.guild.premiumSubscriptionCount ?? 0,
    },
    channel: { id: ctx.channel.id, name: "name" in ctx.channel ? ctx.channel.name : "", mention: `<#${ctx.channel.id}>` },
  };
}

/** Executes a single custom-command/template action (send message, DM, role mutation). Shared by custom commands, templates, and their buttons/select menus. */
export async function executeAction(action: CustomCommandAction, ctx: ActionExecutionContext): Promise<void> {
  const vars = ctxVariables(ctx);
  const text = action.content ? applyVariables(action.content, vars) : "";

  switch (action.type) {
    case "send_channel":
      await ctx.channel.send({ content: text || undefined });
      break;
    case "send_specific_channel": {
      if (!action.channelId) return;
      const target = await ctx.member.guild.channels.fetch(action.channelId).catch(() => null);
      if (target?.isTextBased()) await (target as TextChannel).send({ content: text || undefined });
      break;
    }
    case "dm_user":
      await ctx.member.send({ content: text || undefined }).catch(() => null);
      break;
    case "toggle_role": {
      if (!action.roleId) return;
      if (ctx.member.roles.cache.has(action.roleId)) await ctx.member.roles.remove(action.roleId);
      else await ctx.member.roles.add(action.roleId);
      break;
    }
    case "add_role":
      if (action.roleId) await ctx.member.roles.add(action.roleId);
      break;
    case "remove_role":
      if (action.roleId) await ctx.member.roles.remove(action.roleId);
      break;
    case "set_role":
      if (action.roleId) await ctx.member.roles.set([...ctx.member.roles.cache.keys(), action.roleId]);
      break;
  }
}

export async function executeActions(actions: CustomCommandAction[], ctx: ActionExecutionContext): Promise<void> {
  for (const action of actions) {
    await executeAction(action, ctx);
  }
}
