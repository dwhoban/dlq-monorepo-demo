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
