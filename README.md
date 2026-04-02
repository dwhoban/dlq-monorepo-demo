# DLQ Monorepo Demo

A Cloudflare Workers-based Dead Letter Queue (DLQ) system built as a pnpm monorepo. This project demonstrates a message processing pipeline with automatic failure handling, DLQ management, and message replay capabilities.

## Architecture

The system consists of two Cloudflare Workers that work together to provide reliable message delivery to Azure Service Bus with dead letter queue management:

```
┌─────────────┐     ┌─────────────────┐     ┌──────────────┐     ┌─────────────────┐
│   Client    │────▶│    Publisher    │────▶│  CF Queue    │────▶│    Consumer     │
│             │     │  (OpenAPI API)  │     │              │     │                 │
└─────────────┘     └─────────────────┘     └──────────────┘     └────────┬────────┘
                                                                          │
                                                                          ▼
                                                                 ┌─────────────────┐
                                                                 │ Azure Service   │
                                                                 │     Bus         │
                                                                 └─────────────────┘
```

### Flow

1. **Publisher** receives messages via REST API (`/api/messages/queue` or `/api/messages/topic`)
2. Messages are sent to a Cloudflare Queue for asynchronous processing
3. **Consumer** processes messages from the queue and forwards them to Azure Service Bus
4. If processing fails, messages are stored in a **DLQ (KV namespace)** for later inspection and replay

## Packages

### `publisher/`

An OpenAPI 3.1 compliant REST API built with [chanfana](https://chanfana.pages.dev/) and [Hono](https://hono.dev/).

**Key Features:**
- Message enqueueing to topics or queues
- DLQ management (list, view, delete, replay failed messages)
- Auto-generated Swagger UI at `/`

**API Endpoints:**
| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/messages/topic` | Enqueue message to Azure Service Bus Topic |
| POST | `/api/messages/queue` | Enqueue message to Azure Service Bus Queue |
| GET | `/api/dlq` | List all messages in DLQ |
| POST | `/api/dlq/:messageId/replay` | Replay a message from DLQ |
| DELETE | `/api/dlq/:messageId` | Delete a message from DLQ |

**Dependencies:**
- `chanfana` - OpenAPI 3.1 schema generation
- `hono` - Web framework
- `zod` - Schema validation

### `consumer/`

A Cloudflare Queue consumer that processes messages and forwards them to Azure Service Bus.

**Key Features:**
- Consumes messages from Cloudflare Queue
- Forwards messages to Azure Service Bus (topics or queues)
- Automatic DLQ storage on failure with retry count and error details
- 30-day TTL for DLQ entries

**Dependencies:**
- `hono` - Web framework
- `@azure/service-bus` - Azure Service Bus client

## Prerequisites

- [Node.js](https://nodejs.org/) 18+
- [pnpm](https://pnpm.io/) 10+
- Cloudflare account with Workers enabled
- Azure Service Bus instance

## Setup

1. Clone the repository:
   ```bash
   git clone <repo-url>
   cd dlq-monorepo-demo
   ```

2. Install dependencies:
   ```bash
   pnpm install
   ```

3. Configure environment variables:

   **Publisher** (`publisher/.dev.vars` or Cloudflare dashboard):
   ```
   AZURE_SERVICE_BUS_CONNECTION_STRING=your-connection-string
   ```

   **Consumer** (`consumer/.dev.vars` or Cloudflare dashboard):
   ```
   AZURE_SERVICE_BUS_CONNECTION_STRING=your-connection-string
   ```

4. Set up Cloudflare bindings (via `wrangler.jsonc` in each package):
   - **Publisher:** `MESSAGE_QUEUE` (queue binding), `DLQ_KV` (KV namespace)
   - **Consumer:** `MESSAGE_QUEUE` (queue consumer), `DLQ_KV` (KV namespace), `AZURE_SERVICE_BUS_CONNECTION_STRING` (secret)

## Development

### Run Publisher Locally

```bash
pnpm --filter publisher dev
```

Access the Swagger UI at `http://localhost:8787/`

### Run Consumer Locally

```bash
pnpm --filter consumer dev
```

### Generate TypeScript Types

After changing `wrangler.jsonc` bindings:

```bash
pnpm --filter publisher cf-typegen
pnpm --filter consumer cf-typegen
```

## Deployment

Deploy both workers to Cloudflare:

```bash
pnpm --filter publisher deploy
pnpm --filter consumer deploy
```

## Project Structure

```
.
├── publisher/                 # OpenAPI REST API
│   ├── src/
│   │   ├── index.ts          # Hono app and route registration
│   │   ├── types.ts          # Shared types and schemas
│   │   └── endpoints/        # API endpoint implementations
│   │       ├── messageEnqueueQueue.ts
│   │       ├── messageEnqueueTopic.ts
│   │       ├── dlqList.ts
│   │       ├── dlqReplay.ts
│   │       └── dlqDelete.ts
│   ├── wrangler.jsonc
│   └── package.json
│
├── consumer/                  # Queue consumer Worker
│   ├── src/
│   │   ├── index.ts          # Hono app entry
│   │   ├── queueConsumer.ts  # Queue batch handler
│   │   └── azureServiceBus.ts # Azure SB client wrapper
│   ├── wrangler.jsonc
│   └── package.json
│
├── package.json              # Root monorepo configuration
└── pnpm-workspace.yaml       # pnpm workspace config
```

## Message Format

### Enqueue Request

```json
{
  "payload": { "any": "data" },
  "metadata": {
    "entityName": "my-queue-or-topic",
    "correlationId": "optional-id"
  }
}
```

### DLQ Entry

```json
{
  "messageId": "uuid",
  "payload": { "any": "data" },
  "metadata": {
    "entityType": "queue|topic",
    "entityName": "my-queue",
    "correlationId": "optional",
    "timestamp": "2024-01-01T00:00:00Z"
  },
  "error": "Error message from last attempt",
  "retryCount": 3,
  "failedAt": "2024-01-01T00:00:00Z"
}
```

## Technology Stack

| Component | Technology |
|-----------|------------|
| Runtime | Cloudflare Workers |
| Framework | Hono |
| API Spec | OpenAPI 3.1 (chanfana) |
| Validation | Zod |
| Queue | Cloudflare Queues |
| Storage | Cloudflare KV |
| External | Azure Service Bus |
| Package Manager | pnpm |

## License

ISC
