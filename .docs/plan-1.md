# DLQ System Implementation Plan

## Architecture Overview

```
┌─────────────────┐     ┌──────────────────┐     ┌─────────────────┐
│  External Apps  │────▶│  Publisher API   │────▶│ Cloudflare Queue│
└─────────────────┘     │ (chanfana)       │     │ (with DLQ)      │
                        │ - POST /messages │     └────────┬────────┘
                        │   /topic         │              │
                        │ - POST /messages │              ▼
                        │   /queue         │     ┌─────────────────┐
                        │ - GET /dlq       │     │ Consumer Worker │
                        │ - POST /dlq/:id/ │     │ (Hono + Queue)  │
                        │   replay         │     │                 │
                        └──────────────────┘     │ - Receive msg   │
                                                 │ - Send to Azure │
                                                 │ - Store failures│
                                                 └────────┬────────┘
                                                          │
                                                 ┌────────▼────────┐
                                                 │  Azure Service  │
                                                 │  Bus (Topic or  │
                                                 │  Queue)         │
                                                 └─────────────────┘
```

## Design Decisions

| Aspect | Decision | Rationale |
|--------|----------|-----------|
| **Queue** | Cloudflare Queue with DLQ binding | Native scaling, built-in retry logic |
| **Consumer** | Queue Consumer (event-driven) | Efficient, auto-scales with queue depth |
| **Retries** | 3 attempts with exponential backoff | Balance between reliability and latency |
| **DLQ Storage** | KV namespace with 30-day TTL | Persistent storage for failed messages with automatic cleanup |
| **Azure SB** | SDK-based with Topic + Queue support | Flexibility for different integration patterns |
| **Confirmation** | Wait for Azure SB acknowledgment | Guarantees message delivery |

---

## File-by-File Implementation

### 1. Publisher Configuration

#### `publisher/wrangler.jsonc`

```jsonc
{
	"$schema": "node_modules/wrangler/config-schema.json",
	"name": "publisher",
	"main": "src/index.ts",
	"compatibility_date": "2025-09-27",
	"observability": {
		"enabled": true
	},
	"compatibility_flags": [
		"nodejs_compat"
	],
	"queues": {
		"producers": [
			{
				"binding": "MESSAGE_QUEUE",
				"queue": "message-queue"
			}
		]
	},
	"kv_namespaces": [
		{
			"binding": "DLQ_KV",
			"id": "<your-kv-namespace-id>"
		}
	],
	"vars": {
		"MAX_RETRIES": "3"
	}
}
```

---

### 2. Publisher Types

#### `publisher/src/types.ts`

```typescript
import { DateTime, Str } from "chanfana";
import type { Context } from "hono";
import { z } from "zod";

export type AppContext = Context<{ Bindings: Env }>;

// Generic message blob with metadata
export const MessageSchema = z.object({
	messageId: Str({ description: "Unique message identifier (UUID)" }),
	payload: z.any().describe("Generic message payload/blob"),
	metadata: z.object({
		entityType: z.enum(["topic", "queue"]).describe("Azure SB target type"),
		entityName: Str({ description: "Azure SB topic or queue name" }),
		correlationId: Str({ required: false }),
		timestamp: DateTime(),
	}).optional(),
});

export const EnqueueResponse = z.object({
	success: z.boolean(),
	messageId: Str(),
	status: Str({ example: "enqueued" }),
});

export const DLQMessage = MessageSchema.extend({
	error: Str({ description: "Error message from last attempt" }),
	retryCount: z.number().int(),
	failedAt: DateTime(),
});
```

---

### 3. Publisher Endpoints

#### `publisher/src/endpoints/messageEnqueueTopic.ts`

```typescript
import { Bool, OpenAPIRoute, Str } from "chanfana";
import { z } from "zod";
import { type AppContext, EnqueueResponse } from "../types";

export class MessageEnqueueTopic extends OpenAPIRoute {
	schema = {
		tags: ["Messages"],
		summary: "Enqueue message to Azure Service Bus Topic",
		request: {
			body: {
				content: {
					"application/json": {
						schema: z.object({
							payload: z.any().describe("Message payload"),
							metadata: z.object({
								entityName: Str({ description: "Topic name" }),
								correlationId: Str({ required: false }),
							}),
						}),
					},
				},
			},
		},
		responses: {
			"200": {
				description: "Message enqueued successfully",
				content: {
					"application/json": {
						schema: z.object({
							success: Bool(),
							result: EnqueueResponse,
						}),
					},
				},
			},
		},
	};

	async handle(c: AppContext) {
		const data = await this.getValidatedData<typeof this.schema>();
		const { payload, metadata } = data.body;
		
		const messageId = crypto.randomUUID();
		
		const message = {
			messageId,
			payload,
			metadata: {
				entityType: "topic" as const,
				entityName: metadata.entityName,
				correlationId: metadata.correlationId,
				timestamp: new Date().toISOString(),
			},
		};

		await c.env.MESSAGE_QUEUE.send(message);

		return {
			success: true,
			result: {
				success: true,
				messageId,
				status: "enqueued",
			},
		};
	}
}
```

