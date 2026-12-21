import { dispense } from "@utils/dispenser";
import { ActionRow, Button, type ComponentContext, Embed } from "seyfert";
import { ButtonStyle, MessageFlags } from "seyfert/lib/types";

export type DispenseResponseType =
	| "editOrReply"
	| "write"
	| "followup"
	| "wait";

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
			{ name: "Link", value: `${dispensed.link}`, inline: false },
			{
				name: "Unblocked On",
				value: unblocked.length > 0 ? unblocked.join(", ") : "Unknown",
				inline: false,
			},
			{ name: "Remaining", value: String(dispensed.remaining), inline: true },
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
