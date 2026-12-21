/**
 * @fileoverview This module contains commonly used autocomplete handlers. There are smart heuristics to make the bot feel more responsive.
 * @module utils/autocomplete
 */

import { filters } from "@../config.json";
import { DISCORD_MAX_CHOICES } from "@consts";
import { db, schema } from "@db";
import { getManageableCategories } from "@utils/categoryPermissions";
import { and, asc, desc, eq, inArray, like, type SQL, sql } from "drizzle-orm";
import type { AutocompleteInteraction } from "seyfert";
import { t } from "try";

function escapeLikePattern(input: string): string {
	return input.replace(/[%_\\]/g, "\\$&");
}

export async function categoryAutocomplete(
	interaction: AutocompleteInteraction,
) {
	return respondWithCategories(interaction, false);
}

/**
 * Category autocomplete that only suggests categories the member can manage
 * (all categories for link admins, otherwise those whose role they hold).
 */
export async function manageableCategoryAutocomplete(
	interaction: AutocompleteInteraction,
) {
	return respondWithCategories(interaction, true);
}

async function respondWithCategories(
	interaction: AutocompleteInteraction,
	onlyManageable: boolean,
) {
	if (!interaction.guildId) {
		return interaction.respond([]);
	}

	const guildId = interaction.guildId;
	const input = interaction.getInput();

	const whereConditions: SQL[] = [eq(schema.categories.guildId, guildId)];
	if (onlyManageable) {
		const manageable = await getManageableCategories(
			guildId,
			interaction.member,
		);
		if (manageable !== "all") {
			if (manageable.size === 0) return interaction.respond([]);
			whereConditions.push(
				inArray(schema.categories.categoryId, [...manageable]),
			);
		}
	}
	if (input) {
		whereConditions.push(
			like(schema.categories.categoryId, `%${escapeLikePattern(input)}%`),
		);
	}

	const [categoriesOk, categoriesErr, categories] = await t(
		db
			.select({
				categoryId: schema.categories.categoryId,
			})
			.from(schema.categories)
			.where(and(...whereConditions))
			.orderBy(
				asc(schema.categories.sortOrder),
				asc(schema.categories.categoryId),
			)
			.limit(DISCORD_MAX_CHOICES),
	);

	if (!categoriesOk || !categories) {
		console.error(
			"Failed to fetch categories for autocomplete:",
			categoriesErr,
		);
		return interaction.respond([]);
	}

	const choices = categories
		.map((category) => ({
			name: category.categoryId.slice(0, 100),
			value: category.categoryId.slice(0, 100),
		}))
		.slice(0, DISCORD_MAX_CHOICES);

	return interaction.respond(choices);
}

export const filterOptions = Object.entries(filters).map(([value, entry]) => ({
	name: entry[0] ?? value,
	value,
}));

/**
 * Autocomplete handler for links. Only suggests links in categories the
 * member can manage.
 * Meant to be used on string options in Seyfert slash commands.
 * @param interaction Seyfert autocomplete interaction.
 * @returns Seyfert autocomplete response.
 */
export async function linkAutocomplete(interaction: AutocompleteInteraction) {
	if (!interaction.guildId) {
		return interaction.respond([]);
	}

	const guildId = interaction.guildId;
	const input = interaction.getInput();

	const whereConditions: SQL[] = [eq(schema.links.guildId, guildId)];
	const manageable = await getManageableCategories(guildId, interaction.member);
	if (manageable !== "all") {
		if (manageable.size === 0) return interaction.respond([]);
		whereConditions.push(inArray(schema.links.categoryId, [...manageable]));
	}
	if (input) {
		whereConditions.push(
			like(schema.links.link, `%${escapeLikePattern(input)}%`),
		);
	}

	const [linksOk, linksErr, linkRows] = await t(
		Promise.resolve(
			db
				.select({
					link: schema.links.link,
					popularity: sql<number>`(
						SELECT COUNT(DISTINCT ${schema.guildUsers.userId})
						FROM ${schema.guildUsers}, json_each(${schema.guildUsers.receivedLinks})
						WHERE ${schema.guildUsers.guildId} = ${schema.links.guildId}
						AND json_each.value = ${schema.links.link}
					)`.as("popularity"),
				})
				.from(schema.links)
				.where(and(...whereConditions))
				.groupBy(schema.links.link)
				.orderBy(
					desc(
						sql`(
							SELECT COUNT(DISTINCT ${schema.guildUsers.userId})
							FROM ${schema.guildUsers}, json_each(${schema.guildUsers.receivedLinks})
							WHERE ${schema.guildUsers.guildId} = ${schema.links.guildId}
							AND json_each.value = ${schema.links.link}
						)`,
					),
				)
				.limit(DISCORD_MAX_CHOICES),
		),
	);

	if (!linksOk || !linkRows) {
		console.error("Failed to fetch links for autocomplete:", linksErr);
		return interaction.respond([]);
	}

	const choices = linkRows
		.map((row) => ({
			name: row.link.slice(0, 100),
			value: row.link.slice(0, 100),
		}))
		.slice(0, DISCORD_MAX_CHOICES);

	return interaction.respond(choices);
}