#### `publisher/src/endpoints/messageEnqueueQueue.ts`

```typescript
import { Bool, OpenAPIRoute, Str } from "chanfana";
import { z } from "zod";
import { type AppContext } from "../types";

export class MessageEnqueueQueue extends OpenAPIRoute {
	schema = {
		tags: ["Messages"],
		summary: "Enqueue message to Azure Service Bus Queue",
		request: {
			body: {
				content: {
					"application/json": {
						schema: z.object({
							payload: z.any().describe("Message payload"),
							metadata: z.object({
								entityName: Str({ description: "Queue name" }),
								correlationId: Str({ required: false }),
							}),
						}),
					},
				},
			},
		},
		responses: {
			"200": {
				description: "Message enqueued successfully",
				content: {
					"application/json": {
						schema: z.object({
							success: Bool(),
							result: z.object({
								success: Bool(),
								messageId: Str(),
								status: Str(),
							}),
						}),
					},
				},
			},
		},
	};

	async handle(c: AppContext) {
		const data = await this.getValidatedData<typeof this.schema>();
		const { payload, metadata } = data.body;
		
		const messageId = crypto.randomUUID();
		
		const message = {
			messageId,
			payload,
			metadata: {
				entityType: "queue" as const,
				entityName: metadata.entityName,
				correlationId: metadata.correlationId,
				timestamp: new Date().toISOString(),
			},
		};

		await c.env.MESSAGE_QUEUE.send(message);

		return {
			success: true,
			result: {
				success: true,
				messageId,
				status: "enqueued",
			},
		};
	}
}
```

---

### 4. DLQ Management Endpoints

#### `publisher/src/endpoints/dlqList.ts`

```typescript
import { Bool, OpenAPIRoute, Str } from "chanfana";
import { z } from "zod";
import { type AppContext, DLQMessage } from "../types";

export class DLQList extends OpenAPIRoute {
	schema = {
		tags: ["DLQ"],
		summary: "List messages in Dead Letter Queue",
		responses: {
			"200": {
				description: "List of DLQ messages",
				content: {
					"application/json": {
						schema: z.object({
							success: Bool(),
							messages: z.array(DLQMessage),
						}),
					},
				},
			},
		},
	};

	async handle(c: AppContext) {
		const list = await c.env.DLQ_KV.list({ prefix: "dlq:" });
		const messages = [];

		for (const key of list.keys) {
			const message = await c.env.DLQ_KV.get(key.name, "json");
			if (message) {
				messages.push(message);
			}
		}

		return {
			success: true,
			messages,
		};
	}
}
```

#### `publisher/src/endpoints/dlqReplay.ts`

```typescript
import { Bool, OpenAPIRoute, Str } from "chanfana";
import { z } from "zod";
import { type AppContext } from "../types";

export class DLQReplay extends OpenAPIRoute {
	schema = {
		tags: ["DLQ"],
		summary: "Replay a message from DLQ back to queue",
		request: {
			params: z.object({
				messageId: Str({ description: "Message ID to replay" }),
			}),
		},
		responses: {
			"200": {
				description: "Message replayed successfully",
				content: {
					"application/json": {
						schema: z.object({
							success: Bool(),
							message: Str(),
						}),
					},
				},
			},
			"404": {
				description: "Message not found in DLQ",
				content: {
					"application/json": {
						schema: z.object({
							success: Bool(),
							error: Str(),
						}),
					},
				},
			},
		},
	};

	async handle(c: AppContext) {
		const data = await this.getValidatedData<typeof this.schema>();
		const { messageId } = data.params;

		const dlqKey = `dlq:${messageId}`;
		const message = await c.env.DLQ_KV.get(dlqKey, "json");

		if (!message) {
			return Response.json(
				{ success: false, error: "Message not found in DLQ" },
				{ status: 404 }
			);
		}

		await c.env.MESSAGE_QUEUE.send({
			messageId: message.messageId,
			payload: message.payload,
			metadata: message.metadata,
		});

		await c.env.DLQ_KV.delete(dlqKey);

		return {
			success: true,
			message: `Message ${messageId} replayed successfully`,
		};
	}
}
```

#### `publisher/src/endpoints/dlqDelete.ts`

