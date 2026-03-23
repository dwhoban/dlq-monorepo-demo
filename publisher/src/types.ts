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
