import SetBonusCommand from "@commands/config/setBonus";
import SetCycleCommand from "@commands/config/setCycles";
import SetLimitCommand from "@commands/config/setLimit";
import SetLogChannelCommand from "@commands/config/setLogChannel";
import SetReportChannelCommand from "@commands/config/setReportChannel";
import SetupConfigCommand from "@commands/config/setup";
import ViewCommand from "@commands/config/view";
import { Command, Declare, Options } from "seyfert";

@Declare({
	name: "config",
	description: "Configure guild settings",
	integrationTypes: ["GuildInstall"],
	contexts: ["Guild"],
	defaultMemberPermissions: ["ManageGuild"],
})
@Options([
	ViewCommand,
	SetLimitCommand,
	SetBonusCommand,
	SetLogChannelCommand,
	SetReportChannelCommand,
	SetCycleCommand,
	SetupConfigCommand,
])
export default class ConfigCommand extends Command {}
