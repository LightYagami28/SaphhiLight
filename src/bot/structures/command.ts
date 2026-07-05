import {
  ChatInputCommandInteraction,
  PermissionResolvable,
  PermissionsBitField,
  SlashCommandBuilder,
  SlashCommandOptionsOnlyBuilder,
  SlashCommandSubcommandsOnlyBuilder,
} from "discord.js";
import { ArgSpec, applyArgsToBuilder } from "./args";
import { CommandContext } from "./context";

export interface SimpleCommand {
  kind: "simple";
  name: string;
  description: string;
  aliases?: string[];
  args?: ArgSpec[];
  ownerOnly?: boolean;
  requiredPermissions?: PermissionResolvable[];
  category: string;
  execute(ctx: CommandContext): Promise<void>;
}

export interface SlashOnlyCommand {
  kind: "slash";
  data: SlashCommandBuilder | SlashCommandOptionsOnlyBuilder | SlashCommandSubcommandsOnlyBuilder;
  ownerOnly?: boolean;
  category: string;
  execute(interaction: ChatInputCommandInteraction<"cached">): Promise<void>;
}

export type BotCommand = SimpleCommand | SlashOnlyCommand;

export function toSlashJSON(command: BotCommand) {
  if (command.kind === "slash") return command.data.toJSON();
  const builder = applyArgsToBuilder(
    new SlashCommandBuilder().setName(command.name).setDescription(command.description),
    command.args ?? [],
  );
  if (command.requiredPermissions?.length) {
    // UI-level default only (server admins can override in Integrations settings) - the real
    // enforcement is the server-side check in interactionCreate.ts/messageCreate.ts.
    builder.setDefaultMemberPermissions(new PermissionsBitField(command.requiredPermissions).bitfield);
  }
  return builder.toJSON();
}

export function commandName(command: BotCommand): string {
  return command.kind === "slash" ? (command.data.name as string) : command.name;
}
