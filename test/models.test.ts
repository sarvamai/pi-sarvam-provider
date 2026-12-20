import { getSupportedThinkingLevels } from "@earendil-works/pi-ai/models";
import { describe, expect, it } from "vitest";
import {
	DEFAULT_BASE_URL,
	DEFAULT_MAX_TOKENS,
	isServerlessChatRow,
	modelFromRow,
	modelsFromListing,
	seedModels,
	thinkingFromListing,
} from "../src/models.ts";
// `GET https://api.sarvam.ai/v2/models`, captured 2026-12-17 and trimmed to the fields this
// provider reads. It lists serverless chat rows, Provisioned Throughput chat rows, and decision
// and embedding rows.
import listing from "./fixtures/sarvam-v2-models.json" with { type: "json" };

const SERVERLESS_CHAT_IDS = [
	"deepseekv4.1-flash-1017",
	"deepseekv4.1-flash-1017-interactive",
	"deepseekv4.1-flash-1214",
	"gemma4",
	"glm5.3",
	"glm5.3-flash",
	"qwen38-27b",
	"sarvam-105b",
];

describe("seed catalog", () => {
	const models = seedModels();

	it("lists every serverless chat model except the voice-agent variant", () => {
		expect(models.map((model) => model.id).sort()).toEqual(SERVERLESS_CHAT_IDS);
	});

	it("targets the v2 Chat Completions API with an explicit output cap", () => {
		for (const model of models) {
			expect(model).toMatchObject({
				provider: "sarvam",
				api: "openai-completions",
				baseUrl: "https://api.sarvam.ai/v2",
				reasoning: true,
			});
			expect(model.compat).toMatchObject({ thinkingFormat: "openai", supportsReasoningEffort: true });
			expect(model.maxTokens).toBeLessThan(model.contextWindow / 2);
		}
	});

	// 131,072 where long reasoning needs it and the 1M window leaves room; 32,768 elsewhere, so a long
	// code prompt plus the cap stays inside the window.
	it.each([
		["sarvam-105b", 32_768],
		["glm5.3", 131_072],
		["glm5.3-flash", 131_072],
		["deepseekv4.1-flash-1214", 131_072],
		["deepseekv4.1-flash-1017", 131_072],
		["deepseekv4.1-flash-1017-interactive", 131_072],
		["qwen38-27b", 32_768],
		["gemma4", 32_768],
	])("caps %s output at %i", (id, cap) => {
		expect(models.find((model) => model.id === id)?.maxTokens).toBe(cap);
	});

	// Rupee list prices per 1M tokens (docs.sarvam.ai pricing, 2026-12-17) at ₹94 per USD.
	it.each([
		["sarvam-105b", 10, 25, 0.25],
		["glm5.3", 126, 390, 20],
		["glm5.3-flash", 13.5, 45, 2.5],
		["deepseekv4.1-flash-1214", 14, 55, 0.25],
		["deepseekv4.1-flash-1017", 14, 55, 0.25],
		["deepseekv4.1-flash-1017-interactive", 25, 105, 0.5],
		["qwen38-27b", 18, 230, 5],
		["gemma4", 35, 90, 10],
	])("prices %s from the rupee list price", (id, input, output, cacheRead) => {
		const model = models.find((entry) => entry.id === id);
		expect(model?.cost.input).toBeCloseTo(input / 94, 6);
		expect(model?.cost.output).toBeCloseTo(output / 94, 6);
		expect(model?.cost.cacheRead).toBeCloseTo(cacheRead / 94, 6);
		expect(model?.cost.cacheWrite).toBe(0);
	});

	it.each([
		["sarvam-105b", ["text"], 128_000],
		["glm5.3", ["text"], 1_048_576],
		["glm5.3-flash", ["text", "image"], 1_048_576],
		["deepseekv4.1-flash-1214", ["text", "image"], 1_048_576],
		["qwen38-27b", ["text", "image"], 262_144],
		["gemma4", ["text", "image"], 262_144],
	])("matches the live listing's input and window for %s", (id, input, contextWindow) => {
		expect(models.find((entry) => entry.id === id)).toMatchObject({ input, contextWindow });
		const row = listing.data.find((entry) => entry.id === id);
		expect(row?.context_length).toBe(contextWindow);
		expect(row?.modalities.input).toEqual(input);
	});

	// Pi levels offered by `/thinking`, and the `reasoning_effort` each sends. Accepted efforts come
	// from the model pages on docs.sarvam.ai (Open-weight models > Reasoning, and Sarvam 105B).
	it.each([
		["sarvam-105b", { off: "none", low: "low", medium: "medium", high: "high" }],
		["glm5.3", { low: "low", high: "high", max: "max" }],
		["glm5.3-flash", { low: "low", high: "high", max: "max" }],
		["deepseekv4.1-flash-1214", { off: "none", low: "low", high: "high", max: "max" }],
		["deepseekv4.1-flash-1017", { off: "none", low: "low", high: "high", max: "max" }],
		["deepseekv4.1-flash-1017-interactive", { off: "none", low: "low", high: "high", max: "max" }],
		["gemma4", { off: "none", low: "low", high: "high", max: "max" }],
		["qwen38-27b", { off: "none", high: "high" }],
	])("offers the documented thinking levels for %s", (id, expected: Record<string, string>) => {
		const model = models.find((entry) => entry.id === id);
		if (!model) throw new Error(`missing ${id}`);
		expect([...getSupportedThinkingLevels(model)].sort()).toEqual(Object.keys(expected).sort());
		for (const [level, effort] of Object.entries(expected)) {
			expect((model.thinkingLevelMap as Record<string, string | null | undefined>)[level]).toBe(effort);
		}
	});

	it("sends session affinity only for Gemma 4, the one model that supports it", () => {
		for (const model of models) {
			const affinity = model.compat?.sendSessionAffinityHeaders === true;
			expect(affinity).toBe(model.id === "gemma4");
		}
		expect(models.find((model) => model.id === "gemma4")?.compat).toMatchObject({
			sessionAffinityFormat: "openai-nosession",
			promptCacheKeyMode: "disabled",
		});
	});
});

