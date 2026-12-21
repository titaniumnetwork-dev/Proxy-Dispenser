export interface Link {
	readonly blocked: string[];
	readonly unblocked: string[];
	readonly unknown: string[];
	readonly categories: Readonly<Record<string, string>>;
}

const FC_TIMEOUT_MS = 30_000;

const EMPTY_RESULT: Link = Object.freeze({
	blocked: [],
	unblocked: [],
	unknown: [],
	categories: {},
});

async function checkLink(url: string): Promise<Link> {
	if (!process.env.FC_URL || !process.env.FC_API_KEY) {
		console.error(
			"Filter check API is not configured (missing FC_URL or FC_API_KEY)",
		);
		return EMPTY_RESULT;
	}

	try {
		const response = await fetch(
			`${process.env.FC_URL}${encodeURIComponent(url)}`,
			{
				method: "GET",
				headers: {
					"x-api-key": process.env.FC_API_KEY,
					"Content-Type": "application/json",
				},
				signal: AbortSignal.timeout(FC_TIMEOUT_MS),
			},
		);

		if (!response.ok) {
			console.error(
				`Filter check API returned HTTP ${response.status} for ${url}`,
			);
			return EMPTY_RESULT;
		}

		const result = (await response.json()) as {
			blocked?: string[];
			unblocked?: string[];
			errors?: string[];
			unknown?: string[];
			results?: Record<
				string,
				{ filter?: string; category?: string; status?: string }
			>;
		};

		const categories: Record<string, string> = {};
		for (const [filterId, filterResult] of Object.entries(
			result?.results ?? {},
		)) {
			const category = filterResult?.category?.trim();
			if (category) {
				categories[filterId] = category;
			}
		}

		return {
			blocked: Array.isArray(result?.blocked) ? result.blocked : [],
			unblocked: Array.isArray(result?.unblocked) ? result.unblocked : [],
			unknown: Array.isArray(result?.errors)
				? result.errors
				: Array.isArray(result?.unknown)
					? result.unknown
					: [],
			categories,
		};
	} catch (error) {
		const cause =
			error instanceof Error && error.cause instanceof Error
				? error.cause
				: error;
		if (cause instanceof Error && cause.name === "TimeoutError") {
			console.error(
				`Filter check API timed out after ${FC_TIMEOUT_MS}ms for ${url}`,
			);
			return EMPTY_RESULT;
		}
		// DOMExceptions carry a numeric legacy `code`, so only use string codes (e.g. ECONNREFUSED)
		const code =
			cause &&
			typeof cause === "object" &&
			"code" in cause &&
			typeof cause.code === "string"
				? cause.code
				: cause instanceof Error
					? cause.name
					: String(cause);
		console.error(
			`Filter check API unreachable for ${url} (${code}) — is FC_URL reachable from this host?`,
		);
		return EMPTY_RESULT;
	}
}

/**
 * Checks many URLs against the filter check API, at most `concurrency` at a time.
 * Duplicate URLs are only checked once.
 */
async function checkLinks(
	urls: readonly string[],
	concurrency = 10,
): Promise<Map<string, Link>> {
	const unique = [...new Set(urls)];
	const results = new Map<string, Link>();
	for (let i = 0; i < unique.length; i += concurrency) {
		const batch = unique.slice(i, i + concurrency);
		const checks = await Promise.all(batch.map((url) => checkLink(url)));
		batch.forEach((url, j) => {
			results.set(url, checks[j] ?? EMPTY_RESULT);
		});
	}
	return results;
}

export { checkLink, checkLinks };
