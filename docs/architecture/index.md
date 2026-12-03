# Architecture decisions

| Decision | Rationale | Reconsider when |
| --- | --- | --- |
| [Baseline decision 0001](../../core/docs/architecture/0001-repository-memory.md) | Each repository owns its durable architectural decisions. Context nodes can cite those decisions. | Repository layout or instruction discovery changes. |
| [0002 — Separate context from orchestration](0002-context-service.md) | Independent stdio service with an explicit integration boundary. | A new transport, deployment boundary, or workload changes isolation or storage requirements. |

Software changes in Cortex can introduce additional records here. Cite source paths and verifiable evidence. Keep private operational knowledge in the authorized context store.
