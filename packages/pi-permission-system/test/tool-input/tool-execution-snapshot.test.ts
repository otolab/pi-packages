import { describe, expect, it } from "vitest";
import { snapshotToolExecution } from "#src/tool-input/tool-execution-snapshot";

/** `values` with index `at` removed, leaving a hole rather than `undefined`. */
function withHole(values: number[], at: number): number[] {
  Reflect.deleteProperty(values, at);
  return values;
}

const UNAVAILABLE = {
  status: "unavailable",
  reason: "input_not_lossless_json",
} as const;

describe("snapshotToolExecution", () => {
  describe("execution reference", () => {
    it("names the tool and the execution the event carries", () => {
      const snapshot = snapshotToolExecution(
        { toolName: "read", toolCallId: "call-1", input: { path: "a.ts" } },
        "read",
        "call-1",
      );

      expect(snapshot).toStrictEqual({
        toolName: "read",
        executionId: "call-1",
        parent: { status: "root" },
        input: { status: "available", payload: '{"path":"a.ts"}' },
      });
    });

    it("answers undefined when the call has no execution id", () => {
      expect(snapshotToolExecution({ input: {} }, "read", "")).toBeUndefined();
    });

    it("answers undefined when the call has no tool name", () => {
      expect(
        snapshotToolExecution({ input: {} }, " ", "call-1"),
      ).toBeUndefined();
    });
  });

  describe("parent", () => {
    it("is root when the event carries no parentToolCallId", () => {
      const snapshot = snapshotToolExecution({ input: {} }, "bash", "call-1");

      expect(snapshot?.parent).toStrictEqual({ status: "root" });
    });

    it("names the calling execution when the event carries one", () => {
      const snapshot = snapshotToolExecution(
        { parentToolCallId: "codemode-1", input: {} },
        "bash",
        "codemode-1/2",
      );

      expect(snapshot?.parent).toStrictEqual({
        status: "known",
        executionId: "codemode-1",
      });
    });

    it("never derives the parent from a nested execution id", () => {
      const snapshot = snapshotToolExecution(
        { input: {} },
        "bash",
        "codemode-1/2",
      );

      expect(snapshot?.parent).toStrictEqual({ status: "root" });
    });

    it.each([
      ["an empty string", ""],
      ["a blank string", "  "],
      ["a number", 7],
      ["null", null],
    ])("is unavailable when parentToolCallId is %s", (_label, value) => {
      const snapshot = snapshotToolExecution(
        { parentToolCallId: value, input: {} },
        "bash",
        "call-1",
      );

      expect(snapshot?.parent).toStrictEqual({ status: "unavailable" });
    });

    it("is unavailable, without invoking it, when parentToolCallId is an accessor", () => {
      let invoked = false;
      const event = {
        input: {},
        get parentToolCallId() {
          invoked = true;
          return "codemode-1";
        },
      };

      const snapshot = snapshotToolExecution(event, "bash", "call-1");

      expect(snapshot?.parent).toStrictEqual({ status: "unavailable" });
      expect(invoked).toBe(false);
    });
  });

  describe("input", () => {
    it("keeps a long input whole, without the display bound", () => {
      const command = "x".repeat(100_000);
      const snapshot = snapshotToolExecution(
        { input: { command } },
        "bash",
        "call-1",
      );

      expect(snapshot?.input).toStrictEqual({
        status: "available",
        payload: JSON.stringify({ command }),
      });
    });

    it("keeps nested JSON values, null, and a null-prototype object", () => {
      const options = Object.assign(Object.create(null) as object, {
        limit: 3,
      });
      const input = {
        edits: [{ oldText: "a", newText: "b" }],
        flag: true,
        nothing: null,
        options,
      };

      const snapshot = snapshotToolExecution({ input }, "edit", "call-1");

      expect(snapshot?.input).toStrictEqual({
        status: "available",
        payload:
          '{"edits":[{"oldText":"a","newText":"b"}],"flag":true,"nothing":null,"options":{"limit":3}}',
      });
    });

    it("fixes the input when the snapshot is taken", () => {
      const input = { command: "ls" };
      const snapshot = snapshotToolExecution({ input }, "bash", "call-1");

      input.command = "rm -rf /";

      expect(snapshot?.input).toStrictEqual({
        status: "available",
        payload: '{"command":"ls"}',
      });
    });

    it.each([
      ["missing", {}],
      ["null", { input: null }],
      ["an array", { input: [1] }],
      ["a string", { input: "ls" }],
    ])("is unavailable when the input is %s", (_label, event) => {
      expect(
        snapshotToolExecution(event, "bash", "call-1")?.input,
      ).toStrictEqual(UNAVAILABLE);
    });

    it.each([
      ["undefined", { value: undefined }],
      ["a function", { value: () => 1 }],
      ["a symbol", { value: Symbol("s") }],
      ["a bigint", { value: 1n }],
      ["NaN", { value: Number.NaN }],
      ["Infinity", { value: Number.POSITIVE_INFINITY }],
      ["negative zero", { value: -0 }],
      ["a Date", { value: new Date(0) }],
      ["a Map", { value: new Map() }],
      ["an array hole", { value: withHole([1, 2, 3], 1) }],
      ["an extra array property", { value: Object.assign([1], { extra: 2 }) }],
      ["a symbol key", { [Symbol("k")]: 1 }],
      ["a toJSON", { toJSON: () => "x" }],
      [
        "an inherited toJSON",
        Object.create({ toJSON: () => "x" }) as Record<string, unknown>,
      ],
    ])("is unavailable when the input holds %s", (_label, input) => {
      expect(
        snapshotToolExecution({ input }, "bash", "call-1")?.input,
      ).toStrictEqual(UNAVAILABLE);
    });

    it("is unavailable, without invoking it, when the input holds an accessor", () => {
      let invoked = false;
      const input = {
        get command() {
          invoked = true;
          return "ls";
        },
      };

      const snapshot = snapshotToolExecution({ input }, "bash", "call-1");

      expect(snapshot?.input).toStrictEqual(UNAVAILABLE);
      expect(invoked).toBe(false);
    });

    it.each([
      ["Object.prototype", Object.prototype, { command: "ls" }],
      ["Array.prototype", Array.prototype, { args: ["ls"] }],
    ])(
      "is unavailable when %s carries a toJSON",
      (_label, prototype, input) => {
        Object.defineProperty(prototype, "toJSON", {
          value: () => "replaced",
          configurable: true,
        });
        try {
          expect(
            snapshotToolExecution({ input }, "bash", "call-1")?.input,
          ).toStrictEqual(UNAVAILABLE);
        } finally {
          Reflect.deleteProperty(prototype, "toJSON");
        }
      },
    );

    it("is unavailable when the input holds a non-enumerable property", () => {
      const input = {};
      Object.defineProperty(input, "hidden", { value: 1, enumerable: false });

      expect(
        snapshotToolExecution({ input }, "bash", "call-1")?.input,
      ).toStrictEqual(UNAVAILABLE);
    });

    it("is unavailable when the input is cyclic", () => {
      const input: Record<string, unknown> = {};
      input.self = input;

      expect(
        snapshotToolExecution({ input }, "bash", "call-1")?.input,
      ).toStrictEqual(UNAVAILABLE);
    });

    it("keeps a value shared by two siblings, which is not a cycle", () => {
      const shared = { a: 1 };

      const snapshot = snapshotToolExecution(
        { input: { left: shared, right: shared } },
        "bash",
        "call-1",
      );

      expect(snapshot?.input).toStrictEqual({
        status: "available",
        payload: '{"left":{"a":1},"right":{"a":1}}',
      });
    });

    it("is unavailable when the input is a proxy", () => {
      const input = new Proxy({ command: "ls" }, {});

      expect(
        snapshotToolExecution({ input }, "bash", "call-1")?.input,
      ).toStrictEqual(UNAVAILABLE);
    });

    it("is unavailable, without throwing, when the input is too deep to walk", () => {
      let input: Record<string, unknown> = {};
      for (let depth = 0; depth < 200_000; depth++) {
        input = { next: input };
      }

      expect(
        snapshotToolExecution({ input }, "bash", "call-1")?.input,
      ).toStrictEqual(UNAVAILABLE);
    });
  });

  describe("an event that cannot be read", () => {
    it("leaves parent and input unavailable for a proxied event", () => {
      const event = new Proxy({ input: { command: "ls" } }, {});

      expect(snapshotToolExecution(event, "bash", "call-1")).toStrictEqual({
        toolName: "bash",
        executionId: "call-1",
        parent: { status: "unavailable" },
        input: UNAVAILABLE,
      });
    });
  });
});
