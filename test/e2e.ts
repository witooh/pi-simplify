/**
 * End-to-end check for extensions/simplify.ts, driven through the pi Agent SDK.
 *
 * Runs the real extension against a real model in a throwaway git repo and
 * counts the follow-up reviews that land in the session. Costs model calls.
 *
 *   node test/e2e.ts
 */

import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	createAgentSession,
	DefaultResourceLoader,
	getAgentDir,
	SessionManager,
} from "@earendil-works/pi-coding-agent";

const EXTENSION = join(import.meta.dirname, "..", "extensions", "simplify.ts");
const MARKER = "Simplification review (pi-simplify)";

/** Temp git repo with `files` committed, then `dirty` written on top (uncommitted). */
function fixture(
	files: Record<string, string>,
	dirty: Record<string, string> = {},
): string {
	const cwd = mkdtempSync(join(tmpdir(), "pi-simplify-"));
	for (const [name, content] of Object.entries(files))
		writeFileSync(join(cwd, name), content);
	const git = (...args: string[]) =>
		execFileSync("git", args, { cwd, stdio: "ignore" });
	git("init", "-q");
	git("add", "-A");
	git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init");
	for (const [name, content] of Object.entries(dirty))
		writeFileSync(join(cwd, name), content);
	return cwd;
}

/** Run one prompt with the extension loaded; return the review prompts it injected. */
async function run(cwd: string, prompt: string): Promise<string[]> {
	const resourceLoader = new DefaultResourceLoader({
		cwd,
		agentDir: getAgentDir(),
		additionalExtensionPaths: [EXTENSION],
		noExtensions: true,
		noSkills: true,
		noContextFiles: true,
		noPromptTemplates: true,
	});
	await resourceLoader.reload();

	const { session } = await createAgentSession({
		cwd,
		resourceLoader,
		sessionManager: SessionManager.inMemory(),
	});
	try {
		await session.prompt(prompt);
		// A slash command returns before the turn it triggers: that run is started
		// fire-and-forget inside the handler, so give it a tick to become non-idle.
		if (prompt.startsWith("/")) {
			await new Promise((r) => setTimeout(r, 500));
			await session.waitForIdle();
		}
		return session.state.messages
			.filter((m) => m.role === "user")
			.map((m) =>
				typeof m.content === "string"
					? m.content
					: m.content.map((c) => (c.type === "text" ? c.text : "")).join(""),
			)
			.filter((text) => text.includes(MARKER));
	} finally {
		session.dispose();
	}
}

const cases: Array<{
	name: string;
	files: Record<string, string>;
	dirty?: Record<string, string>;
	prompt: string;
	check: (reviews: string[]) => string | undefined;
}> = [
	{
		name: "source edit fires exactly one review, scoped to the changed lines",
		files: {
			"main.go":
				'package main\n\nimport "fmt"\n\nfunc main() {\n\tfmt.Println("hi")\n}\n',
		},
		prompt:
			"เพิ่มฟังก์ชัน Double(n int) int ใน main.go แบบเขียนยาว ๆ ใช้ตัวแปรกลาง แล้วเรียกใช้ใน main ห้ามทำอย่างอื่น",
		check: (reviews: string[]) =>
			reviews.length === 1 && /- main\.go — lines /.test(reviews[0])
				? undefined
				: `expected 1 review mentioning main.go with line ranges, got ${reviews.length}: ${reviews[0]?.split("\n")[4] ?? ""}`,
	},
	{
		name: "non-source edit fires nothing",
		files: { "README.md": "# demo\n" },
		prompt: "แก้ README.md เพิ่มบรรทัด 'demo project' ต่อท้าย ห้ามแตะไฟล์อื่น",
		check: (reviews: string[]) =>
			reviews.length === 0
				? undefined
				: `expected 0 reviews, got ${reviews.length}`,
	},
	{
		name: "/simplify with no args reviews uncommitted source files",
		files: { "calc.go": "package calc\n", "README.md": "# demo\n" },
		dirty: {
			"calc.go":
				"package calc\n\nfunc Max(a, b int) int {\n\tvar r int\n\tif a > b {\n\t\tr = a\n\t} else {\n\t\tr = b\n\t}\n\treturn r\n}\n",
			"README.md": "# demo\nchanged\n",
		},
		prompt: "/simplify",
		check: (reviews: string[]) =>
			reviews.length === 1 &&
			/- calc\.go — lines /.test(reviews[0]) &&
			!reviews[0].includes("README")
				? undefined
				: `expected 1 review listing calc.go only, got ${reviews.length}: ${reviews[0]?.split("\n").slice(4, 6).join(" ") ?? ""}`,
	},
];

let failed = 0;
for (const c of cases) {
	const cwd = fixture(c.files, c.dirty);
	const reviews = await run(cwd, c.prompt);
	const error = c.check(reviews);
	console.log(
		error ? `FAIL ${c.name}\n     ${error}\n     ${cwd}` : `PASS ${c.name}`,
	);
	if (error) failed++;
}
process.exit(failed === 0 ? 0 : 1);
