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
