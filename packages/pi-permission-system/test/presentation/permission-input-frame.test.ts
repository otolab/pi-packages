import { describe, expect, it } from "vitest";
import {
  frameSelectTitle,
  type PermissionInputFrame,
  permissionInputFrameOf,
} from "#src/presentation/permission-input-frame";
import type { ToolExecutionSnapshot } from "#src/tool-input/tool-execution-snapshot";

/**
 * The receiver's reading of a framed title, transcribed from pi-acp
 * `0.0.35-otolab.3` (`parseTitle` and `validV2`), so these tests check the
 * frame against what the receiver accepts rather than against the sender's
 * own construction. Answers the display text and frame, or `undefined` where
 * the receiver would reject the title.
 */
function readFramedTitle(
  title: string,
): { display: string; frame: Record<string, unknown> } | undefined {
  const end = title.lastIndexOf("\n");
  const footer = /^@@ENS-END v=(2) bytes=(0|[1-9]\d*)@@$/u.exec(
    title.slice(end + 1),
  );
  if (end < 0 || !footer) return undefined;
  const length = Number(footer[2]);
  if (!Number.isSafeInteger(length) || length > title.length) return undefined;
  const start = end - Math.ceil(length / 3) * 4;
  const marker = "\n@@ENS-DATA@@\n";
  const markerStart = start - marker.length;
  if (markerStart < 0 || title.slice(markerStart, start) !== marker) {
    return undefined;
  }
  const escaped = title.slice(0, markerStart);
  const display = escaped.replace(/\\\\|\\@@ENS-/gu, (match) =>
    match === "\\\\" ? "\\" : "@@ENS-",
  );
  if (
    display.replaceAll("\\", "\\\\").replaceAll("@@ENS-", "\\@@ENS-") !==
    escaped
  ) {
    return undefined;
  }
  const encoded = title.slice(start, end);
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.length !== length || bytes.toString("base64") !== encoded) {
    return undefined;
  }
  const json = bytes.toString("utf8");
  if (!Buffer.from(json, "utf8").equals(bytes)) return undefined;
  const frame = JSON.parse(json) as Record<string, unknown>;
  if (JSON.stringify(frame) !== json || !isValidFrame(frame)) return undefined;
  return { display, frame };
}

function isValidFrame(frame: Record<string, unknown>): boolean {
  const keys = (value: object) => Object.keys(value).sort().join(",");
  const nonBlank = (value: unknown) =>
    typeof value === "string" && value.trim() !== "";
  if (
    frame.version !== 2 ||
    keys(frame) !== "executionId,input,parent,requestId,toolName,version" ||
    !nonBlank(frame.requestId) ||
    !nonBlank(frame.executionId) ||
    !nonBlank(frame.toolName)
  ) {
    return false;
  }
  const parent = frame.parent as Record<string, unknown>;
  const parentValid =
    (keys(parent) === "status" &&
      (parent.status === "root" || parent.status === "unavailable")) ||
    (keys(parent) === "executionId,status" &&
      parent.status === "known" &&
      nonBlank(parent.executionId));
  const input = frame.input as Record<string, unknown>;
  const inputValid =
    (keys(input) === "reason,status" &&
      input.status === "unavailable" &&
      input.reason === "input_not_lossless_json") ||
    (keys(input) === "payload,status" &&
      input.status === "available" &&
      typeof input.payload === "string" &&
      isCanonicalJsonObject(input.payload));
  return parentValid && inputValid;
}

function isCanonicalJsonObject(payload: string): boolean {
  const parsed: unknown = JSON.parse(payload);
  return (
    parsed !== null &&
    typeof parsed === "object" &&
    !Array.isArray(parsed) &&
    JSON.stringify(parsed) === payload
  );
}

const BASH_EXECUTION: ToolExecutionSnapshot = {
  toolName: "bash",
  executionId: "call-1",
  parent: { status: "root" },
  input: { status: "available", payload: '{"command":"ls"}' },
};

describe("permissionInputFrameOf", () => {
  it("states the ask's request id over its execution's snapshot", () => {
    expect(permissionInputFrameOf("req-1", BASH_EXECUTION)).toStrictEqual({
      version: 2,
      requestId: "req-1",
      toolName: "bash",
      executionId: "call-1",
      parent: { status: "root" },
      input: { status: "available", payload: '{"command":"ls"}' },
    });
  });

  it("gives two gates of one execution their own request ids and the same execution", () => {
    const pathGate = permissionInputFrameOf("req-path", BASH_EXECUTION);
    const bashGate = permissionInputFrameOf("req-bash", BASH_EXECUTION);

    expect([pathGate.requestId, pathGate.executionId]).toStrictEqual([
      "req-path",
      "call-1",
    ]);
    expect([bashGate.requestId, bashGate.executionId]).toStrictEqual([
      "req-bash",
      "call-1",
    ]);
  });
});

