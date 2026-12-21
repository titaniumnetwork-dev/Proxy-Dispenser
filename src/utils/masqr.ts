import { err, ok, type Result } from "neverthrow";

export interface MasqrLink {
	readonly link: string;
	readonly expires: number;
}

export async function applyMasqr(
	link: string,
): Promise<Result<MasqrLink, string>> {
	if (!process.env.MASQR_URL || !process.env.MASQR_PSK) {
		return err(
			"Masqr is enabled for this category, but MASQR_URL or MASQR_PSK is not configured.",
		);
	}

	const parsed = new URL(link);

	let response: Response;
	try {
		response = await fetch(
			`${process.env.MASQR_URL.replace(/\/$/, "")}/newLicense?host=${encodeURIComponent(parsed.host)}`,
			{
				method: "GET",
				headers: {
					psk: process.env.MASQR_PSK,
				},
			},
		);
	} catch {
		return err("Failed to reach the Masqr licensing server.");
	}

	if (!response.ok) {
		return err("Masqr licensing server returned an error.");
	}

	const payload = (await response.json()) as {
		assignedLicense?: string;
		expires: number;
	};

	if (!payload.assignedLicense) {
		return err("Masqr licensing server did not provide a license.");
	}

	parsed.username = "u";
	parsed.password = payload.assignedLicense;

	return ok({
		link: parsed.href,
		expires: payload.expires,
	});
}
