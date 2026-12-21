/**
 * @fileoverview A slash subcommand to add a link to a guild.
 */
import { manageableCategoryAutocomplete } from "@utils/autocomplete";
import {
	canManageCategory,
	NO_CATEGORY_PERMISSION_MESSAGE,
} from "@utils/categoryPermissions";
import {
	createLinkResponse,
	LinkResponseType,
} from "@utils/createAddLinkResponse";
import { createSlashCommandErrorEmbed } from "@utils/infoEmbeds";
import { LinkAdder } from "@utils/linkAdder";
import {
	type CommandContext,
	createBooleanOption,
	createStringOption,
	Declare,
	Options,
	SubCommand,
} from "seyfert";
import { MessageFlags } from "seyfert/lib/types";

const options = {
	link: createStringOption({
		description: "The links to add (may be comma-separated)",
		required: true,
	}),
	category: createStringOption({
		description: "The category to add the links to",
		required: true,
		autocomplete: manageableCategoryAutocomplete,
	}),
	ephemeral: createBooleanOption({
		description: "Whether or not only you can see this",
		required: false,
	}),
};

@Declare({
	name: "add",
	description: "Add links under a category",
	integrationTypes: ["GuildInstall"],
	contexts: ["Guild"],
})
@Options(options)
export default class AddCommand extends SubCommand {
	override async run(ctx: CommandContext<typeof options>) {
		if (!ctx.guildId) {
			await createSlashCommandErrorEmbed(ctx);
			return;
		}

		await ctx.deferReply(ctx.options.ephemeral ?? true);

		const flags = ctx.options.ephemeral ? MessageFlags.Ephemeral : undefined;
		const link = ctx.options.link as string;
		const categoryId = ctx.options.category as string;
		const links = LinkAdder.parseLinks(link);

		if (!(await canManageCategory(ctx.guildId, categoryId, ctx.member))) {
			await ctx.editOrReply({
				content: NO_CATEGORY_PERMISSION_MESSAGE,
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		// TODO: Warn about duplicates across categories

		const linkAdder = new LinkAdder({
			guildId: ctx.guildId,
			categoryId,
			logger: ctx.client.logger,
		});

		const linkAdderResult = await linkAdder.add(links);
		if (!linkAdderResult.dbSuccess) {
			ctx.client.logger.error(
				`Failed to add links to category ${categoryId}: ${linkAdderResult.dbError}`,
			);
			await ctx.editOrReply({
				content:
					linkAdderResult.dbError ??
					`An unexpected error occurred while adding links to category **${categoryId}**`,
				flags,
			});
			return;
		}

		const linkResponse = createLinkResponse({
			linkAddResult: linkAdderResult,
			categoryId,
			ephemeral: ctx.options.ephemeral ?? true,
		});

		switch (linkResponse.type) {
			case LinkResponseType.Success: {
				await ctx.editOrReply({ content: linkResponse.content, flags });
				break;
			}
			case LinkResponseType.AllDuplicates: {
				await ctx.editOrReply({
					content: `All provided links already exist in category **${categoryId}**`,
					flags,
				});
				break;
			}
			case LinkResponseType.AllInvalid: {
				await ctx.editOrReply({
					content: "All provided links were invalid URLs",
					flags,
				});
				break;
			}
			case LinkResponseType.NoValidLinks: {
				await ctx.editOrReply({
					content:
						"No valid links provided. Please enter at least one valid URL.",
					flags,
				});
				break;
			}
		}
	}
}
