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
