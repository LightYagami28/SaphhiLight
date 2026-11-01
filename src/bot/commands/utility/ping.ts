import { infoEmbed } from "@bot/utils/embeds";
import { SimpleCommand } from "@bot/structures/command";

const command: SimpleCommand = {
  kind: "simple",
  name: "ping",
  description: "Check the bot's latency.",
  category: "utility",
  async execute(ctx) {
    await ctx.reply({ embeds: [infoEmbed(`🏓 Pong! WebSocket: \`${ctx.client.ws.ping}ms\``)] });
  },
};

export default command;
