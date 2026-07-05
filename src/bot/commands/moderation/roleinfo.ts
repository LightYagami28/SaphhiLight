import { EmbedBuilder } from "discord.js";
import { SimpleCommand } from "@bot/structures/command";
import { COLORS } from "@bot/utils/embeds";
import { errorEmbed } from "@bot/utils/embeds";

const command: SimpleCommand = {
  kind: "simple",
  name: "roleinfo",
  description: "Show information about a role.",
  category: "utility",
  args: [{ name: "role", description: "Role to inspect", type: "role", required: true }],
  async execute(ctx) {
    const role = ctx.getRole("role");
    if (!role) return void ctx.reply({ embeds: [errorEmbed("Role not found.")] });

    const embed = new EmbedBuilder()
      .setColor(role.color || COLORS.info)
      .setTitle(role.name)
      .addFields(
        { name: "ID", value: role.id, inline: true },
        { name: "Color", value: role.hexColor, inline: true },
        { name: "Members", value: String(role.members.size), inline: true },
        { name: "Position", value: String(role.position), inline: true },
        { name: "Mentionable", value: role.mentionable ? "Yes" : "No", inline: true },
        { name: "Hoisted", value: role.hoist ? "Yes" : "No", inline: true },
      );
    await ctx.reply({ embeds: [embed] });
  },
};

export default command;
