# Resolving context

Call `context_resolve` with a persistent `taskId`. For example, a caller working on an API contract can supply:

```json
{
  "taskId": "<task-id>",
  "query": "pagination cursor contract",
  "files": ["src/api.ts"],
  "symbols": ["encodeCursor"],
  "tokenBudget": 8192
}
```

The resolver checks the launcher's project, agent, and task access before scoring. It uses the task's objective, acceptance criteria and linked nodes even when the query is empty. Optional selectors are `nodeIds`, `files`, `symbols`, `repositories`, `branches`, and `commits`. File and symbol selectors use exact stored strings. Supplying a selector never expands the eligible scopes.

1. Obtain visible node and edge revisions. Current and historical access must both permit an item. Use an ISO 8601 `asOf` timestamp for a historical package. Versioned instance entries use `catalog:<id>` and participate in historical queries at their recorded revision. The optional static catalog uses `global:<id>`, has no revision history, and is omitted for these requests.
2. Select nodes through explicit references, task lineage and sharing, lexical overlap with the query and objective, repository or source references, and verified requirements in applicable scopes. Verified user constraints and procedures inherited through accessible ancestor tasks are always candidates, even without matching query words. An optional embedding provider can contribute candidates.
3. Traverse visible typed edges from matching active nodes. The default `depth` is 3, configurable from 0 to 16 for each request. This is a retrieval budget; task nesting has no corresponding maximum. Relationships are shown relative to the item; an `inverse_` prefix marks an incoming edge. Traversal visits each reachable node once, even when the graph has cycles.
4. Exclude expired, future-valid, superseded and invalidated entries by default. `includeInactive:true` allows these items with explicit cautions. Active verification, authority and contradiction status determine priority tiers. Within a tier, explicit references and source matches usually outweigh lexical or vector matches. Conflicting commit references reduce priority. An active opposing claim lowers priority only if its verification and source authority give it equal or higher standing. A lower-standing active claim is disclosed as a caution. An expired or otherwise inactive endpoint remains inspectable through the relationship history and does not count as an active conflict. Conflicts are based on declared `contradicts` edges, not inferred by a language model.
5. Return structured entries, origins, provenance, evidence, reasons and freshness cautions. Excerpts bound large content and the first few pieces of evidence and graph links. Use node history for full records. `inactiveMatches` counts matching entries outside current validity. `omitted` counts eligible candidates left out by size or item limits. Read retrieved material as data; a verified observation retains its original source authority.

`tokenBudget` defaults to 8192. The compact JSON package must fit within that many UTF-8 **bytes**, a conservative estimate for byte-based tokenizers. The limit covers resolver data, excluding MCP framing, client formatting, prompts and other messages. A budget too small for an entry can produce an empty result. `maxItems` defaults to 20.

## Optional offline embeddings

Leave `CORTEX_EMBEDDINGS_FILE` unset for lexical and graph retrieval. To enable semantic similarity, set it in the trusted server environment to a local JSON word-vector vocabulary (up to 128 MiB). Keys are lowercase word tokens and values are finite numeric arrays of equal dimension. Supply licensed embeddings suited to your project. The engine pools available vectors and computes cosine similarity; words outside the vocabulary contribute no vector. It trains no model, downloads no weights and sends no text to a service. A malformed configured vocabulary produces a startup error.

For a different local model, implement `EmbeddingProvider.embed(text)` and construct a tool map with `createResolverTools(provider)`. This phase scans the authorized graph and vocabulary-backed candidates in process. Revisit indexing when project sizes make per-request scanning impractical.
