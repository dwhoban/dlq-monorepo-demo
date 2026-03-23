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
