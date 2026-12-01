ANALYTICAL RIGOR: Trace real caller chains within the declared scope. Check state transitions before and after mutations, error and cancellation paths, concurrent operations, and cross-file contracts or permissions.

Report defects reachable through realistic caller or external-input paths within the declared scope and trust boundaries. Cite the trigger and its impact.

Validate external boundaries (CLI, network, config, storage, untrusted input) once. Where internal callers and types already guarantee the invariant, do NOT flag missing defensive guards, redundant nil/type checks, silent fallbacks, or hypothetical malformed inputs. Omit speculative abstractions and extra dependencies. Report genuine boundary tradeoffs as non-blocking engineering_tradeoff or optional_polish.

On a resumed review, concentrate on unresolved blockers and regressions in the changed code. Leave settled design choices and unchanged internal guards alone.
