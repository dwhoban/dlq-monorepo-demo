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
