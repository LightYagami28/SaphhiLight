import { ButtonInteraction, StringSelectMenuInteraction } from "discord.js";
import { getTemplateById } from "@database/repositories/commands";
import { executeAction } from "./actions";
import { errorEmbed } from "@bot/utils/embeds";

/**
 * Routes button/select-menu interactions produced by Message Templates.
 * customId scheme: `tplbtn:<templateId>:<buttonId>` / `tplsel:<templateId>:<menuId>`,
 * with select menu option `value` set to the chosen option's id.
 */
export async function handleComponentInteraction(
  interaction: ButtonInteraction<"cached"> | StringSelectMenuInteraction<"cached">,
): Promise<void> {
  const [kind, templateIdRaw, componentId] = interaction.customId.split(":");
  if (kind !== "tplbtn" && kind !== "tplsel") return;

  const template = getTemplateById(Number(templateIdRaw));
  if (!template) {
    await interaction.reply({ embeds: [errorEmbed("This component no longer exists.")], ephemeral: true });
    return;
  }

  const action =
    kind === "tplbtn"
      ? template.content.buttons?.find((b) => b.id === componentId)?.action
      : template.content.selectMenu?.options.find(
          (o) => o.id === (interaction as StringSelectMenuInteraction).values[0],
        )?.action;

  if (!action) {
    await interaction.reply({ embeds: [errorEmbed("This component has no action configured.")], ephemeral: true });
    return;
  }

  await executeAction(action, { member: interaction.member, channel: interaction.channel! });
  if (!interaction.replied && !interaction.deferred) {
    await interaction.deferUpdate().catch(() => null);
  }
}
