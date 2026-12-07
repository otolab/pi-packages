---
issue_title: "Carry the tool execution and its whole input on the non-TUI permission select (agents-ensemble #1065)"
---

# Permission input frame on the non-TUI select

This plan tracks [agents-ensemble#1065], an issue of the otolab fork's consumer rather than of this repository, so its number is not this repository's issue number.

## Goal

A frontend that relays the decision `select` (pi-acp) needs to know which tool execution an ask is about, which execution issued it, and the tool input before any display budget.
The display text cannot carry that: it is bounded, and two parallel calls of one tool render alike.

pi-acp `0.0.35-otolab.3` already reads a v2 frame from the end of the select title and moves it to the `org.agents-ensemble.permission-input` `_meta` namespace.
This change is the sender.

## Scope

In scope:

1. Fix a `ToolExecutionSnapshot` once per `tool_call` event in the handler.
2. Thread it through `ToolCallContext`, `GateRunner.run`, and `PromptPermissionDetails.execution`.
3. Build the frame in `LocalUserAuthorizer` under each ask's own request id, and append it to the first decision `select` title only.

Out of scope, each for its own follow-up:

1. A forwarded ask: the forwarding wire would need a new field, so the serving node's select carries no frame.
2. The `/skill:` input gate, which has no tool execution.
3. Integration against a real Pi, pi-acp, and the conductor, and packaging.

## Design decisions

- The snapshot reads own data descriptors only and never throws, so a malformed event field becomes `unavailable` and cannot change the permission decision.
- The input is kept whole: a frame exists to carry what the display budget drops, so no bound is applied.
  The cost is that anything rendering the select title sees every input field; `docs/configuration.md` states it.
- `PromptPermissionDetails` is public, so an `Authorizer` link now also sees the snapshot; a link is already operator-named, the consent route `docs/cross-extension-api.md` describes for an ask's evidence.
- The parent is read from `parentToolCallId` only, never from the shape of the id.

## Verification

- Unit tests for the snapshot, the frame (checked against a transcription of the receiver's parser), the dialog, the authorizer, the runner, and the handler.
- Mutation probing of the new code: every wiring and frame mutation is caught.
  Two snapshot guards survive as redundant defences: the `"value" in descriptor` test inside the walk (an accessor's `undefined` value is rejected anyway) and the explicit cycle check (without it, the walk overflows the stack and the catch answers `unavailable` too).

[agents-ensemble#1065]: https://github.com/otolab/agents-ensemble/issues/1065
