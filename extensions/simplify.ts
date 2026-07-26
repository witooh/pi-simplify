/**
 * pi-simplify — auto simplification review after source edits.
 *
 * Automatic: when an agent run ends, if it wrote/edited source files, queue one
 * follow-up asking for a simplification pass scoped to the changed lines. Firing
 * on agent_end (not agent_settled) keeps the follow-up inside the same
 * session.prompt() call, which is the only way it also runs under `pi -p`.
 *
 * Manual: `/simplify [paths...]` reviews the same way on demand — with no args
 * it takes every uncommitted source file.
 *
 * Prompt principles adapted from MattDevy/pi-extensions (MIT).
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const SOURCE = /\.(go|ts|tsx|js|jsx|py|rs)$/;
const SKIP =
	/(^|\/)(node_modules|vendor|dist|build|\.git)\/|(_test\.go|_test\.py|\.test\.[jt]sx?|\.spec\.[jt]sx?)$|(^|\/)test_[^/]*\.py$/;

export default function (pi: ExtensionAPI) {
	if (process.env.PI_SIMPLIFY === "0") return;

	const pending = new Set<string>();
	let justFired = false;

	const fire = async (paths: string[], cwd: string) => {
		justFired = true;
		const ranges = await changedLines(pi, cwd, paths);
		pi.sendUserMessage(buildPrompt(paths, ranges), { deliverAs: "followUp" });
	};

	pi.on("tool_result", async (event) => {
		if (event.isError) return;
		if (event.toolName !== "write" && event.toolName !== "edit") return;
		const path = event.input.path;
		if (typeof path !== "string" || !SOURCE.test(path) || SKIP.test(path))
			return;
		pending.add(path);
	});

	pi.on("agent_end", async (event, ctx) => {
		// Keep pending across a failed or interrupted run; review the next clean end.
		const last = event.messages[event.messages.length - 1];
		if (
			last?.role === "assistant" &&
			(last.stopReason === "error" || last.stopReason === "aborted")
		)
			return;

		const paths = [...pending].sort();
		pending.clear();

		// Loop guard: the run we just triggered does not trigger another one.
		if (justFired) {
			justFired = false;
			return;
		}
		if (paths.length === 0) return;

		await fire(paths, ctx.cwd);
	});

	pi.registerCommand("simplify", {
		description:
			"Simplify changed source files (runs automatically after edits)",
		handler: async (args, ctx) => {
			const paths = args.trim()
				? args.trim().split(/\s+/)
				: await uncommittedSources(pi, ctx.cwd);
			if (paths.length === 0) {
				ctx.ui.notify(
					"pi-simplify: no changed source files to review",
					"warning",
				);
				return;
			}
			pending.clear();
			await fire(paths, ctx.cwd);
		},
	});
}

/** Source files with uncommitted changes, tracked or not, relative to cwd. */
async function uncommittedSources(
	pi: ExtensionAPI,
	cwd: string,
): Promise<string[]> {
	const results = await Promise.all([
		git(pi, cwd, ["diff", "--name-only", "--relative", "HEAD"]),
		git(pi, cwd, ["ls-files", "--others", "--exclude-standard"]),
	]);
	const paths = new Set(results.flatMap((out) => out.split("\n")));
	return [...paths].filter((p) => p && SOURCE.test(p) && !SKIP.test(p)).sort();
}

async function git(
	pi: ExtensionAPI,
	cwd: string,
	args: string[],
): Promise<string> {
	const result = await pi
		.exec("git", args, { cwd, timeout: 5000 })
		.catch(() => undefined);
	return result?.code === 0 ? result.stdout : "";
}

/** Changed line ranges per path, from `git diff -U0 HEAD`. Empty when git has nothing to say (new file, no repo). */
async function changedLines(
	pi: ExtensionAPI,
	cwd: string,
	paths: string[],
): Promise<Map<string, string[]>> {
	const ranges = new Map<string, string[]>();
	const diff = await git(pi, cwd, [
		"diff",
		"-U0",
		"--relative",
		"HEAD",
		"--",
		...paths,
	]);

	let file: string | undefined;
	for (const line of diff.split("\n")) {
		const header = line.match(/^\+\+\+ b\/(.+)$/);
		if (header) {
			file = header[1];
			continue;
		}
		const hunk = line.match(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/);
		if (hunk && file) {
			const start = Number(hunk[1]);
			const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
			if (count === 0) continue; // pure deletion
			const list = ranges.get(file) ?? [];
			list.push(count === 1 ? `${start}` : `${start}-${start + count - 1}`);
			ranges.set(file, list);
		}
	}
	return ranges;
}

function buildPrompt(paths: string[], ranges: Map<string, string[]>): string {
	const files = paths
		.map((p) => {
			const lines = ranges.get(p) ?? ranges.get(p.replace(/^\.\//, ""));
			return `- ${p} — ${lines?.length ? `lines ${lines.join(", ")}` : "whole file"}`;
		})
		.join("\n");

	return `Simplification review (pi-simplify).

Review these changes and simplify them:

${files}

Rules:
1. Preserve behavior. Existing tests must still pass.
2. Stay inside the scope above. A file listed as "whole file" is new or has no diff against HEAD.
3. Clarity over cleverness: delete dead flexibility, drop single-use abstractions, prefer the standard library. No new features, no public API changes.
4. If a worthwhile simplification needs an edit outside this scope, do not make it — mention it in the summary instead.
5. If the code is already minimal, change nothing and say so.
6. If you did change something, run the existing tests that cover it.

Then summarize in Thai: what you simplified, and what you deliberately left alone.`;
}