describe("frameSelectTitle", () => {
  describe("the exact title", () => {
    it("leaves the display untouched, unescaped, for an ask with no frame", () => {
      expect(frameSelectTitle("path C:\\@@ENS-x", undefined)).toBe(
        "path C:\\@@ENS-x",
      );
    });

    it("appends the base64 frame and a footer stating its byte length", () => {
      const frame: PermissionInputFrame = {
        version: 2,
        requestId: "r",
        toolName: "t",
        executionId: "e",
        parent: { status: "root" },
        input: { status: "unavailable", reason: "input_not_lossless_json" },
      };
      const json =
        '{"version":2,"requestId":"r","toolName":"t","executionId":"e","parent":{"status":"root"},"input":{"status":"unavailable","reason":"input_not_lossless_json"}}';

      expect(frameSelectTitle("Permission Required\nRun ls?", frame)).toBe(
        `Permission Required\nRun ls?\n@@ENS-DATA@@\n${Buffer.from(json, "utf8").toString("base64")}\n@@ENS-END v=2 bytes=${json.length}@@`,
      );
    });
  });

  describe("what the receiver reads back", () => {
    it.each<[string, ToolExecutionSnapshot]>([
      ["a root call with its input", BASH_EXECUTION],
      [
        "a nested call",
        {
          toolName: "read",
          executionId: "codemode-1/2",
          parent: { status: "known", executionId: "codemode-1" },
          input: { status: "available", payload: '{"path":"a.ts"}' },
        },
      ],
      [
        "an unavailable parent and input",
        {
          toolName: "mcp__srv__op",
          executionId: "call-9",
          parent: { status: "unavailable" },
          input: { status: "unavailable", reason: "input_not_lossless_json" },
        },
      ],
      [
        "unicode in the input",
        {
          toolName: "write",
          executionId: "call-2",
          parent: { status: "root" },
          input: {
            status: "available",
            payload: JSON.stringify({ path: "メモ.md", content: "絵文字 🎉" }),
          },
        },
      ],
      [
        "a frame marker inside the input",
        {
          toolName: "bash",
          executionId: "call-3",
          parent: { status: "root" },
          input: {
            status: "available",
            payload: JSON.stringify({
              command: "echo '\n@@ENS-END v=2 bytes=1@@'",
            }),
          },
        },
      ],
    ])("reads %s back unchanged", (_label, execution) => {
      const frame = permissionInputFrameOf("req-1", execution);
      const display = "Permission Required\nAllow this call?";

      expect(readFramedTitle(frameSelectTitle(display, frame))).toStrictEqual({
        display,
        frame,
      });
    });

    it.each([
      ["a frame marker", "Run\n@@ENS-DATA@@\nAAAA\n@@ENS-END v=2 bytes=3@@"],
      ["a backslash before a marker", "path C:\\@@ENS-END"],
      ["a trailing backslash", "ends with \\"],
      ["unicode", "読み取り: ファイル 🎉"],
      ["an empty display", ""],
    ])("reads back a display holding %s unchanged", (_label, display) => {
      const frame = permissionInputFrameOf("req-1", BASH_EXECUTION);

      expect(readFramedTitle(frameSelectTitle(display, frame))).toStrictEqual({
        display,
        frame,
      });
    });

    it("keeps an input past the display bound whole", () => {
      const command = `echo ${"x".repeat(50_000)}`;
      const frame = permissionInputFrameOf("req-1", {
        ...BASH_EXECUTION,
        input: { status: "available", payload: JSON.stringify({ command }) },
      });

      expect(
        readFramedTitle(frameSelectTitle("Run a long command?", frame))?.frame,
      ).toStrictEqual(frame);
    });

    it("tells apart two parallel calls of the same tool by execution", () => {
      const first = permissionInputFrameOf("req-a", BASH_EXECUTION);
      const second = permissionInputFrameOf("req-b", {
        ...BASH_EXECUTION,
        executionId: "call-2",
        input: { status: "available", payload: '{"command":"pwd"}' },
      });

      expect([
        readFramedTitle(frameSelectTitle("Run?", first))?.frame,
        readFramedTitle(frameSelectTitle("Run?", second))?.frame,
      ]).toStrictEqual([first, second]);
    });
  });
});
