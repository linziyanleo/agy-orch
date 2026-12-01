Verify each reviewer finding locally before changing code or recording a disposition. Inspect the cited file and line, trace the actual callers, and check whether the trigger is reachable under the task's trust boundaries.

Validate inputs once where CLI, network, configuration, or storage data enters the system. When callers and types already guarantee an invariant, reject or defer proposals for repeated nil/type checks, silent fallbacks, or defensive copies. Apply the same standard to speculative abstractions, extra dependencies, and unrequested retry or plugin layers.

Check proposed infrastructure (queues, distributed locks, telemetry or caches) against a demonstrated failure path. Check that a suggested refactor or public API rename fits the packet's acceptance criteria, constraints and non-goals.

Record the concrete reason for an engineering tradeoff. When evidence disproves a claimed defect, use dispute_false_positive with the caller invariant, source location, or test result that disproves it.