describe("isServerlessChatRow", () => {
	it.each([
		[{ id: "a", type: "chat", access: "standard" }, true],
		[{ id: "a" }, true],
		[{ id: "a", type: "chat" }, true],
		[{ id: "a", access: "standard" }, true],
		[{ id: "a", type: "chat", access: "provisioned" }, false],
		[{ id: "a", type: "decision", access: "standard" }, false],
		[{ id: "a", type: "embedding", access: "standard" }, false],
		[{ id: "sarvam-105b-conversations", type: "chat", access: "standard" }, false],
		[{ id: "", type: "chat" }, false],
		[{ type: "chat" }, false],
	])("%j -> %s", (row, expected) => {
		expect(isServerlessChatRow(row)).toBe(expected);
	});
});

describe("modelsFromListing", () => {
	it("keeps the serverless chat models and leaves out provisioned, decision and embedding rows", () => {
		const ids = modelsFromListing(listing, DEFAULT_BASE_URL).map((model) => model.id);
		expect([...ids].sort()).toEqual(SERVERLESS_CHAT_IDS);
		for (const id of ["deepseekv4-pro", "kimi-k3.1-pro", "clef", "sarvam-prism", "embeddinggemma-2"]) {
			expect(ids).not.toContain(id);
		}
	});

	it("uses the seed for a listed model, because the listing under-reports Gemma 4 and Qwen 3.8", () => {
		const models = modelsFromListing(listing, DEFAULT_BASE_URL);
		const gemma = models.find((model) => model.id === "gemma4");
		expect(listing.data.find((row) => row.id === "gemma4")?.reasoning).toBeNull();
		expect(gemma?.reasoning).toBe(true);
		expect(gemma?.thinkingLevelMap).toMatchObject({ low: "low", high: "high", max: "max" });
		expect(models.find((model) => model.id === "qwen38-27b")?.thinkingLevelMap?.high).toBe("high");
	});

	it("points every model at the base URL it was listed from", () => {
		const proxy = "https://llm-gateway.example.com/v2";
		for (const model of modelsFromListing(listing, proxy)) {
			expect(model.baseUrl).toBe(proxy);
		}
	});

	it("accepts a bare array, as some proxies return it, and drops duplicates", () => {
		const models = modelsFromListing([{ id: "glm5.3" }, { id: "glm5.3" }, { id: "kimi-k3.1-pro", access: "provisioned" }], DEFAULT_BASE_URL);
		expect(models.map((model) => model.id)).toEqual(["glm5.3"]);
	});

	it("rejects a body without a data array", () => {
		expect(() => modelsFromListing({ error: "nope" }, DEFAULT_BASE_URL)).toThrow(/no data array/);
	});
});