```typescript
import { Bool, OpenAPIRoute, Str } from "chanfana";
import { z } from "zod";
import { type AppContext } from "../types";

export class DLQDelete extends OpenAPIRoute {
	schema = {
		tags: ["DLQ"],
		summary: "Delete a message from DLQ",
		request: {
			params: z.object({
				messageId: Str({ description: "Message ID to delete" }),
			}),
		},
		responses: {
			"200": {
				description: "Message deleted successfully",
				content: {
					"application/json": {
						schema: z.object({
							success: Bool(),
							message: Str(),
						}),
					},
				},
			},
			"404": {
				description: "Message not found in DLQ",
				content: {
					"application/json": {
						schema: z.object({
							success: Bool(),
							error: Str(),
						}),
					},
				},
			},
		},
	};

	async handle(c: AppContext) {
		const data = await this.getValidatedData<typeof this.schema>();
		const { messageId } = data.params;

		const dlqKey = `dlq:${messageId}`;
		const exists = await c.env.DLQ_KV.get(dlqKey);

		if (!exists) {
			return Response.json(
				{ success: false, error: "Message not found in DLQ" },
				{ status: 404 }
			);
		}

		await c.env.DLQ_KV.delete(dlqKey);

		return {
			success: true,
			message: `Message ${messageId} deleted from DLQ`,
		};
	}
}
```

---

### 5. Updated Publisher Main

#### `publisher/src/index.ts`

```typescript
import { fromHono } from "chanfana";
import { Hono } from "hono";
import { DLQDelete } from "./endpoints/dlqDelete";
import { DLQList } from "./endpoints/dlqList";
import { DLQReplay } from "./endpoints/dlqReplay";
import { MessageEnqueueQueue } from "./endpoints/messageEnqueueQueue";
import { MessageEnqueueTopic } from "./endpoints/messageEnqueueTopic";

const app = new Hono<{ Bindings: Env }>();
const openapi = fromHono(app, { docs_url: "/" });

// Message endpoints
openapi.post("/api/messages/topic", MessageEnqueueTopic);
openapi.post("/api/messages/queue", MessageEnqueueQueue);

// DLQ management endpoints
openapi.get("/api/dlq", DLQList);
openapi.post("/api/dlq/:messageId/replay", DLQReplay);
openapi.delete("/api/dlq/:messageId", DLQDelete);

export default app;
```

---

### 6. Consumer Configuration

#### `consumer/package.json`

```json
{
	"name": "consumer",
	"type": "module",
	"scripts": {
		"dev": "wrangler dev",
		"deploy": "wrangler deploy --minify",
		"cf-typegen": "wrangler types --env-interface CloudflareBindings"
	},
	"dependencies": {
		"hono": "^4.12.8",
		"@azure/service-bus": "^7.9.5"
	},
	"devDependencies": {
		"@types/node": "22.13.0",
		"wrangler": "^4.76.0"
	}
}
```

#### `consumer/wrangler.jsonc`

```jsonc
{
	"$schema": "node_modules/wrangler/config-schema.json",
	"name": "consumer",
	"main": "src/index.ts",
	"compatibility_date": "2025-09-27",
	"observability": {
		"enabled": true
	},
	"compatibility_flags": [
		"nodejs_compat"
	],
	"queues": {
		"consumers": [
			{
				"queue": "message-queue",
				"max_batch_size": 10,
				"max_retries": 3,
				"dead_letter_queue": "message-queue-dlq"
			}
		]
	},
	"kv_namespaces": [
		{
			"binding": "DLQ_KV",
			"id": "<your-kv-namespace-id>"
		}
	],
	"vars": {
		"AZURE_SERVICE_BUS_CONNECTION_STRING": "<your-connection-string>",
		"AZURE_SERVICE_BUS_NAMESPACE": "<your-namespace>"
	}
}
```

---

### 7. Consumer Implementation

#### `consumer/src/azureServiceBus.ts`

```typescript
import { ServiceBusClient } from "@azure/service-bus";

interface MessagePayload {
	messageId: string;
	payload: any;
	metadata?: {
		entityType: "topic" | "queue";
		entityName: string;
		correlationId?: string;
		timestamp?: string;
	};
}

export class AzureServiceBusClient {
	private client: ServiceBusClient;

	constructor(connectionString: string) {
		this.client = new ServiceBusClient(connectionString);
	}

	async sendMessage(message: MessagePayload): Promise<void> {
		const { entityType, entityName } = message.metadata || {};
		
		if (!entityType || !entityName) {
			throw new Error("Missing entityType or entityName in message metadata");
		}

		const sender = this.client.createSender(entityName);
		
		try {
			const sbMessage = {
				body: message.payload,
				messageId: message.messageId,
				correlationId: message.metadata?.correlationId,
				applicationProperties: {
					originalTimestamp: message.metadata?.timestamp,
					entityType,
					entityName,
				},
			};

			await sender.sendMessages(sbMessage);
		} finally {
			await sender.close();
		}
	}

	async close(): Promise<void> {
		await this.client.close();
	}
}
```

