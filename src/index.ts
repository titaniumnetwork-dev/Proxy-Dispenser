import { setDefaultAutoSelectFamily } from "node:net";

setDefaultAutoSelectFamily(false);

import dns from "node:dns";

dns.setDefaultResultOrder("ipv4first");

import { PermissionsHandleCommand } from "@utils/commandHandler";
import { startLinkCheckRefresher } from "@utils/linkCheckCache";
import { Client } from "seyfert";

const client = new Client();
client.setServices({ handleCommand: PermissionsHandleCommand });

client.start().then(
	() => {
		startLinkCheckRefresher(client.logger);
		return client.uploadCommands({ cachePath: "./commands.json" });
	},
	(error) => {
		console.error("Failed to start bot. Error:", error);
		process.exit(1);
	},
);
