import {
	CATEGORY_SELECT_PREFIX,
	createLinksLabel,
	createSelectCustomID,
} from "@components/batchAddFormLinksModal";
import { DISCORD_ID_PARTS } from "@consts";
import { db } from "@db";
import { manageableCategoryAutocomplete } from "@utils/autocomplete";
import {
	canManageCategory,
	getManageableCategories,
	NO_CATEGORY_PERMISSION_MESSAGE,
} from "@utils/categoryPermissions";
import {
	createSlashCommandErrorEmbed,
	createUnexpectedErrorEmbed,
} from "@utils/infoEmbeds";
import { asc } from "drizzle-orm";
import {
	ActionRow,
	type CommandContext,
	createBooleanOption,
	createStringOption,
	Declare,
	Modal,
	Options,
	StringSelectMenu,
	StringSelectOption,
	SubCommand,
} from "seyfert";
import { MessageFlags } from "seyfert/lib/types";
import { t } from "try";

const MAX_CATEGORIES = 25 * 4; // 25 is the limit for dropdowns

const options = {
	category: createStringOption({
		description: "The category to add the links to",
		required: false,
		autocomplete: manageableCategoryAutocomplete,
	}),
	ephemeral: createBooleanOption({
		description: "Whether or not only you can see this",
		required: false,
	}),
};

@Declare({
	name: "batch-add",
	aliases: ["ba", "badd", "batchadd"],
	description: "Add links via a form interface",
	integrationTypes: ["GuildInstall"],
	contexts: ["Guild"],
})
@Options(options)
export default class AddFormCommand extends SubCommand {
	override async run(ctx: CommandContext<typeof options>) {
		if (!ctx.guildId) {
			await createSlashCommandErrorEmbed(ctx);
			return;
		}

		const ephemeral =
			(ctx.options.ephemeral ?? true) ? MessageFlags.Ephemeral : undefined;

		const guildId = ctx.guildId;
		const categoryId = ctx.options.category as string | undefined;

		if (categoryId) {
			if (!(await canManageCategory(guildId, categoryId, ctx.member))) {
				await ctx.editOrReply({
					content: NO_CATEGORY_PERMISSION_MESSAGE,
					flags: MessageFlags.Ephemeral,
				});
				return;
			}
			const modal = this.createLinksModal(categoryId, ephemeral !== undefined);
			await ctx.interaction.modal(modal);
			return;
		}

		const manageable = await getManageableCategories(guildId, ctx.member);

		const [ok, error, allCategories] = await t(
			db.query.categories.findMany({
				where: (categories, { eq }) => eq(categories.guildId, guildId),
				columns: { categoryId: true },
				orderBy: (categories) => [
					asc(categories.sortOrder),
					asc(categories.categoryId),
				],
			}),
		);
		const categories = allCategories?.filter(
			(c) => manageable === "all" || manageable.has(c.categoryId),
		);
		if (!ok || !categories) {
			ctx.client.logger.error(`Failed to fetch categories: ${error}`);
			await ctx.editOrReply({
				embeds: [createUnexpectedErrorEmbed("fetching categories")],
				flags: ephemeral,
			});
			return;
		}

		if (categories.length === 0 && manageable !== "all") {
			await ctx.editOrReply({
				content: NO_CATEGORY_PERMISSION_MESSAGE,
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		if (categories.length === 0) {
			await ctx.editOrReply({
				content:
					"No categories exist yet.\n\nUse `/category create` to create your first category.",
				flags: ephemeral,
			});
			return;
		}

		const visibleCategories = categories.slice(0, MAX_CATEGORIES);

		const rows: ActionRow<StringSelectMenu>[] = [];
		for (let i = 0; i < visibleCategories.length; i += 25) {
			const chunk = visibleCategories.slice(i, i + 25);
			const menuIndex = Math.floor(i / 25);

			const menu = new StringSelectMenu()
				.setCustomId(
					`${CATEGORY_SELECT_PREFIX}${DISCORD_ID_PARTS.separator}${menuIndex}`,
				)
				.setPlaceholder(
					rows.length === 0
						? "Select a category"
						: `More categories (${chunk.length})`,
				);

			for (const [chunkIdx, category] of chunk.entries()) {
				const position = i + chunkIdx + 1;
				const label = `${position}: ${category.categoryId}`.slice(0, 100);
				menu.addOption(
					new StringSelectOption()
						.setLabel(label)
						.setValue(category.categoryId),
				);
			}

			rows.push(new ActionRow<StringSelectMenu>().setComponents([menu]));
		}

		await ctx.editOrReply({
			content: "Select a category to add links to:",
			components: rows,
			flags: ephemeral,
		});
	}

	/**
	 * Creates a modal for adding links to a specific category.
	 * @param categoryId ID of the category to add links to.
	 * @param ephemeral Whether the modal should be ephemeral.
	 * @returns Modal for adding links.
	 */
	private createLinksModal(categoryId: string, ephemeral: boolean): Modal {
		const linksLabel = createLinksLabel();

		return new Modal()
			.setCustomId(createSelectCustomID({ categoryId, ephemeral }))
			.setTitle(`${categoryId} | Add Links`)
			.setComponents([linksLabel]);
	}
}
