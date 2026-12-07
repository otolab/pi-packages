import { types as utilTypes } from "node:util";

/**
 * The execution that issued a tool call, as the `tool_call` event names it.
 *
 * `root` means the event carries no `parentToolCallId` (the model issued the
 * call); `known` names the calling execution; `unavailable` means the event
 * carried something that is not a usable id. Nothing is inferred from the
 * call's own id, even though Pi spells a nested id `<parent id>/<n>`.
 */
export type ToolExecutionParent =
  | { status: "root" }
  | { status: "unavailable" }
  | { status: "known"; executionId: string };

/**
 * The tool input as the handler received it, fixed as canonical JSON.
 *
 * `available` holds `JSON.stringify` of an input that survives the round trip
 * unchanged. Anything outside the JSON data model is `unavailable` rather
 * than a coerced or truncated copy claiming to be the original.
 */
export type ToolExecutionInput =
  | { status: "available"; payload: string }
  | { status: "unavailable"; reason: "input_not_lossless_json" };

/**
 * One tool execution as the `tool_call` handler saw it: which execution, who
 * issued it, and its input before any display bound was applied.
 *
 * Fixed once per event, so every gate the call raises refers to the same
 * snapshot, and no later change to the event's input reaches it.
 */
export interface ToolExecutionSnapshot {
  toolName: string;
  executionId: string;
  parent: ToolExecutionParent;
  input: ToolExecutionInput;
}

const UNAVAILABLE_INPUT: ToolExecutionInput = {
  status: "unavailable",
  reason: "input_not_lossless_json",
};

/**
 * Fix the execution reference and lossless input of a `tool_call` event.
 *
 * Answers `undefined` when the call has no tool name or execution id, since
 * there is then nothing to refer to. Never throws and never invokes an
 * accessor on the event: a malformed field leaves that field unavailable and
 * has no effect on the permission decision.
 */
export function snapshotToolExecution(
  event: unknown,
  toolName: string,
  executionId: string,
): ToolExecutionSnapshot | undefined {
  if (!toolName.trim() || !executionId.trim()) {
    return undefined;
  }
  if (event === null || typeof event !== "object" || utilTypes.isProxy(event)) {
    return {
      toolName,
      executionId,
      parent: { status: "unavailable" },
      input: UNAVAILABLE_INPUT,
    };
  }
  return {
    toolName,
    executionId,
    parent: readParent(event),
    input: readInput(event),
  };
}

function readParent(event: object): ToolExecutionParent {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(
      event,
      "parentToolCallId",
    );
    if (descriptor === undefined) {
      return { status: "root" };
    }
    if (!("value" in descriptor)) {
      return { status: "unavailable" };
    }
    const value: unknown = descriptor.value;
    if (value === undefined) {
      return { status: "root" };
    }
    if (typeof value === "string" && value.trim()) {
      return { status: "known", executionId: value };
    }
    return { status: "unavailable" };
  } catch {
    return { status: "unavailable" };
  }
}

function readInput(event: object): ToolExecutionInput {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(event, "input");
    const value: unknown =
      descriptor && "value" in descriptor ? descriptor.value : undefined;
    if (
      value === null ||
      typeof value !== "object" ||
      Array.isArray(value) ||
      !isLosslessJson(value, new Set())
    ) {
      return UNAVAILABLE_INPUT;
    }
    return { status: "available", payload: JSON.stringify(value) };
  } catch {
    // A cyclic or very deep value can exhaust the stack; it is still only
    // unavailable, never a reason to change the decision.
    return UNAVAILABLE_INPUT;
  }
}

/**
 * Whether `value` lies inside the JSON data model, so `JSON.stringify` keeps
 * every part of it and `JSON.parse` gives the same value back.
 *
 * Rejects what stringify would drop or change: `undefined`, functions,
 * symbols, bigints, non-finite numbers, `-0`, accessors, non-enumerable or
 * symbol keys, array holes and extra array properties, non-plain prototypes,
 * a `toJSON` anywhere on the prototype chain, proxies, and cycles. Reads
 * property descriptors only, so no getter runs.
 */
function isLosslessJson(value: unknown, ancestors: Set<object>): boolean {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    return true;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) && !Object.is(value, -0);
  }
  if (
    typeof value !== "object" ||
    utilTypes.isProxy(value) ||
    ancestors.has(value)
  ) {
    return false;
  }
  const isArray = Array.isArray(value);
  const prototype = Object.getPrototypeOf(value) as object | null;
  if (
    isArray
      ? prototype !== Array.prototype
      : prototype !== Object.prototype && prototype !== null
  ) {
    return false;
  }
  if (Object.getOwnPropertySymbols(value).length > 0) {
    return false;
  }
  for (
    let link = prototype;
    link !== null;
    link = Object.getPrototypeOf(link) as object | null
  ) {
    if (Object.getOwnPropertyDescriptor(link, "toJSON")) {
      return false;
    }
  }
  const descriptors = Object.getOwnPropertyDescriptors(value);
  const entries = Object.entries(descriptors).filter(
    ([name]) => !(isArray && name === "length"),
  );
  if (isArray && !hasDenseIndices(value as unknown[], entries)) {
    return false;
  }
  ancestors.add(value);
  try {
    return entries.every(
      ([, descriptor]) =>
        descriptor.enumerable === true &&
        "value" in descriptor &&
        isLosslessJson(descriptor.value, ancestors),
    );
  } finally {
    ancestors.delete(value);
  }
}

/** Every index below `length` is an own property, and nothing else is. */
function hasDenseIndices(
  array: unknown[],
  entries: ReadonlyArray<[string, PropertyDescriptor]>,
): boolean {
  if (entries.length !== array.length) {
    return false;
  }
  return entries.every(([name], index) => name === String(index));
}
