/**
 * @fileoverview Permission helpers for category-scoped roles.
 * A member can manage a category (its links and reports) if they have
 * Manage Roles / Administrator, or if they hold the category's configured role.
 */

import { db } from "@db";
import type { InteractionGuildMemberStructure } from "seyfert";
import { t } from "try";

type Member = InteractionGuildMemberStructure | undefined | null;

/**
 * Whether the member has server-wide link management rights.
 */
export function isLinkAdmin(member: Member): boolean {
	return member?.permissions.has(["ManageRoles"]) ?? false;
}

/**
 * Returns the category IDs in a guild that the member may manage, or `"all"`
 * if they are a link admin.
 */
export async function getManageableCategories(
	guildId: string,
	member: Member,
): Promise<"all" | Set<string>> {
	if (isLinkAdmin(member)) return "all";
	if (!member) return new Set();

	const memberRoles = new Set(member.roles.keys);
	const [ok, , rows] = await t(
		db.query.categories.findMany({
			where: (c, { eq }) => eq(c.guildId, guildId),
			columns: { categoryId: true, roleId: true },
		}),
	);
	if (!ok || !rows) return new Set();

	return new Set(
		rows
			.filter((row) => row.roleId && memberRoles.has(row.roleId))
			.map((row) => row.categoryId),
	);
}

/**
 * Whether the member may manage the given category.
 */
export async function canManageCategory(
	guildId: string,
	categoryId: string,
	member: Member,
): Promise<boolean> {
	if (isLinkAdmin(member)) return true;
	if (!member) return false;

	const [ok, , row] = await t(
		db.query.categories.findFirst({
			where: (c, { eq, and }) =>
				and(eq(c.guildId, guildId), eq(c.categoryId, categoryId)),
			columns: { roleId: true },
		}),
	);
	if (!ok || !row?.roleId) return false;

	return member.roles.keys.includes(row.roleId);
}

export const NO_CATEGORY_PERMISSION_MESSAGE =
	"You don't have permission to manage this category. You need **Manage Roles** or the category's role.";
