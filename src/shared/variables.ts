export interface VariableContext {
  user?: {
    id: string;
    username: string;
    displayName: string;
    mention: string;
    avatarUrl: string;
    accountCreatedAt: Date;
  };
  guild?: {
    id: string;
    name: string;
    memberCount: number;
    iconUrl: string;
    boostCount: number;
  };
  channel?: {
    id: string;
    name: string;
    mention: string;
  };
  role?: {
    id: string;
    name: string;
    mention: string;
  };
  pingRoles?: string[];
  extra?: Record<string, string>;
}

/**
 * Replaces `${variable}` placeholders shared across welcome messages, templates,
 * logging embeds and social notification messages.
 */
export function applyVariables(template: string, ctx: VariableContext): string {
  const map: Record<string, string> = {
    "${user}": ctx.user?.mention ?? "",
    "${username}": ctx.user?.username ?? "",
    "${displayname}": ctx.user?.displayName ?? "",
    "${userid}": ctx.user?.id ?? "",
    "${useravatar}": ctx.user?.avatarUrl ?? "",
    "${usercreated}": ctx.user?.accountCreatedAt?.toISOString() ?? "",
    "${server}": ctx.guild?.name ?? "",
    "${servericon}": ctx.guild?.iconUrl ?? "",
    "${membercount}": ctx.guild ? String(ctx.guild.memberCount) : "",
    "${boostcount}": ctx.guild ? String(ctx.guild.boostCount) : "",
    "${channel}": ctx.channel?.mention ?? "",
    "${channelname}": ctx.channel?.name ?? "",
    "${role}": ctx.role?.mention ?? "",
    "${rolename}": ctx.role?.name ?? "",
    "${pingroles}": (ctx.pingRoles ?? []).map((id) => `<@&${id}>`).join(" "),
  };
  for (const [key, value] of Object.entries(ctx.extra ?? {})) {
    map[`\${${key}}`] = value;
  }

  let out = template;
  for (const [token, value] of Object.entries(map)) {
    out = out.split(token).join(value);
  }
  return out;
}
