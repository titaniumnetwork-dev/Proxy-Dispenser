import { db, schema } from "@db";
import { categoryAutocomplete } from "@utils/autocomplete";
import { EmbedPaginator } from "@utils/embedPaginator";
import {
	createSlashCommandErrorEmbed,
	createUnexpectedErrorEmbed,
} from "@utils/infoEmbeds";
import { and, eq, inArray } from "drizzle-orm";
import {
	Command,
	type CommandContext,
	createStringOption,
	Declare,
	Embed,
	Options,
} from "seyfert";
import { MessageFlags } from "seyfert/lib/types";
import { t } from "try";

const options = {
	category: createStringOption({
		description: "Filter by a specific category (default: all)",
		required: false,
		autocomplete: categoryAutocomplete,
	}),
};

@Declare({
	name: "history",
	description: "View your previously received proxy links",
	integrationTypes: ["GuildInstall"],
	contexts: ["Guild"],
	defaultMemberPermissions: ["SendMessages"],
})
@Options(options)
export default class HistoryCommand extends Command {
	override async run(ctx: CommandContext<typeof options>) {
		if (!ctx.guildId) {
			await createSlashCommandErrorEmbed(ctx);
			return;
		}

		await ctx.deferReply(true);

		const guildId = ctx.guildId;
		const userId = ctx.author.id;
		const categoryFilter = ctx.options.category as string | undefined;

		const [userOk, error, userRow] = await t(
			db.query.guildUsers.findFirst({
				where: (u, { eq, and }) =>
					and(eq(u.guildId, guildId), eq(u.userId, userId)),
				columns: { receivedLinks: true, masqrLinks: true },
			}),
		);
		if (!userOk) {
			ctx.client.logger.error(`Failed to fetch user history: ${error}`);
			await ctx.editOrReply({
				embeds: [createUnexpectedErrorEmbed("fetching your history")],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const receivedLinks = userRow?.receivedLinks ?? [];
		if (receivedLinks.length === 0) {
			await ctx.editOrReply({
				content: "You haven't received any proxy links yet.",
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const [linksOk, linksError, guildLinks] = await t(
			db
				.select({
					link: schema.links.link,
					categoryId: schema.links.categoryId,
					masqrEnabled: schema.categories.masqrEnabled,
				})
				.from(schema.links)
				.innerJoin(
					schema.categories,
					and(
						eq(schema.categories.guildId, schema.links.guildId),
						eq(schema.categories.categoryId, schema.links.categoryId),
					),
				)
				.where(
					and(
						eq(schema.links.guildId, guildId),
						inArray(schema.links.link, receivedLinks),
					),
				),
		);
		if (!linksOk) {
			ctx.client.logger.error(
				`Failed to fetch history link categories: ${linksError}`,
			);
			await ctx.editOrReply({
				embeds: [createUnexpectedErrorEmbed("fetching your history")],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const categoryByLink = new Map<
			string,
			{ categoryId: string; masqrEnabled: boolean }
		>();
		for (const row of guildLinks) {
			categoryByLink.set(row.link, {
				categoryId: row.categoryId,
				masqrEnabled: Boolean(row.masqrEnabled),
			});
		}

		// receivedLinks is in dispense order, so reverse it to show the newest first
		const filtered = (
			categoryFilter
				? receivedLinks.filter(
						(link) => categoryByLink.get(link)?.categoryId === categoryFilter,
					)
				: receivedLinks
		).toReversed();

		if (filtered.length === 0) {
			await ctx.editOrReply({
				content: categoryFilter
					? `You haven't received any links for **${categoryFilter}**.`
					: "You haven't received any proxy links yet.",
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const masqrLinks = userRow?.masqrLinks ?? {};
		const formatLink = (link: string) => {
			const category = categoryByLink.get(link);
			const masqrLink = masqrLinks[link];
			// Masqr links carry license credentials, so show them as copyable text
			const display = masqrLink
				? `\`${masqrLink}\``
				: category?.masqrEnabled
					? `\`${link}\``
					: link;
			return category ? `${display} - ${category.categoryId}` : display;
		};

		const linksPerPage = 10;
		const pages: Embed[] = [];
		const totalPages = Math.ceil(filtered.length / linksPerPage);

		for (let i = 0; i < totalPages; i++) {
			const pageLinks = filtered.slice(
				i * linksPerPage,
				(i + 1) * linksPerPage,
			);
			const description = pageLinks
				.map(
					(link, idx) => `${i * linksPerPage + idx + 1}. ${formatLink(link)}`,
				)
				.join("\n");

			const embed = new Embed()
				.setColor("#5865F2")
				.setTitle(
					categoryFilter ? `Link History - ${categoryFilter}` : "Link History",
				)
				.setDescription(description)
				.setFooter({
					text: `${filtered.length} link${filtered.length !== 1 ? "s" : ""} total`,
				});

			pages.push(embed);
		}

		const paginator = new EmbedPaginator(ctx, pages, true);
		await paginator.start();
	}
}
