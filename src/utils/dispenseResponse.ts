import { dispense } from "@utils/dispenser";
import { formatFilterFields } from "@utils/filterDisplay";
import {
	ActionRow,
	Button,
	type ComponentContext,
	Embed,
	type WebhookMessageStructure,
} from "seyfert";
import { ButtonStyle, MessageFlags } from "seyfert/lib/types";

export type DispenseResponseType =
	"editOrReply" | "write" | "followup" | "wait";

const UNBLOCKED_COLUMN_LINES = 8;

function unblockedFields(filterIds: readonly string[]) {
	if (filterIds.length === 0) {
		return [{ name: "Unblocked On", value: "Unknown", inline: false }];
	}

	return formatFilterFields(filterIds, "Unblocked On", {
		maxLines: UNBLOCKED_COLUMN_LINES,
	}).map((field, index) => ({
		name: index === 0 ? field.name : "\u200b",
		value: field.value,
		inline: true,
	}));
}

export async function handleDispense(
	ctx: ComponentContext,
	categoryId: string,
	responseType: DispenseResponseType = "editOrReply",
): Promise<void> {
	const respond = (() => {
		switch (responseType) {
			case "write":
				return ctx.write.bind(ctx);
			case "wait":
			case "followup":
				return ctx.followup.bind(ctx);
			default:
				return ctx.editOrReply.bind(ctx);
		}
	})();

	if (!ctx.guildId) {
		await respond({
			content: "This can only be used in a server.",
			flags: MessageFlags.Ephemeral,
		});
		return;
	}

	let waitMessage: WebhookMessageStructure | undefined;
	if (responseType === "wait") {
		waitMessage = await ctx.followup({
			content: "Please wait...",
			flags: MessageFlags.Ephemeral,
		});
	}

	const result = await dispense({
		guildId: ctx.guildId,
		categoryId,
		userId: ctx.author.id,
		member: ctx.member,
		logger: ctx.client.logger,
		client: ctx.client,
	});

	if (result.isErr()) {
		await (waitMessage
			? waitMessage.edit({
					content: result.error,
				})
			: respond({
					content: result.error,
					flags: MessageFlags.Ephemeral,
				}));
		return;
	}

	const dispensed = result.value;
	const { unblocked } = dispensed;

	const embed = new Embed()
		.setColor("#5865F2")
		.setTitle("Proxy Delivery")
		.setDescription(
			dispensed.filterFallback
				? "No links matched your filter preferences. Here's a random link instead."
				: "Enjoy your brand new proxy link!",
		)
		.addFields(
			{ name: "Type", value: categoryId, inline: true },
			{ name: "Remaining", value: String(dispensed.remaining), inline: true },
			{
				name: "Link",
				// Masqr links carry license credentials, so show them as copyable text
				value: dispensed.masqrEnabled
					? `\`\`\`\n${dispensed.link}\n\`\`\``
					: dispensed.link,
				inline: false,
			},
			// Filter check is off for this category, so there are no results to show
			...(dispensed.priorityEnabled ? unblockedFields(unblocked) : []),
		);

	const row = new ActionRow<Button>();
	const openButton = new Button()
		.setLabel("Open")
		.setStyle(ButtonStyle.Link)
		.setURL(dispensed.link);
	row.addComponents(openButton);

	if (dispensed.remaining > 0 && dispensed.hasMore) {
		const requestAnother = new Button()
			.setLabel("Request Another")
			.setStyle(ButtonStyle.Secondary)
			.setCustomId(`dispense:${categoryId}`);
		row.addComponents(requestAnother);
	}

	const reportCustomId = `report:${categoryId}:${dispensed.sourceLink}`;
	const reportButton = new Button()
		.setCustomId(reportCustomId.slice(0, 100))
		.setStyle(ButtonStyle.Danger)
		.setLabel("Report");
	row.addComponents(reportButton);

	await (waitMessage
		? waitMessage.edit({
				content: null,
				embeds: [embed],
				components: [row],
			})
		: respond({
				embeds: [embed],
				components: [row],
				flags: MessageFlags.Ephemeral,
			}));
}
