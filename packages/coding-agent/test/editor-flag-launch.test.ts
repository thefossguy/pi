import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Terminal } from "@earendil-works/pi-tui";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ENV_AGENT_DIR } from "../src/config.ts";
import type { AgentSessionRuntime } from "../src/core/agent-session-runtime.ts";
import { SettingsManager } from "../src/core/settings-manager.ts";
import { InteractiveMode } from "../src/modes/interactive/interactive-mode.ts";

const editorFixturePath = fileURLToPath(new URL("./fixtures/fake-external-editor.mjs", import.meta.url));
const tempDirs: string[] = [];

beforeEach(() => {
	const dir = mkdtempSync(join(tmpdir(), "pi-editor-flag-launch-"));
	tempDirs.push(dir);
	vi.stubEnv(ENV_AGENT_DIR, dir);
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
	for (const dir of tempDirs.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

type FakeEditor = {
	command: string;
	capturedContent: () => string;
	capturedMetadata: () => { entries: string[]; directoryMode: number };
	invoked: () => boolean;
};

function fakeEditor(): FakeEditor {
	const capturePath = join(mkdtempSync(join(tmpdir(), "pi-editor-flag-")), "capture.json");
	tempDirs.push(dirname(capturePath));
	return {
		command: `${process.execPath} ${editorFixturePath} ${capturePath}`,
		capturedContent: () => {
			try {
				return (JSON.parse(readFileSync(capturePath, "utf-8")) as { content: string }).content;
			} catch (error) {
				const reason = error instanceof Error ? error.message : String(error);
				throw new Error(`fake external editor output missing or unreadable at ${capturePath}: ${reason}`);
			}
		},
		capturedMetadata: () =>
			JSON.parse(readFileSync(capturePath, "utf-8")) as { entries: string[]; directoryMode: number },
		invoked: () => existsSync(capturePath),
	};
}

const terminal: Terminal = {
	get columns() {
		return 80;
	},
	get rows() {
		return 24;
	},
	get kittyProtocolActive() {
		return false;
	},
	start: () => {},
	stop: () => {},
	drainInput: async () => {},
	write: () => {},
	moveBy: () => {},
	hideCursor: () => {},
	showCursor: () => {},
	clearLine: () => {},
	clearFromCursor: () => {},
	clearScreen: () => {},
	setTitle: () => {},
	setProgress: () => {},
	setProgramStatus: () => {},
};

type ModeWithEditor = {
	editor: { setText(text: string): void; getText(): string };
	handleOpenExternalEditor(): Promise<void>;
    maybeOpenStartupEditor(): Promise<void>;
};

function createMode(command: string, options?: { openEditor?: boolean }): ModeWithEditor {
	const runtimeHost = {
		session: {
			settingsManager: SettingsManager.inMemory({ externalEditor: command }),
			sessionManager: { getCwd: () => process.cwd() },
			resourceLoader: { getThemes: () => ({ themes: [] }) },
		},
		setBeforeSessionInvalidate: () => {},
		setRebindSession: async () => {},
	} as unknown as AgentSessionRuntime;
	return new InteractiveMode(runtimeHost, { terminal, openEditor: options?.openEditor }) as unknown as ModeWithEditor;
}

async function withSilencedEditorAnnouncement(run: () => Promise<void>): Promise<void> {
	const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
	try {
		await run();
	} finally {
		stdoutSpy.mockRestore();
	}
}

describe("InteractiveMode's external editor handoff", () => {
	test("handleOpenExternalEditor seeding and write-back", async () => {
		const editor = fakeEditor();
		const mode = createMode(editor.command);
		mode.editor.setText("typed while pi was starting");
		await withSilencedEditorAnnouncement(() => mode.handleOpenExternalEditor());
		expect(editor.capturedContent()).toBe("typed while pi was starting");
		expect(editor.capturedMetadata().entries).toContain("prompt.md");
		if (process.platform !== "win32") {
			expect(editor.capturedMetadata().directoryMode).toBe(0o700);
		}
	});

	test("puts the edited text back into the prompt editor", async () => {
		const editor = fakeEditor();
		const mode = createMode(editor.command);
		await withSilencedEditorAnnouncement(() => mode.handleOpenExternalEditor());
		expect(mode.editor.getText()).toBe("edited");
	});
});

describe("--editor startup wiring", () => {
	test("opens the external editor through the startup gate", async () => {
		const editor = fakeEditor();
		const mode = createMode(editor.command, { openEditor: true });
		await withSilencedEditorAnnouncement(() => mode.maybeOpenStartupEditor());
		expect(editor.invoked()).toBe(true);
		expect(mode.editor.getText()).toBe("edited");
	});

	test("does not open the external editor without the option", async () => {
		const editor = fakeEditor();
		const mode = createMode(editor.command);
		await withSilencedEditorAnnouncement(() => mode.maybeOpenStartupEditor());
		expect(editor.invoked()).toBe(false);
	});
});
