import { ChannelType, Collection, GuildMember, PermissionsBitField, Role, User } from "discord.js";
import { mock } from "node:test";

export function spy<R = undefined>(impl: (...args: any[]) => R = (() => undefined) as any) {
  return mock.fn(impl);
}

// Hand-built stand-ins for discord.js objects. Only the surface the bot reads is modelled; every
// mutating method is a node:test mock so tests can assert on what the bot asked Discord to do.

// Prototype getters (e.g. Role#position) would reject plain assignment, so own properties are defined explicitly.
function define<T extends object>(target: T, props: Record<string, unknown>): T {
  for (const [key, value] of Object.entries(props)) {
    Object.defineProperty(target, key, { value, writable: true, configurable: true, enumerable: true });
  }
  return target;
}

export const GUILD_ID = "100000000000000001";
let seq = 0;
export const snow = (): string => String(200000000000000000n + BigInt(++seq));

export function makeRole(o: any = {}): any {
  const id = o.id ?? snow();
  const role: any = Object.create(Role.prototype);
  define(role, {
    id,
    name: o.name ?? `role-${id}`,
    position: o.position ?? 1,
    managed: o.managed ?? false,
    color: o.color ?? 0,
    permissions: { bitfield: o.permissions ?? 0n },
    guild: { id: o.guildId ?? GUILD_ID },
  });
  return role;
}

export function makeUser(o: any = {}): any {
  const id = o.id ?? snow();
  const username = o.username ?? `user${id}`;
  const createdTimestamp = o.createdTimestamp ?? Date.now() - 365 * 24 * 3_600_000;
  const user: any = Object.create(User.prototype);
  define(user, {
    id,
    username,
    tag: o.tag ?? `${username}#0`,
    bot: o.bot ?? false,
    createdTimestamp,
    createdAt: new Date(createdTimestamp),
    avatar: o.avatar === undefined ? "avatarhash" : o.avatar,
    flags: o.flags,
    displayAvatarURL: () => "https://cdn.example/avatar.png",
    send: o.send ?? spy(async () => ({})),
  });
  return user;
}

export function makeChannel(o: any = {}): any {
  const id = o.id ?? snow();
  const sent: any[] = [];
  const channel: any = {
    id,
    name: o.name ?? `chan-${id}`,
    guildId: o.guildId ?? GUILD_ID,
    type: o.type ?? ChannelType.GuildText,
    isTextBased: () => o.textBased ?? true,
    sent,
    messages: { delete: o.deleteMessage ?? spy(async () => undefined) },
    send: o.send ??
      spy(async (payload: unknown) => {
        sent.push(payload);
        return { id: snow(), delete: spy(async () => undefined), crosspost: spy(async () => undefined) };
      }),
  };
  if (o.noGuild) delete channel.guildId;
  return channel;
}

export function makeGuild(o: any = {}): any {
  const id = o.id ?? GUILD_ID;
  const roles = new Collection<string, any>();
  for (const r of o.roles ?? []) roles.set(r.id, r);
  const guild: any = {
    id,
    name: o.name ?? "Test Guild",
    ownerId: o.ownerId ?? "owner-id",
    memberCount: o.memberCount ?? 10,
    premiumSubscriptionCount: o.boosts,
    iconURL: () => o.icon ?? null,
    roles: { cache: roles, fetch: async (rid: string) => roles.get(rid) ?? null },
    members: {
      cache: new Collection<string, any>(),
      me: undefined as any,
      fetchMe: async () => {
        if (!guild.members.fetchedMe) throw new Error("no me");
        return guild.members.fetchedMe;
      },
      fetchedMe: undefined as any,
      fetch: async (uid: string) => {
        const m = guild.members.cache.get(uid);
        if (!m) throw new Error("Unknown Member");
        return m;
      },
      ban: spy(async () => undefined),
      unban: spy(async () => undefined),
    },
    channels: {
      cache: new Collection<string, any>(),
      fetch: async (cid: string) => {
        const c = guild.channels.cache.get(cid);
        if (!c) throw new Error("Unknown Channel");
        return c;
      },
    },
    banned: new Set<string>(),
    bans: {
      fetch: async (uid: string) => {
        if (!guild.banned.has(uid)) throw new Error("Unknown Ban");
        return { user: { id: uid } };
      },
    },
  };
  return guild;
}

