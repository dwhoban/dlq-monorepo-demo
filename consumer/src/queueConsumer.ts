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
			await sbClient.sendMessage(message.body);
			message.ack();
		} catch (error) {
			console.error(`Failed to process message ${message.id}:`, error);
			await storeInDLQ(env.DLQ_KV, message.body, error, message.attempts);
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
		expirationTtl: 30 * 24 * 60 * 60,
	});
}
