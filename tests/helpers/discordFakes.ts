import { Collection, PermissionsBitField } from "discord.js";

export type Vals = Record<string, any>;

/** Minimal hand-built stand-ins for discord.js objects; they record the calls the commands make. */

export function fakeOptions(vals: Vals = {}, sub: string | null = null, group: string | null = null) {
  const get = (name: string) => (vals[name] === undefined ? null : vals[name]);
  return {
    getString: get,
    getInteger: get,
    getNumber: get,
    getBoolean: get,
    getUser: get,
    getRole: get,
    getChannel: get,
    getSubcommand: () => sub,
    getSubcommandGroup: () => group,
  };
}

export function fakeUser(id: string, extra: Vals = {}) {
  const sent: any[] = [];
  return {
    id,
    tag: `user${id}#0`,
    bot: false,
    createdTimestamp: 1_600_000_000_000,
    sent,
    displayAvatarURL: () => "https://cdn.example/avatar.png",
    send: async (payload: any) => {
      sent.push(payload);
      return {};
    },
    toString: () => `<@${id}>`,
    ...extra,
  };
}

export function fakeRole(id: string, extra: Vals = {}) {
  return {
    id,
    name: `role-${id}`,
    color: 0,
    hexColor: "#000000",
    position: 1,
    managed: false,
    mentionable: false,
    hoist: false,
    members: new Collection<string, any>(),
    permissions: new PermissionsBitField(0n),
    guild: { id: extra.guildId ?? "g1" },
    toString: () => `<@&${id}>`,
    ...extra,
  };
}

export function fakeChannel(id: string, extra: Vals = {}) {
  const calls = { sent: [] as any[], overwrites: [] as any[], slowmode: [] as number[], deleted: [] as any[] };
  const messages = new Collection<string, any>();
  const channel: any = {
    id,
    guildId: "g1",
    type: 0,
    calls,
    messages: {
      cache: messages,
      fetch: async (arg: any) => {
        if (typeof arg === "string") {
          const m = messages.get(arg);
          if (!m) throw new Error("Unknown Message");
          return m;
        }
        return messages;
      },
    },
    isTextBased: () => true,
    send: async (payload: any) => {
      calls.sent.push(payload);
      return { id: `sent-${calls.sent.length}` };
    },
    permissionOverwrites: {
      edit: async (target: any, perms: any) => {
        calls.overwrites.push({ target, perms });
      },
    },
    setRateLimitPerUser: async (n: number) => {
      calls.slowmode.push(n);
    },
    bulkDelete: async (msgs: any[]) => {
      calls.deleted.push(msgs);
      return new Collection(msgs.map((m: any) => [m.id, m]));
    },
    toString: () => `<#${id}>`,
    ...extra,
  };
  return channel;
}

export function fakeMessage(id: string, authorId: string) {
  const reacted: string[] = [];
  return { id, author: { id: authorId }, reacted, react: async (e: string) => void reacted.push(e) };
}

export function fakeGuild(id = "g1", opts: Vals = {}) {
  const calls = { bans: [] as any[], unbans: [] as any[] };
  const everyone = fakeRole(id, { name: "@everyone", position: 0, guildId: id });
  const rolesCache = new Collection<string, any>([[id, everyone]]);
  const members = new Collection<string, any>();
  const channelsCache = new Collection<string, any>();
  const channelsById = new Collection<string, any>();
  const banned = new Set<string>();
  const me: any = fakeMember(fakeUser("bot"), { position: opts.botPosition ?? 50, permissions: new PermissionsBitField(PermissionsBitField.All) });
  const guild: any = {
    id,
    name: "Test Guild",
    ownerId: opts.ownerId ?? "owner",
    calls,
    banned,
    addRole(role: any) {
      rolesCache.set(role.id, role);
      role.guild = { id };
      return role;
    },
    addMember(member: any) {
      members.set(member.id, member);
      member.guild = guild;
      return member;
    },
    addChannel(channel: any, cache = true) {
      channelsById.set(channel.id, channel);
      if (cache) channelsCache.set(channel.id, channel);
      return channel;
    },
    roles: {
      everyone,
      cache: rolesCache,
      fetch: async (roleId: string) => rolesCache.get(roleId) ?? null,
    },
    members: {
      me: opts.noMe ? null : me,
      fetchMe: async () => {
        if (opts.noFetchMe) throw new Error("no me");
        return me;
      },
      fetch: async (userId?: string) => {
        if (userId === undefined) return members;
        const m = members.get(userId);
        if (!m) throw new Error("Unknown Member");
        return m;
      },
      ban: async (userId: string, o: any) => void calls.bans.push({ userId, ...o }),
      unban: async (userId: string, reason?: string) => void calls.unbans.push({ userId, reason }),
    },
    bans: {
      fetch: async (userId: string) => {
        if (!banned.has(userId)) throw new Error("Unknown Ban");
        return { user: { id: userId } };
      },
    },
    channels: {
      cache: channelsCache,
      fetch: async (channelId: string) => {
        const c = channelsById.get(channelId);
        if (!c) throw new Error("Unknown Channel");
        return c;
      },
    },
  };
  members.set("bot", me);
  me.guild = guild;
  return guild;
}

