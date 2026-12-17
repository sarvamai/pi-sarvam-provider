/**
 * Live checks against https://api.sarvam.ai/v2. Run with `SARVAM_API_KEY=... npm run test:live`;
 * skipped without a key.
 */
import { completeSimple } from "@earendil-works/pi-ai/compat";
import { describe, expect, it } from "vitest";
import { createSarvamProvider } from "../src/index.ts";
import { DEFAULT_BASE_URL, modelsFromListing, seedModels } from "../src/models.ts";

const apiKey = process.env.SARVAM_API_KEY;
const live = describe.skipIf(!apiKey);

live("live Sarvam API", () => {
	it("lists every seeded model as a serverless chat model with the same window and image input", async () => {
		const body = (await (await fetch(`${DEFAULT_BASE_URL}/models`)).json()) as {
			data: { id: string; type?: string; access?: string; context_length?: number; modalities?: { input?: string[] } }[];
		};
		for (const model of seedModels()) {
			const row = body.data.find((entry) => entry.id === model.id);
			expect(row, model.id).toBeDefined();
			expect(row).toMatchObject({ type: "chat", access: "standard", context_length: model.contextWindow });
			expect(row?.modalities?.input?.includes("image")).toBe(model.input.includes("image"));
		}
		// Anything new the listing adds is admitted through the generic mapping.
		expect(modelsFromListing(body, DEFAULT_BASE_URL).length).toBeGreaterThanOrEqual(seedModels().length);
	});

	it("refreshes the catalog from the live listing", async () => {
		const provider = createSarvamProvider();
		await provider.refreshModels?.({
			allowNetwork: true,
			signal: AbortSignal.timeout(20_000),
			publish: async (publication) => {
				publication.update?.();
				return true;
			},
		});
		const ids = provider.getModels().map((model) => model.id);
		expect(ids).toContain("sarvam-105b");
		expect(ids).not.toContain("kimi-k3.1-pro");
	});

	it.each(seedModels().map((model) => [model.id, model] as const))(
		"answers on %s with its default and lowest thinking level",
		async (_id, model) => {
			const lowest = model.thinkingLevelMap?.off ? undefined : "low";
			for (const reasoning of [lowest, "high"] as const) {
				const message = await completeSimple(
					model,
					{ messages: [{ role: "user", content: "What is 17*23? Reply with only the number.", timestamp: Date.now() }] },
					{ apiKey, ...(reasoning ? { reasoning } : {}), maxTokens: 4096 },
				);
				expect(message.errorMessage).toBeUndefined();
				expect(message.stopReason).toBe("stop");
				const text = message.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("");
				expect(text).toContain("391");
				expect(message.usage.output).toBeGreaterThan(0);
			}
		},
		120_000,
	);

	// A 32x32 solid red PNG.
	const RED_PNG =
		"iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAKElEQVR4nO3NsQ0AAAzCMP5/un0CNkuZ41wybXsHAAAAAAAAAAAAxR4yw/wuPL6QkAAAAABJRU5ErkJggg==";

	it.each(seedModels().filter((model) => model.input.includes("image")).map((model) => [model.id, model] as const))(
		"reads an image on %s",
		async (_id, model) => {
			const message = await completeSimple(
				model,
				{
					messages: [
						{
							role: "user",
							content: [
								{ type: "text", text: "What single colour fills this image? Reply with one word." },
								{ type: "image", data: RED_PNG, mimeType: "image/png" },
							],
							timestamp: Date.now(),
						},
					],
				},
				{ apiKey, maxTokens: 4096 },
			);
			expect(message.errorMessage).toBeUndefined();
			const text = message.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("");
			expect(text.toLowerCase()).toContain("red");
		},
		120_000,
	);

	it("rejects a bad key with an authentication error", async () => {
		const [model] = seedModels();
		if (!model) throw new Error("no seed model");
		const message = await completeSimple(
			model,
			{ messages: [{ role: "user", content: "hi", timestamp: Date.now() }] },
			{ apiKey: "not-a-real-key", maxTokens: 16 },
		);
		expect(message.stopReason).toBe("error");
		expect(message.errorMessage).toMatch(/40[13]/);
	});
});
