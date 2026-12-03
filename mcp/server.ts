import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema, type Tool } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { zodToJsonSchema } from "zod-to-json-schema";
import { openStore, screen, type Context } from "../context-engine/store.js";
import { createCatalogTools } from "../context-engine/catalog.js";
import { nodeTools } from "../context-engine/nodes.js";
import { taskTools } from "../context-engine/tasks.js";
import { resolverTools } from "../context-engine/resolver.js";

interface Operation {
  description: string;
  schema: z.ZodTypeAny;
  // Each operation's schema validates the payload before its typed handler runs.
  run(ctx: Context, input: any): unknown;
}

const server = new Server({name:"cortex-context-engine", version:"0.1.0"}, {capabilities:{tools:{}}});
process.umask(0o077);
const ctx = openStore(process.env);
const catalogTools = createCatalogTools(ctx.catalog, process.env.CORTEX_CATALOG_STEWARD === "1");
const operations = new Map<string, Operation>(Object.entries({...taskTools,...nodeTools,...resolverTools,...catalogTools}));

server.setRequestHandler(ListToolsRequestSchema, () => ({
  tools: Array.from(operations, ([name, op]): Tool => ({
    name, description: op.description,
    inputSchema: zodToJsonSchema(op.schema, { $refStrategy:"none" }) as Tool["inputSchema"]
  }))
}));

server.setRequestHandler(CallToolRequestSchema, request => {
  const {name, arguments: args = {}} = request.params;
  const op = operations.get(name);
  try {
    if (!op) throw new Error("Unknown Cortex tool");
    screen(args);
    const parsed = op.schema.safeParse(args);
    if (!parsed.success) throw new Error("Invalid arguments: " + parsed.error.issues.map(i => i.path.join(".") + " (" + i.code + ")").join(", "));
    const read = name === "context_resolve" || name.includes("history") || name.includes("inspect");
    return ctx.transaction(!read, () => {
      const at = new Date().toISOString();
      const transaction = {...ctx, now: () => at};
      const result = op.run(transaction, parsed.data);
      const text = JSON.stringify(result);
      return { content:[{type:"text" as const,text}], structuredContent: {result} };
    });
  } catch (error) {
    const text = error instanceof Error ? error.message : "Context operation failed";
    return {isError:true,content:[{type:"text" as const,text}]};
  }
});
server.onclose = () => ctx.close();
await server.connect(new StdioServerTransport());
