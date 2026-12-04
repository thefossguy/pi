import { afterEach, describe, expect, test, vi } from "vitest";
import { restoreStdout } from "../src/core/output-guard.ts";
import { main } from "../src/main.ts";

afterEach(() => {
	vi.restoreAllMocks();
	restoreStdout();
});

async function expectEditorModeRejection(args: string[]): Promise<void> {
	const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
	const exitSpy = vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
		throw new Error(`process.exit(${code})`);
	}) as typeof process.exit);

	await expect(main(args)).rejects.toThrow("process.exit(1)");
	expect(exitSpy).toHaveBeenCalledWith(1);
	const stderr = errorSpy.mock.calls.map(([message]) => String(message)).join("\n");
	expect(stderr).toContain("--editor only supports interactive mode");
}

describe("--editor outside interactive mode", () => {
	test("rejects --editor with --print", async () => {
		await expectEditorModeRejection(["--no-extensions", "--print", "--editor"]);
	});

	test("rejects --editor with --mode json", async () => {
		await expectEditorModeRejection(["--no-extensions", "--mode", "json", "--editor"]);
	});

	test("rejects --editor with --mode rpc", async () => {
		await expectEditorModeRejection(["--no-extensions", "--mode", "rpc", "--editor"]);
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
			await expectEditorModeRejection(["--no-extensions", "--editor"]);
		} finally {
			if (stdinDescriptor) Object.defineProperty(process.stdin, "isTTY", stdinDescriptor);
			else delete (process.stdin as { isTTY?: boolean }).isTTY;
			if (stdoutDescriptor) Object.defineProperty(process.stdout, "isTTY", stdoutDescriptor);
			else delete (process.stdout as { isTTY?: boolean }).isTTY;
		}
	});
});
