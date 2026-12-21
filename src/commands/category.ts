import { Command, Declare, Options } from "seyfert";
import ChannelCommand from "./category/channel";
import CreateCategoryCommand from "./category/create";
import DeleteCategoryCommand from "./category/delete";
import EmojiCommand from "./category/emoji";
import SetLimitCommand from "./category/limit";
import ListCategoriesCommand from "./category/list";
import RenameCategoryCommand from "./category/rename";
import ReorderCategoryCommand from "./category/reorder";
import RoleCommand from "./category/role";
import ToggleFilterApiCommand from "./category/toggleFilterApi";
import ToggleMasqrCommand from "./category/toggleMasqr";

@Declare({
	name: "category",
	description: "Manage categories",
	integrationTypes: ["GuildInstall"],
	contexts: ["Guild"],
	defaultMemberPermissions: ["ManageRoles"],
})
@Options([
	CreateCategoryCommand,
	RenameCategoryCommand,
	DeleteCategoryCommand,
	EmojiCommand,
	ChannelCommand,
	RoleCommand,
	ListCategoriesCommand,
	ReorderCategoryCommand,
	SetLimitCommand,
	ToggleFilterApiCommand,
	ToggleMasqrCommand,
])
export default class CategoryCommand extends Command {}
