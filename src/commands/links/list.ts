/**
 * @fileoverview A slash subcommand to list links in a guild
 */

import { filters } from "@../config.json";
import { db, schema } from "@db";
import { manageableCategoryAutocomplete } from "@utils/autocomplete";
import {
	getManageableCategories,
	NO_CATEGORY_PERMISSION_MESSAGE,
} from "@utils/categoryPermissions";
import { getFilterName } from "@utils/filterDisplay";
import {
	createSlashCommandErrorEmbed,
	createUnexpectedErrorEmbed,
} from "@utils/infoEmbeds";
import { getCachedLinkChecks } from "@utils/linkCheckCache";
import { LinkListPaginator } from "@utils/linkListPaginator";
import { sql } from "drizzle-orm";
import {
	AttachmentBuilder,
	type CommandContext,
	createBooleanOption,
	createStringOption,
	Declare,
	Options,
	SubCommand,
} from "seyfert";
import { MessageFlags } from "seyfert/lib/types";
import { t } from "try";

const options = {
	category: createStringOption({
		description: "The category to list links from",
		required: false,
		autocomplete: manageableCategoryAutocomplete,
	}),
	"raw-json": createBooleanOption({
		description:
			"Optionally, output the links as a raw JSON file attachment instead of a paginated embed",
		required: false,
	}),
	"display-user-stats": createBooleanOption({
		description: "Optionally, display how many users have received each link",
		required: false,
	}),
	ephemeral: createBooleanOption({
		description: "Whether or not only you can see this",
		required: false,
	}),
};

@Declare({
	name: "list",
	description: "List all links",
	integrationTypes: ["GuildInstall"],
	contexts: ["Guild"],
})
@Options(options)
export default class ListCommand extends SubCommand {
	override async run(ctx: CommandContext<typeof options>) {
		if (!ctx.guildId) {
			await createSlashCommandErrorEmbed(ctx);
			return;
		}

		await ctx.deferReply(ctx.options.ephemeral ?? true);

		const flags = ctx.options.ephemeral ? MessageFlags.Ephemeral : undefined;
		const guildId = ctx.guildId;

		const manageable = await getManageableCategories(guildId, ctx.member);
		if (
			manageable !== "all" &&
			(manageable.size === 0 ||
				(ctx.options.category && !manageable.has(ctx.options.category)))
		) {
			await ctx.editOrReply({
				content: NO_CATEGORY_PERMISSION_MESSAGE,
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const [ok, error, allLinks] = await t(
			db.query.links.findMany({
				where: (links, { eq, and }) =>
					ctx.options.category
						? and(
								eq(links.guildId, guildId),
								eq(links.categoryId, ctx.options.category),
							)
						: eq(links.guildId, guildId),
			}),
		);
		const links = allLinks?.filter(
			(link) => manageable === "all" || manageable.has(link.categoryId),
		);
		if (!ok || !links) {
			ctx.client.logger.error(`Failed to list links: ${error}`);
			await ctx.editOrReply({
				embeds: [createUnexpectedErrorEmbed("listing links")],
				flags,
			});
			return;
		}

		const description = ctx.options.category
			? `List of the links in category ${ctx.options.category}`
			: "List of the links in the server";

		if (ctx.options["raw-json"]) {
			const attachment = new AttachmentBuilder()
				.setName(`links-${ctx.guildId}.json`)
				.setFile(
					"buffer",
					Buffer.from(
						JSON.stringify(
							links.map((link) => ({
								link: link.link,
								categoryId: link.categoryId,
							})),
						),
					),
				);

			await ctx.editOrReply({
				content: description,
				files: [attachment],
				flags,
			});
			return;
		}

		const noLinksText =
			"There are no links in this server\n\nUse `/links add` to add your first link";
		const linksByCategory: Record<string, string[]> = {};
		let linkUserCounts: Map<string, number> = new Map();
		if (links.length !== 0) {
			if (ctx.options["display-user-stats"]) {
				const [statsOk, statsError, stats] = await t(
					db
						.select({
							link: schema.links.link,
							userCount: sql<number>`(
								SELECT COUNT(DISTINCT ${schema.guildUsers.userId})
								FROM ${schema.guildUsers}, json_each(${schema.guildUsers.receivedLinks})
								WHERE ${schema.guildUsers.guildId} = ${schema.links.guildId}
								AND json_each.value = ${schema.links.link}
							)`.as("user_count"),
						})
						.from(schema.links)
						.where(
							ctx.options.category
								? sql`${schema.links.guildId} = ${guildId} AND ${schema.links.categoryId} = ${ctx.options.category}`
								: sql`${schema.links.guildId} = ${guildId}`,
						)
						.groupBy(schema.links.link),
				);
				if (statsOk && stats) {
					linkUserCounts = new Map(stats.map((s) => [s.link, s.userCount]));
				}
			}

			const checks = getCachedLinkChecks(links.map((link) => link.link));

			for (const link of links) {
				let ubf: string = "";
				const check = checks.get(link.link);
				if (
					!check ||
					check.blocked.length +
						check.unblocked.length +
						check.unknown.length ===
						0
				) {
					ubf = "N/A, ";
				} else {
					for (const filter of Object.keys(filters)) {
						if (!filter) continue;
						if (!check.blocked.includes(filter)) {
							ubf += `${getFilterName(filter)}, `;
						}
					}
					if (ubf === "") {
						ubf = "All filters block this link., ";
					}
				}
				const list = linksByCategory[link.categoryId] ?? [];
				list.push(`${link.link} ${ubf ? `- ${ubf.slice(0, -2)}` : ""}`);
				linksByCategory[link.categoryId] = list;
			}
		}

		await LinkListPaginator.createLinkListEmbed({
			ctx,
			mdTitle: "Server Link List",
			description,
			noLinksText,
			linksByCategory,
			linkUserCounts: ctx.options["display-user-stats"]
				? linkUserCounts
				: undefined,
			ephemeral: ctx.options.ephemeral,
		});
	}
}
