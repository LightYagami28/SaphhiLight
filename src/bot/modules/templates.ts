import { ActionRowBuilder, BaseMessageOptions, ButtonBuilder, ButtonStyle, MessageActionRowComponentBuilder, StringSelectMenuBuilder } from "discord.js";
import { Template } from "@database/repositories/commands";

const STYLE_MAP: Record<string, ButtonStyle> = {
  Primary: ButtonStyle.Primary,
  Secondary: ButtonStyle.Secondary,
  Success: ButtonStyle.Success,
  Danger: ButtonStyle.Danger,
};

/** Renders a stored Template into a sendable Discord message payload, wiring button/select customIds back to `componentRouter`. */
export function buildTemplateMessage(template: Template): BaseMessageOptions {
  const payload: BaseMessageOptions = {
    content: template.content.text || undefined,
    embeds: template.content.embeds ?? [],
  };

  const rows: ActionRowBuilder<MessageActionRowComponentBuilder>[] = [];

  if (template.content.buttons?.length) {
    const row = new ActionRowBuilder<ButtonBuilder>();
    for (const btn of template.content.buttons.slice(0, 5)) {
      row.addComponents(
        new ButtonBuilder()
          .setCustomId(`tplbtn:${template.id}:${btn.id}`)
          .setLabel(btn.label)
          .setStyle(STYLE_MAP[btn.style] ?? ButtonStyle.Secondary),
      );
    }
    rows.push(row);
  }

  if (template.content.selectMenu) {
    const menu = template.content.selectMenu;
    const select = new StringSelectMenuBuilder()
      .setCustomId(`tplsel:${template.id}:${menu.id}`)
      .setPlaceholder(menu.placeholder || "Select an option")
      .addOptions(menu.options.slice(0, 25).map((opt) => ({ label: opt.label, value: opt.id })));
    rows.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select));
  }

  if (rows.length) payload.components = rows;
  return payload;
}