export function addChannel(guild: any, channel: any): any {
  guild.channels.cache.set(channel.id, channel);
  channel.guildId = channel.guildId ?? guild.id;
  return channel;
}

export function makeMember(o: any = {}): any {
  const user = o.user ?? makeUser({ id: o.id, bot: o.bot });
  const roleObjs: any[] = (o.roles ?? []).map((r: any) => (typeof r === "string" ? { id: r, position: 0 } : r));
  const cache = new Collection<string, any>();
  for (const r of roleObjs) cache.set(r.id, r);
  const member: any = Object.create(GuildMember.prototype);
  define(member, {
    id: user.id,
    user,
    guild: o.guild,
    displayName: o.displayName ?? user.username,
    pending: o.pending ?? false,
    premiumSince: o.premiumSince ?? null,
    joinedTimestamp: o.joinedTimestamp,
    permissions: new PermissionsBitField(o.permissions ?? 0n),
    moderatable: o.moderatable ?? true,
    kickable: o.kickable ?? true,
    bannable: o.bannable ?? true,
    timedOut: o.timedOut ?? false,
    isCommunicationDisabled() {
      return this.timedOut;
    },
    send: o.send ?? spy(async () => ({})),
    kick: o.kick ?? spy(async () => undefined),
    ban: o.ban ?? spy(async () => undefined),
    timeout: o.timeout ?? spy(async () => undefined),
  });
  define(member, { roles: {
    cache,
    get highest() {
      return [...cache.values()].reduce((a, b) => (b.position > a.position ? b : a), { id: "none", position: 0 });
    },
    add: o.rolesAdd ?? spy(async (rid: string) => void cache.set(rid, { id: rid, position: 0 })),
    remove: o.rolesRemove ?? spy(async (rid: string) => void cache.delete(rid)),
    set: o.rolesSet ?? spy(async (ids: string[]) => {
      cache.clear();
      for (const rid of ids) cache.set(rid, { id: rid, position: 0 });
    }),
  } });
  if (o.guild && o.register !== false) o.guild.members.cache.set(member.id, member);
  return member;
}

/** Registers `member` as the bot's own guild member (guild.members.me). */
export function setMe(guild: any, member: any): any {
  guild.members.me = member;
  return member;
}

export function makeMessage(o: any = {}): any {
  const guild = o.guild;
  const channel = o.channel ?? makeChannel({ guildId: guild?.id });
  const author = o.author ?? o.member?.user ?? makeUser();
  const msg: any = {
    id: o.id ?? snow(),
    content: o.content ?? "",
    author,
    member: o.member === undefined ? undefined : o.member,
    guild,
    guildId: guild?.id,
    channel,
    channelId: channel.id,
    url: "https://discord.com/channels/x/y/z",
    mentions: { users: new Collection<string, any>(), roles: new Collection<string, any>() },
    inGuild: () => o.inGuild ?? true,
    reply: o.reply ?? spy(async () => ({})),
    delete: o.delete ?? spy(async () => undefined),
  };
  return msg;
}

/** Silences and records one console method for the duration of a test. */
export function quiet(method: "log" | "warn" | "error") {
  return mock.method(console, method, () => undefined);
}

/** Lets pending microtasks / zero-delay timers run. */
export const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

/** Runs `fn` for each item strictly one after the other. */
export function each<T>(items: readonly T[], fn: (item: T) => Promise<unknown>): Promise<unknown> {
  return items.reduce<Promise<unknown>>((previous, item) => previous.then(() => fn(item)), Promise.resolve());
}
