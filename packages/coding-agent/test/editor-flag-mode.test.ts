import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ENV_AGENT_DIR } from "../src/config.ts";
import { restoreStdout } from "../src/core/output-guard.ts";
import { main } from "../src/main.ts";

const tempDirs: string[] = [];

beforeEach(() => {
	const dir = mkdtempSync(join(tmpdir(), "pi-editor-flag-mode-"));
	tempDirs.push(dir);
	vi.stubEnv(ENV_AGENT_DIR, dir);
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
	restoreStdout();
	for (const dir of tempDirs.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

const editorModeMessage = "--editor only supports interactive mode";
const editorConflictMessage = "--editor cannot be combined with";
const editorBenchmarkMessage = "--editor cannot be combined with PI_STARTUP_BENCHMARK";
async function expectEditorModeRejection(args: string[], expected: string): Promise<void> {
	const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
	const exitSpy = vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
		throw new Error(`process.exit(${code})`);
	}) as typeof process.exit);

	await expect(main(args)).rejects.toThrow("process.exit(1)");
	expect(exitSpy).toHaveBeenCalledWith(1);
	const stderr = errorSpy.mock.calls.map(([line]) => String(line)).join("\n");
	expect(stderr).toContain(expected);
}

describe("--editor outside interactive mode", () => {
	test("rejects --editor with --print", async () => {
		await expectEditorModeRejection(["--no-extensions", "--print", "--editor"], `${editorModeMessage} (--print)`);
	});

	test("rejects --editor with --mode json", async () => {
		await expectEditorModeRejection(
			["--no-extensions", "--mode", "json", "--editor"],
			`${editorModeMessage} (--mode json)`,
		);
	});

	test("rejects --editor with --mode rpc", async () => {
		await expectEditorModeRejection(
			["--no-extensions", "--mode", "rpc", "--editor"],
			`${editorModeMessage} (--mode rpc)`,
		);
	});

	test("names the explicit mode when --print and --mode json are combined", async () => {
		await expectEditorModeRejection(
			["--no-extensions", "--print", "--mode", "json", "--editor"],
			`${editorModeMessage} (--mode json)`,
		);
	});

	test("rejects --editor when stdout is redirected", async () => {
		const stdinDescriptor = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
		const stdoutDescriptor = Object.getOwnPropertyDescriptor(process.stdout, "isTTY");
		Object.defineProperty(
			process.stdin,
			"isTTY",
			stdinDescriptor ? { ...stdinDescriptor, value: true } : { value: true, configurable: true },
		);
		Object.defineProperty(
			process.stdout,
			"isTTY",
			stdoutDescriptor ? { ...stdoutDescriptor, value: false } : { value: false, configurable: true },
		);
		try {
			await expectEditorModeRejection(
				["--no-extensions", "--editor"],
				`${editorModeMessage} (stdin or stdout is not a terminal)`,
			);
		} finally {
			if (stdinDescriptor) Object.defineProperty(process.stdin, "isTTY", stdinDescriptor);
			else delete (process.stdin as { isTTY?: boolean }).isTTY;
			if (stdoutDescriptor) Object.defineProperty(process.stdout, "isTTY", stdoutDescriptor);
			else delete (process.stdout as { isTTY?: boolean }).isTTY;
		}
	});
});

describe("--editor with startup benchmarks", () => {
	test("rejects --editor when PI_STARTUP_BENCHMARK is set", async () => {
		vi.stubEnv("PI_STARTUP_BENCHMARK", "1");
		await expectEditorModeRejection(["--no-extensions", "--editor"], editorBenchmarkMessage);
	});
});

describe("--editor with a prompt or @file", () => {
	test("rejects --editor combined with a prompt", async () => {
		await expectEditorModeRejection(
			["--no-extensions", "--editor", "fix the bug"],
			`${editorConflictMessage} prompt`,
		);
	});

	test("rejects --editor combined with an @file", async () => {
		await expectEditorModeRejection(["--no-extensions", "--editor", "@notes"], `${editorConflictMessage} @file`);
	});
});

describe("--editor with --help", () => {
	test("prints help instead of rejecting", async () => {
		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
		const exitSpy = vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
			throw new Error(`process.exit(${code})`);
		}) as typeof process.exit);
		try {
			await expect(main(["--no-extensions", "--editor", "--help"])).rejects.toThrow("process.exit(0)");
			expect(exitSpy).toHaveBeenCalledWith(0);
			expect(errorSpy).not.toHaveBeenCalled();
		} finally {
			exitSpy.mockRestore();
			errorSpy.mockRestore();
			logSpy.mockRestore();
		}
	});
});
