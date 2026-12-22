import { db, schema } from "@db";
import {
	isFilterCheckConfigured,
	type Link as LinkCheck,
	requestLinkCheck,
} from "@utils/filterCheck";
import { inArray, sql } from "drizzle-orm";
import type { Logger } from "seyfert";
import { t } from "try";

export interface CachedLinkCheck extends LinkCheck {
	readonly checkedAt: Date;
}

/** How often the refresher runs. */
const REFRESH_INTERVAL_MS = 2 * 60 * 1000;
/** Results older than this get re-checked. */
const STALE_AFTER_MS = 12 * 60 * 60 * 1000;
/** After a failed check, wait this long before retrying that link. */
const RETRY_AFTER_MS = 15 * 60 * 1000;
/** Max links checked per refresher run. */
const LINKS_PER_RUN = 30;
/**
 * Checks in flight at once. The FC host drops new connections when more than ~2
 * are opened at once, so keep this low; this runs in the background so speed
 * doesn't matter much.
 */
const REFRESH_CONCURRENCY = 2;
/** Give up on a run after this many failures in a row (the API is probably down). */
const MAX_CONSECUTIVE_FAILURES = 3;

/**
 * Returns the cached filter check results for the given links. Links that have
 * never been checked successfully are missing from the map.
 */
export function getCachedLinkChecks(
	links: readonly string[],
): Map<string, CachedLinkCheck> {
	const unique = [...new Set(links)];
	const result = new Map<string, CachedLinkCheck>();
	if (unique.length === 0) return result;

	// SQLite caps bound parameters, so look links up in chunks
	const CHUNK_SIZE = 500;
	for (let i = 0; i < unique.length; i += CHUNK_SIZE) {
		const rows = db
			.select()
			.from(schema.linkChecks)
			.where(inArray(schema.linkChecks.link, unique.slice(i, i + CHUNK_SIZE)))
			.all();
		for (const row of rows) {
			if (!row.checkedAt) continue;
			result.set(row.link, {
				blocked: row.blocked,
				unblocked: row.unblocked,
				unknown: row.unknown,
				categories: row.categories,
				checkedAt: row.checkedAt,
			});
		}
	}
	return result;
}

/**
 * Checks a link against the filter check API and stores the result. On failure
 * only the attempt time is recorded, so any previous result is kept.
 * Returns whether the check succeeded.
 */
export async function refreshLinkCheck(link: string): Promise<boolean> {
	const check = await requestLinkCheck(link);
	const now = new Date();

	if (!check) {
		db.insert(schema.linkChecks)
			.values({ link, attemptedAt: now })
			.onConflictDoUpdate({
				target: schema.linkChecks.link,
				set: { attemptedAt: now },
			})
			.run();
		return false;
	}

	const values = {
		blocked: check.blocked,
		unblocked: check.unblocked,
		unknown: check.unknown,
		categories: { ...check.categories },
		checkedAt: now,
		attemptedAt: now,
	};
	db.insert(schema.linkChecks)
		.values({ link, ...values })
		.onConflictDoUpdate({ target: schema.linkChecks.link, set: values })
		.run();
	return true;
}

/** Links that are due for a check: never checked first, then failed, then oldest results. */
function getDueLinks(limit: number): string[] {
	const now = Date.now();
	const staleCutoff = now - STALE_AFTER_MS;
	const retryCutoff = now - RETRY_AFTER_MS;
	const { links, linkChecks } = schema;

	const rows = db.all<{ link: string }>(sql`
		SELECT DISTINCT ${links.link} AS link
		FROM ${links}
		LEFT JOIN ${linkChecks} ON ${linkChecks.link} = ${links.link}
		WHERE ${linkChecks.link} IS NULL
			OR (
				(${linkChecks.checkedAt} IS NULL OR ${linkChecks.checkedAt} < ${staleCutoff})
				AND ${linkChecks.attemptedAt} < ${retryCutoff}
			)
		ORDER BY
			${linkChecks.link} IS NOT NULL,
			${linkChecks.checkedAt} IS NOT NULL,
			${linkChecks.checkedAt} ASC
		LIMIT ${limit}
	`);
	return rows.map((row) => row.link);
}

/** Removes cached results for links that are no longer in any category. */
function pruneOrphanedChecks(): number {
	const { links, linkChecks } = schema;
	return db
		.delete(linkChecks)
		.where(sql`${linkChecks.link} NOT IN (SELECT ${links.link} FROM ${links})`)
		.run().changes;
}

let running = false;

/** Re-checks a batch of due links. Skips if a previous run is still going. */
export async function refreshDueLinkChecks(logger: Logger): Promise<void> {
	if (running || !isFilterCheckConfigured()) return;
	running = true;
	try {
		const pruned = pruneOrphanedChecks();
		const due = getDueLinks(LINKS_PER_RUN);
		if (due.length === 0) {
			if (pruned > 0) logger.info(`Pruned ${pruned} orphaned link checks`);
			return;
		}

		let succeeded = 0;
		let failed = 0;
		let consecutiveFailures = 0;
		const queue = [...due];
		const worker = async () => {
			while (consecutiveFailures < MAX_CONSECUTIVE_FAILURES) {
				const link = queue.shift();
				if (!link) return;
				const [ok, error, success] = await t(refreshLinkCheck(link));
				if (ok && success) {
					succeeded++;
					consecutiveFailures = 0;
				} else {
					failed++;
					consecutiveFailures++;
					if (!ok)
						logger.error(`Failed to refresh link check for ${link}: ${error}`);
				}
			}
		};
		await Promise.all(
			Array.from({ length: REFRESH_CONCURRENCY }, () => worker()),
		);

		const skipped = queue.length;
		logger.info(
			`Refreshed link checks: ${succeeded} ok, ${failed} failed` +
				(skipped > 0
					? `, ${skipped} skipped after ${MAX_CONSECUTIVE_FAILURES} failures in a row`
					: "") +
				(pruned > 0 ? `, ${pruned} orphaned pruned` : ""),
		);
	} catch (error) {
		logger.error(`Link check refresh failed: ${error}`);
	} finally {
		running = false;
	}
}

/** Starts refreshing cached link checks in the background. */
export function startLinkCheckRefresher(logger: Logger): void {
	if (!isFilterCheckConfigured()) {
		logger.warn(
			"Filter check API is not configured (FC_URL/FC_API_KEY); link check cache will not refresh",
		);
		return;
	}
	void refreshDueLinkChecks(logger);
	setInterval(() => void refreshDueLinkChecks(logger), REFRESH_INTERVAL_MS);
}
