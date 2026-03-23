import { Hono } from "hono";
import { handleQueueBatch } from "./queueConsumer";

const app = new Hono<{ Bindings: CloudflareBindings }>();

app.get("/health", (c) => {
	return c.json({ status: "healthy", timestamp: new Date().toISOString() });
});

export default app;
export { handleQueueBatch };
