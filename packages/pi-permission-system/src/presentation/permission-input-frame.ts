import type {
  ToolExecutionInput,
  ToolExecutionParent,
  ToolExecutionSnapshot,
} from "#src/tool-input/tool-execution-snapshot";

/**
 * The machine-readable description of one ask, carried beside its select
 * title: which request, which tool execution, who issued it, and the input
 * before any display bound.
 *
 * Version 2 of the permission input frame. A receiver that relays the select
 * to an outside client (pi-acp) moves it to the
 * `org.agents-ensemble.permission-input` `_meta` namespace and shows only the
 * display text.
 */
export interface PermissionInputFrame {
  version: 2;
  requestId: string;
  toolName: string;
  executionId: string;
  parent: ToolExecutionParent;
  input: ToolExecutionInput;
}

const DATA_MARKER = "\n@@ENS-DATA@@\n";

/** The frame for one ask: its own request id over its execution's snapshot. */
export function permissionInputFrameOf(
  requestId: string,
  execution: ToolExecutionSnapshot,
): PermissionInputFrame {
  return {
    version: 2,
    requestId,
    toolName: execution.toolName,
    executionId: execution.executionId,
    parent: execution.parent,
    input: execution.input,
  };
}

/**
 * The select title that carries `frame` after `display`, or `display` alone
 * when the ask has no frame.
 *
 * `display` is escaped so no text in it reads as a frame marker: a backslash
 * doubles and `@@ENS-` gains a leading backslash, which the receiver reverses.
 * The frame follows as base64 of its UTF-8 JSON, and the footer states that
 * byte length so the receiver finds the frame from the end of the title.
 */
export function frameSelectTitle(
  display: string,
  frame: PermissionInputFrame | undefined,
): string {
  if (frame === undefined) {
    return display;
  }
  const escaped = display
    .replaceAll("\\", "\\\\")
    .replaceAll("@@ENS-", "\\@@ENS-");
  const bytes = Buffer.from(JSON.stringify(frame), "utf8");
  return `${escaped}${DATA_MARKER}${bytes.toString("base64")}\n@@ENS-END v=${frame.version} bytes=${bytes.length}@@`;
}
