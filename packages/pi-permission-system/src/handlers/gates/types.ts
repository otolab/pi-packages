import type { ToolExecutionSnapshot } from "#src/tool-input/tool-execution-snapshot";

/** Outcome of a single permission gate evaluation. */
export type GateOutcome =
  | { action: "allow" }
  | { action: "block"; reason: string };

/** Pre-validated context shared across all gates. */
export interface ToolCallContext {
  toolName: string;
  agentName: string | null;
  input: unknown;
  toolCallId: string;
  /**
   * The execution this call is and its input before any display bound, fixed
   * once when the handler received the event. Absent when the call has no
   * execution id. Every gate this call raises carries the same snapshot.
   */
  execution?: ToolExecutionSnapshot;
  cwd: string;
}