export function fakeMember(user: any, opts: Vals = {}) {
  const calls = { timeouts: [] as any[], kicks: [] as any[], added: [] as string[], removed: [] as string[] };
  const cache = new Collection<string, any>();
  for (const r of opts.roles ?? []) cache.set(r.id, r);
  const member: any = {
    id: user.id,
    user,
    calls,
    guild: opts.guild ?? { id: "g1" },
    joinedTimestamp: opts.joinedTimestamp ?? null,
    moderatable: opts.moderatable ?? true,
    kickable: opts.kickable ?? true,
    bannable: opts.bannable ?? true,
    permissions: opts.permissions ?? new PermissionsBitField(0n),
    muted: opts.muted ?? false,
    roles: {
      highest: { position: opts.position ?? 1 },
      cache,
      add: async (roleId: string) => void calls.added.push(roleId),
      remove: async (roleId: string) => void calls.removed.push(roleId),
    },
    isCommunicationDisabled: () => member.muted,
    timeout: async (ms: number | null, reason?: string) => void calls.timeouts.push({ ms, reason }),
    kick: async (reason?: string) => void calls.kicks.push(reason),
  };
  return member;
}

export function fakeClient(extra: Vals = {}) {
  return { ws: { ping: 42 }, commands: new Map<string, any>(), users: { fetch: async () => null }, ...extra };
}

export function fakeCtx(opts: Vals = {}) {
  const guild = opts.guild ?? fakeGuild();
  const user = opts.user ?? fakeUser("mod");
  const vals = opts.values ?? {};
  const replies: any[] = [];
  const get = (name: string) => (vals[name] === undefined ? null : vals[name]);
  return {
    isSlash: false,
    client: opts.client ?? fakeClient(),
    guild,
    channel: opts.channel ?? fakeChannel("ch-current"),
    member: opts.member ?? fakeMember(user, { guild }),
    user,
    replies,
    reply: async (payload: any) => {
      replies.push(payload);
      return null;
    },
    getString: get,
    getInteger: get,
    getNumber: get,
    getBoolean: get,
    getUser: get,
    getMember: get,
    getRole: get,
    getChannel: get,
    getSubcommand: () => null,
  } as any;
}

export function fakeInteraction(opts: Vals = {}) {
  const guild = opts.guild ?? fakeGuild();
  const user = opts.user ?? fakeUser("mod");
  const replies: any[] = [];
  const edits: any[] = [];
  const state = { deferred: false };
  return {
    guildId: guild.id,
    guild,
    user,
    member: opts.member ?? fakeMember(user, { guild }),
    channel: opts.channel ?? fakeChannel("ch-current"),
    client: opts.client ?? fakeClient(),
    options: fakeOptions(opts.values ?? {}, opts.sub ?? null, opts.group ?? null),
    replies,
    edits,
    state,
    reply: async (payload: any) => void replies.push(payload),
    deferReply: async () => {
      state.deferred = true;
    },
    editReply: async (payload: any) => void edits.push(payload),
  } as any;
}

/** Description of the first embed of a reply payload. */
export function description(payload: any): string {
  return payload.embeds[0].data.description;
}