#### `consumer/src/queueConsumer.ts`

```typescript
import type { MessageBatch } from "@cloudflare/workers-types";
import { AzureServiceBusClient } from "./azureServiceBus";

interface MessagePayload {
	messageId: string;
	payload: any;
	metadata?: {
		entityType: "topic" | "queue";
		entityName: string;
		correlationId?: string;
		timestamp?: string;
	};
}

export interface QueueBindings {
	AZURE_SERVICE_BUS_CONNECTION_STRING: string;
	DLQ_KV: KVNamespace;
}

export async function handleQueueBatch(
	batch: MessageBatch<MessagePayload>,
	env: QueueBindings
): Promise<void> {
	const sbClient = new AzureServiceBusClient(env.AZURE_SERVICE_BUS_CONNECTION_STRING);
	
	for (const message of batch.messages) {
		try {
			// Send to Azure Service Bus (waits for confirmation)
			await sbClient.sendMessage(message.body);
			
			// Acknowledge successful processing
			message.ack();
		} catch (error) {
			console.error(`Failed to process message ${message.id}:`, error);
			
			// Store in KV for visibility (before retry exhaustion)
			await storeInDLQ(env.DLQ_KV, message.body, error, message.attempts);
			
			// Retry will happen automatically (up to max_retries)
			// If this was the last attempt, message goes to dead_letter_queue
			message.retry();
		}
	}
	
	await sbClient.close();
}

async function storeInDLQ(
	kv: KVNamespace,
	message: MessagePayload,
	error: unknown,
	retryCount: number
): Promise<void> {
	const dlqEntry = {
		...message,
		error: error instanceof Error ? error.message : String(error),
		retryCount,
		failedAt: new Date().toISOString(),
	};

	await kv.put(`dlq:${message.messageId}`, JSON.stringify(dlqEntry), {
		expirationTtl: 30 * 24 * 60 * 60, // 30 days
	});
}
```

#### `consumer/src/index.ts`

```typescript
import { Hono } from "hono";
import { handleQueueBatch } from "./queueConsumer";

const app = new Hono<{ Bindings: CloudflareBindings }>();

app.get("/health", (c) => {
	return c.json({ status: "healthy", timestamp: new Date().toISOString() });
});

export default app;
export { handleQueueBatch };
```

---

## Deployment Steps

### 1. Create KV namespace

```bash
npx wrangler kv:namespace create DLQ_KV
# Copy the ID to both wrangler.jsonc files
```

### 2. Create Queue

```bash
npx wrangler queue create message-queue
```

### 3. Deploy Publisher

```bash
cd publisher
pnpm install
pnpm run deploy
```

### 4. Deploy Consumer

```bash
cd consumer
pnpm install
pnpm run deploy
```

---

## API Usage Examples

### Enqueue to Topic

```bash
curl -X POST https://publisher.your-subdomain.workers.dev/api/messages/topic \
  -H "Content-Type: application/json" \
  -d '{
    "payload": { "orderId": "12345", "status": "completed" },
    "metadata": {
      "entityName": "orders-topic",
      "correlationId": "corr-123"
    }
  }'
```

### Enqueue to Queue

```bash
curl -X POST https://publisher.your-subdomain.workers.dev/api/messages/queue \
  -H "Content-Type: application/json" \
  -d '{
    "payload": { "userId": "67890", "action": "signup" },
    "metadata": {
      "entityName": "user-actions-queue"
    }
  }'
```

### List DLQ

```bash
curl https://publisher.your-subdomain.workers.dev/api/dlq
```

### Replay Message

```bash
curl -X POST https://publisher.your-subdomain.workers.dev/api/dlq/550e8400-e29b-41d4-a716-446655440000/replay
```

### Health Check

```bash
curl https://consumer.your-subdomain.workers.dev/health
```

---

## Monitoring & Observability

- Cloudflare Queue metrics: depth, processing rate, retry counts
- Consumer Worker logs: message processing, Azure SB errors
- KV storage: DLQ message count, oldest failure
- Azure Service Bus: incoming message metrics

---

## Future Enhancements

- Add authentication to publisher endpoints (API keys/JWT)
- Add message priority support
- Add batch enqueue endpoint
- Add message filtering/transformations
- Add metrics endpoint for monitoring
- Add webhook notifications for DLQ events
