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