describe("a new serverless model the seed does not know", () => {
	const row = {
		id: "newmodel-9b",
		type: "chat",
		access: "standard",
		display_name: "New Model 9B",
		context_length: 65_536,
		modalities: { input: ["text", "image"], output: ["text"] },
		reasoning: { can_disable: true, efforts: ["none", "low", "high"], default_effort: "low" },
	};

	it("takes its name, window, image input and efforts from its row", () => {
		const model = modelFromRow(row, DEFAULT_BASE_URL);
		expect(model).toMatchObject({
			id: "newmodel-9b",
			name: "New Model 9B",
			contextWindow: 65_536,
			input: ["text", "image"],
			reasoning: true,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		});
		if (!model) throw new Error("expected a model");
		expect([...getSupportedThinkingLevels(model)].sort()).toEqual(["high", "low", "off"]);
		expect(model.thinkingLevelMap?.off).toBe("none");
	});

	it("caps output at a quarter of a small window", () => {
		expect(modelFromRow(row, DEFAULT_BASE_URL)?.maxTokens).toBe(16_384);
		expect(modelFromRow({ ...row, context_length: 1_048_576 }, DEFAULT_BASE_URL)?.maxTokens).toBe(DEFAULT_MAX_TOKENS);
	});

	it("treats a null image flag as missing, not as false-with-authority", () => {
		const { modalities: _ignored, ...withoutModalities } = row;
		expect(modelFromRow({ ...withoutModalities, supports_image_input: null }, DEFAULT_BASE_URL)?.input).toEqual(["text"]);
		expect(modelFromRow({ ...withoutModalities, supports_image_input: true }, DEFAULT_BASE_URL)?.input).toEqual([
			"text",
			"image",
		]);
	});

	it("falls back to a 128K window when the row has none", () => {
		expect(modelFromRow({ id: "bare" }, DEFAULT_BASE_URL)).toMatchObject({ contextWindow: 128_000, maxTokens: 32_000 });
	});
});

describe("thinkingFromListing", () => {
	it("has no reasoning controls for `reasoning: null`", () => {
		expect(thinkingFromListing(null)).toEqual({ reasoning: false });
	});

	it("does not offer off when the model cannot disable reasoning", () => {
		const { map } = thinkingFromListing({ can_disable: false, efforts: ["low", "high", "max"] });
		expect(map).toMatchObject({ off: null, minimal: null, low: "low", medium: null, high: "high", xhigh: null, max: "max" });
	});

	it("offers off and one on level for a model that lists only `none`", () => {
		const { reasoning, map } = thinkingFromListing({ can_disable: true, efforts: ["none"] });
		expect(reasoning).toBe(true);
		expect(map).toMatchObject({ off: "none", high: "high", low: null });
	});

	it("ignores non-string efforts", () => {
		const { map } = thinkingFromListing({ efforts: ["low", 3, null] });
		expect(map).toMatchObject({ low: "low", high: null, off: null });
	});
});
