import { SimpleCommand } from "@bot/structures/command";
import { infoEmbed } from "@bot/utils/embeds";
import { getPrefixes } from "@database/repositories/guildConfig";

const command: SimpleCommand = {
  kind: "simple",
  name: "help",
  description: "List available commands.",
  category: "utility",
  aliases: ["commands"],
  async execute(ctx) {
    const byCategory = new Map<string, string[]>();
    for (const cmd of ctx.client.commands.values()) {
      const name = cmd.kind === "slash" ? (cmd.data.name as string) : cmd.name;
      const list = byCategory.get(cmd.category) ?? [];
      list.push(name);
      byCategory.set(cmd.category, list);
    }

    const prefix = getPrefixes(ctx.guild.id)[0];
    const sections = [...byCategory.entries()]
      .map(([category, names]) => {
        const list = names.map((n) => `\`${n}\``).join(", ");
        return `**${category[0].toUpperCase()}${category.slice(1)}**\n${list}`;
      })
      .join("\n\n");

    await ctx.reply({ embeds: [infoEmbed(`Prefix: \`${prefix}\` (or mention me)\n\n${sections}`)] });
  },
};

export default command;
