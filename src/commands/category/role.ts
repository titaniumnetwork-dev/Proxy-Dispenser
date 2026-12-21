import { db, schema } from "@db";
import { categoryAutocomplete } from "@utils/autocomplete";
import {
	createSlashCommandErrorEmbed,
	createUnexpectedErrorEmbed,
} from "@utils/infoEmbeds";
import { and, eq } from "drizzle-orm";
import {
	type CommandContext,
	createBooleanOption,
	createRoleOption,
	createStringOption,
	Declare,
	Options,
	SubCommand,
} from "seyfert";
import { MessageFlags } from "seyfert/lib/types";
import { t } from "try";

const options = {
	category: createStringOption({
		description: "The category to set the role for",
		required: true,
		autocomplete: categoryAutocomplete,
	}),
	role: createRoleOption({
		description:
			"Role that can manage this category's links and reports, and gets pinged for reports (leave empty to remove)",
		required: false,
	}),
	ephemeral: createBooleanOption({
		description: "Whether or not only you can see this",
		required: false,
	}),
};

@Declare({
	name: "role",
	description: "Set or remove the manager role for a category",
	integrationTypes: ["GuildInstall"],
	contexts: ["Guild"],
})
@Options(options)
export default class RoleCommand extends SubCommand {
	override async run(ctx: CommandContext<typeof options>) {
		if (!ctx.guildId) {
			await createSlashCommandErrorEmbed(ctx);
			return;
		}

		await ctx.deferReply(ctx.options.ephemeral ?? true);

		const flags = ctx.options.ephemeral ? MessageFlags.Ephemeral : undefined;
		const categoryId = ctx.options.category;
		const roleId = ctx.options.role?.id ?? null;

		const [resultOk, resultErr, result] = await t(
			db
				.update(schema.categories)
				.set({ roleId })
				.where(
					and(
						eq(schema.categories.guildId, ctx.guildId),
						eq(schema.categories.categoryId, categoryId),
					),
				)
				.returning({ categoryId: schema.categories.categoryId }),
		);
		if (!resultOk) {
			ctx.client.logger.error(`Failed to set role for category: ${resultErr}`);
			await ctx.editOrReply({
				embeds: [
					createUnexpectedErrorEmbed(
						`setting role for category **${categoryId}**`,
					),
				],
				flags,
			});
			return;
		}

		if (result.length === 0) {
			await ctx.editOrReply({
				content: `Category **${categoryId}** not found`,
				flags,
			});
			return;
		}

		if (roleId) {
			await ctx.editOrReply({
				content: `Set role for category **${categoryId}** to <@&${roleId}>. Members with this role can manage its links and reports, and will be pinged for link reports.`,
				allowed_mentions: { parse: [] },
				flags,
			});
			return;
		}

		await ctx.editOrReply({
			content: `Removed role from category **${categoryId}**`,
			flags,
		});
	}
}
