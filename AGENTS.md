# AGENTS.md — DLQ Monorepo

This is a **pnpm monorepo** building a Dead Letter Queue (DLQ) system on Cloudflare Workers.

## Architecture

| Package | Framework | Purpose |
|---------|-----------|---------|
| `publisher/` | chanfana + hono + zod | OpenAPI 3.1 publishing/task API |
| `consumer/` | hono + static assets | Message consumer with HTML frontend |

Both Workers use `nodejs_compat` and `compatibility_date: 2025-09-27`.

---

## Cloudflare Workers

> **STOP**: Your knowledge of Cloudflare Workers APIs and limits may be outdated. Always retrieve current documentation before any Workers, KV, R2, D1, Durable Objects, Queues, Vectorize, AI, or Agents SDK task.

- Docs: https://developers.cloudflare.com/workers/
- MCP: `https://docs.mcp.cloudflare.com/mcp`
- Node.js compat: https://developers.cloudflare.com/workers/runtime-apis/nodejs/
- All errors: https://developers.cloudflare.com/workers/observability/errors/

For all limits and quotas, retrieve from the product's `/platform/limits/` page (e.g. `/workers/platform/limits`).

**Error 1102** (CPU/Memory exceeded): retrieve limits from `/workers/platform/limits/`.

Product API references and limits:
`/kv/` · `/r2/` · `/d1/` · `/durable-objects/` · `/queues/` · `/vectorize/` · `/workers-ai/` · `/agents/`

---

## Commands

### Monorepo (from root)

| Command | Purpose |
|---------|---------|
| `pnpm --filter publisher dev` | Run publisher locally |
| `pnpm --filter consumer dev` | Run consumer locally |
| `pnpm --filter publisher deploy` | Deploy publisher |
| `pnpm --filter consumer deploy` | Deploy consumer |
| `pnpm --filter publisher cf-typegen` | Regenerate publisher `worker-configuration.d.ts` |
| `pnpm --filter consumer cf-typegen` | Regenerate consumer `worker-configuration.d.ts` |

### Within a package

```bash
cd publisher   # or consumer
npx wrangler dev        # local dev server
npx wrangler deploy     # deploy to Cloudflare
npx wrangler types      # regenerate TypeScript bindings
```

Run `wrangler types` after changing any bindings in `wrangler.jsonc`.

### Testing

No test framework is configured. When adding tests, use **Vitest** with `@cloudflare/vitest-pool-workers`:

```bash
npx vitest run                              # all tests
npx vitest run src/endpoints/taskList.test.ts  # single file
npx vitest run -t "test name pattern"       # single test by name
```

See: https://developers.cloudflare.com/workers/testing/vitest-integration/

---

## Code Style

### TypeScript

- `strict: true` in both packages
- `moduleResolution: Bundler` — use bare specifiers for all imports
- `target: es2024` (publisher) / `ESNext` (consumer)
- `noImplicitAny: false` in publisher — explicit `any` not required but avoid where possible
- `strictNullChecks: false` in publisher — lenient, but be explicit in new code
- No `noEmit` bypass — types must be valid

### Imports

```typescript
// External packages first
import { OpenAPIRoute, Str, Bool, Num } from "chanfana";
import { z } from "zod";

// Internal modules after, type-only imports use `import type`
import type { Context } from "hono";
import { type AppContext, Task } from "../types";
```

- Use `import type` for type-only imports
- Import directly from source files — no barrel/index re-exports

### Naming Conventions

| Entity | Convention | Example |
|--------|-----------|---------|
| Classes | PascalCase | `TaskCreate`, `TaskFetch` |
| Variables/functions | camelCase | `taskSlug`, `isCompleted` |
| Types / zod schemas | PascalCase | `AppContext`, `Task` |
| File names | camelCase | `taskCreate.ts`, `taskList.ts` |
| Route path params | camelCase | `:taskSlug` |

---

## Publisher: chanfana Endpoint Pattern

Each endpoint is a **class extending `OpenAPIRoute`** in its own file under `src/endpoints/`.

```typescript
import { Bool, OpenAPIRoute, Str } from "chanfana";
import { z } from "zod";
import { type AppContext, Task } from "../types";

export class MyEndpoint extends OpenAPIRoute {
  schema = {
    tags: ["TagName"],
    summary: "Brief description",
    request: {
      params: z.object({ id: Str({ description: "Resource ID" }) }),
      // query: z.object({ page: Num({ default: 0 }) }),
      // body: { content: { "application/json": { schema: MySchema } } },
    },
    responses: {
      "200": {
        description: "Success",
        content: {
          "application/json": {
            schema: z.object({ success: Bool(), result: z.object({ task: Task }) }),
          },
        },
      },
      "404": {
        description: "Not found",
        content: { "application/json": { schema: z.object({ success: Bool(), error: Str() }) } },
      },
    },
  };

  async handle(c: AppContext) {
    const data = await this.getValidatedData<typeof this.schema>();
    const { id } = data.params;
    // ...
    return { success: true, result: { task: {} } };
  }
}
```

Register in `src/index.ts`:

```typescript
openapi.get("/api/resource/:id", MyEndpoint);
```

### chanfana Schema Helpers

Prefer chanfana helpers over raw zod primitives — they carry OpenAPI metadata:

| Use | Instead of |
|-----|-----------|
| `Str({ example: "foo", required: false })` | `z.string().optional()` |
| `Bool()` | `z.boolean()` |
| `Num({ default: 0 })` | `z.number()` |
| `DateTime()` | `z.string()` (ISO dates) |

Define shared schemas and types in `src/types.ts`. Export `AppContext` from there.

### Error Handling

Return error responses directly from `handle()`:

```typescript
if (!found) {
  return Response.json({ success: false, error: "Not found" }, { status: 404 });
}
```

Chanfana handles 422 validation errors automatically — no manual handling needed.

---

## Consumer: Plain Hono Pattern

Inline route handlers — no class pattern:

```typescript
app.get("/route", (c) => c.json({ message: "ok" }));
```

Static files are served from `./public/` via Cloudflare's Assets binding (`ASSETS`).

---

## wrangler.jsonc Conventions

- Always include `"$schema": "node_modules/wrangler/config-schema.json"`
- Leave disabled/optional config as **comments** — do not delete commented lines
- Always enable `"observability": { "enabled": true }`
- Always include `"nodejs_compat"` in `compatibility_flags`
