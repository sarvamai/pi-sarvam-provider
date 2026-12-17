import type { ModelsPublication, RefreshModelsContext } from "@earendil-works/pi-ai";
import { completeSimple } from "@earendil-works/pi-ai/compat";
import { afterEach, describe, expect, it, vi } from "vitest";
import sarvam, { createSarvamProvider } from "../src/index.ts";
import { seedModels } from "../src/models.ts";
import listing from "./fixtures/sarvam-v2-models.json" with { type: "json" };

type Persisted = NonNullable<ModelsPublication["persist"]>;

function refreshContext(overrides: Partial<RefreshModelsContext> = {}) {
	const published: ModelsPublication[] = [];
	const context: RefreshModelsContext = {
		allowNetwork: true,
		signal: new AbortController().signal,
		publish: async (publication) => {
			published.push(publication);
			publication.update?.();
			return true;
		},
		...overrides,
	};
	return { context, published };
}

function listingFetch(body: unknown = listing, status = 200) {
	return vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => Response.json(body, { status }));
}

describe("registration", () => {
	it("registers one native provider with the Sarvam id, name and seed catalog", () => {
		const registerProvider = vi.fn();
		sarvam({ registerProvider } as never);
		expect(registerProvider).toHaveBeenCalledTimes(1);
		const provider = registerProvider.mock.calls[0]?.[0];
		expect(provider).toMatchObject({ id: "sarvam", name: "Sarvam AI", baseUrl: "https://api.sarvam.ai/v2" });
		expect(provider.getModels()).toHaveLength(8);
	});
});

describe("model refresh", () => {
	it("lists from the public endpoint without sending any credential", async () => {
		const fetch = listingFetch();
		const provider = createSarvamProvider({ fetch });
		await provider.refreshModels?.(refreshContext().context);

		expect(fetch).toHaveBeenCalledTimes(1);
		const [input, init] = fetch.mock.calls[0] ?? [];
		expect(String(input)).toBe("https://api.sarvam.ai/v2/models");
		const headers = new Headers(init?.headers);
		expect(headers.get("authorization")).toBeNull();
		expect(headers.get("api-subscription-key")).toBeNull();
	});

	it("persists the listed serverless chat models and never a provisioned one", async () => {
		const provider = createSarvamProvider({ fetch: listingFetch() });
		const { context, published } = refreshContext();
		await provider.refreshModels?.(context);

		const persisted = published.at(-1)?.persist as Persisted;
		const ids = persisted.models.map((model) => model.id);
		expect(ids).toContain("qwen38-27b");
		expect(ids).not.toContain("kimi-k3.1-pro");
		expect(ids).not.toContain("deepseekv4-pro");
		expect(ids).not.toContain("sarvam-105b-conversations");
		expect(provider.getModels().map((model) => model.id)).not.toContain("kimi-k3.1-pro");
	});

	it("lists from a models.json base URL override, so a proxy shows its own models", async () => {
		const fetch = listingFetch({ data: [{ id: "glm5.3" }] });
		const provider = createSarvamProvider({ fetch });
		await provider.refreshModels?.(refreshContext({ baseUrl: "https://llm-gateway.example.com/v2/" }).context);
		expect(String(fetch.mock.calls[0]?.[0])).toBe("https://llm-gateway.example.com/v2/models");
	});

	it("does not touch the network during offline startup", async () => {
		const fetch = listingFetch();
		const provider = createSarvamProvider({ fetch });
		await provider.refreshModels?.(refreshContext({ allowNetwork: false }).context);
		expect(fetch).not.toHaveBeenCalled();
		expect(provider.getModels()).toHaveLength(8);
	});

	it("restores a stored snapshot offline", async () => {
		const stored = { models: [{ ...seedModels()[0], id: "stored-model", name: "Stored" }], checkedAt: 1 };
		const provider = createSarvamProvider({ fetch: listingFetch() });
		await provider.refreshModels?.(refreshContext({ allowNetwork: false, stored: stored as never }).context);
		expect(provider.getModels().map((model) => model.id)).toContain("stored-model");
	});

	it.each([
		["an HTTP error", listingFetch({ error: "unavailable" }, 503), /HTTP 503/],
		["an empty listing", listingFetch({ data: [] }), /no serverless chat models/],
		["a listing of provisioned models only", listingFetch({ data: [{ id: "kimi-k3.1-pro", access: "provisioned" }] }), /no serverless chat models/],
	])("keeps the current models on %s", async (_case, fetch, error) => {
		const provider = createSarvamProvider({ fetch });
		const { context, published } = refreshContext();
		await expect(provider.refreshModels?.(context)).rejects.toThrow(error);
		expect(published).toHaveLength(0);
		expect(provider.getModels()).toHaveLength(8);
	});
});

describe("authentication", () => {
	const provider = createSarvamProvider();
	const apiKeyAuth = provider.auth.apiKey;
	const ctx = (env: Record<string, string>) => ({ env: async (name: string) => env[name] });
	const signal = new AbortController().signal;

	it("offers API-key login", () => {
		expect(apiKeyAuth?.name).toBe("Sarvam API key");
		expect(typeof apiKeyAuth?.login).toBe("function");
	});

	it("prefers a key saved with /login over SARVAM_API_KEY", async () => {
		const resolved = await apiKeyAuth?.resolve({
			ctx: ctx({ SARVAM_API_KEY: "env-key" }) as never,
			credential: { type: "api_key", key: "stored-key" },
			signal,
		} as never);
		expect(resolved?.auth).toEqual({ apiKey: "stored-key" });
	});

	it("uses SARVAM_API_KEY when nothing is stored", async () => {
		const resolved = await apiKeyAuth?.resolve({ ctx: ctx({ SARVAM_API_KEY: "env-key" }) as never, signal } as never);
		expect(resolved).toMatchObject({ auth: { apiKey: "env-key" }, source: "SARVAM_API_KEY" });
	});

	it("is unconfigured with neither", async () => {
		expect(await apiKeyAuth?.resolve({ ctx: ctx({}) as never, signal } as never)).toBeUndefined();
	});
});

describe("chat requests", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	/** Serve one streamed completion with a reasoning trace, an answer and usage. */
	function serveCompletion() {
		const chunks = [
			{ choices: [{ index: 0, delta: { role: "assistant", reasoning_content: "17*23 = 391." } }] },
			{ choices: [{ index: 0, delta: { content: "391" } }] },
			{ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] },
			{
				choices: [],
				usage: { prompt_tokens: 20, completion_tokens: 8, total_tokens: 28, prompt_tokens_details: { cached_tokens: 4 } },
			},
		];
		const body = `${chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("")}data: [DONE]\n\n`;
		const fetch = vi.fn(async () => new Response(body, { headers: { "content-type": "text/event-stream" } }));
		vi.stubGlobal("fetch", fetch);
		return fetch;
	}

	type Level = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

	/** Pi leaves `reasoning` unset when thinking is off. */
	async function send(id: string, level?: Level, sessionId?: string) {
		const reasoning = level === "off" ? undefined : level;
		const fetch = serveCompletion();
		const model = seedModels().find((entry) => entry.id === id);
		if (!model) throw new Error(`missing ${id}`);
		let payload: Record<string, unknown> = {};
		const message = await completeSimple(
			model,
			{ systemPrompt: "Be brief.", messages: [{ role: "user", content: "What is 17*23?", timestamp: Date.now() }] },
			{
				apiKey: "test-key",
				...(reasoning ? { reasoning } : {}),
				...(sessionId ? { sessionId } : {}),
				onPayload: (body) => {
					payload = body as Record<string, unknown>;
					return undefined;
				},
			},
		);
		const [input, init] = (fetch.mock.calls[0] ?? []) as unknown as [RequestInfo | URL, RequestInit | undefined];
		return { message, payload, url: String(input), headers: new Headers(init?.headers) };
	}

	it("posts to /v2/chat/completions with the key, the system prompt and the output cap", async () => {
		const { url, headers, payload } = await send("sarvam-105b", "low");
		expect(url).toBe("https://api.sarvam.ai/v2/chat/completions");
		expect(headers.get("authorization")).toBe("Bearer test-key");
		expect(payload).toMatchObject({ model: "sarvam-105b", stream: true });
		// The full 128,000 output limit equals Sarvam 105B's window, so Pi lowers it to leave room for the prompt.
		expect(payload.max_completion_tokens).toBeGreaterThan(120_000);
		expect(payload.max_completion_tokens).toBeLessThan(128_000);
		expect((payload.messages as { role: string }[])[0]?.role).toBe("system");
		expect(JSON.parse(JSON.stringify(payload))).not.toHaveProperty("prompt_cache_key");
	});

	it("never sends prompt_cache_key to Gemma 4, which caches by session affinity, even with long cache retention", async () => {
		const fetch = serveCompletion();
		const model = seedModels().find((entry) => entry.id === "gemma4");
		if (!model) throw new Error("missing gemma4");
		await completeSimple(
			model,
			{ messages: [{ role: "user", content: "hi", timestamp: Date.now() }] },
			{ apiKey: "test-key", sessionId: "s-1", cacheRetention: "long" },
		);
		const body = JSON.parse(String((fetch.mock.calls[0] as unknown as [unknown, RequestInit])[1].body));
		expect(body).not.toHaveProperty("prompt_cache_key");
		expect(body).not.toHaveProperty("prompt_cache_retention");
	});

	it.each([
		["sarvam-105b", "off", "none"],
		["sarvam-105b", "minimal", "low"],
		["sarvam-105b", "medium", "medium"],
		["sarvam-105b", "max", "high"],
		// GLM cannot turn reasoning off, so its map has no off value and nothing is sent (the server
		// default applies). Pi's /thinking never offers off for GLM: the agent clamps it up to low.
		["glm5.3", "off", undefined],
		["glm5.3", "medium", "high"],
		["glm5.3", "max", "max"],
		["deepseekv4.1-flash-1214", "off", "none"],
		["deepseekv4.1-flash-1214", "medium", "high"],
		["qwen38-27b", "off", "none"],
		["qwen38-27b", "low", "high"],
		["gemma4", "off", "none"],
		["gemma4", "max", "max"],
	] as const)("sends %s at %s as reasoning_effort %s", async (id, level, effort) => {
		const { payload } = await send(id, level);
		expect(payload.reasoning_effort).toBe(effort);
	});

	it("never sends an effort a model rejects", async () => {
		const rejected: Record<string, string[]> = {
			"glm5.3": ["none", "medium", "minimal", "xhigh"],
			"glm5.3-flash": ["none", "medium", "minimal", "xhigh"],
			"sarvam-105b": ["max", "xhigh", "minimal"],
		};
		for (const [id, bad] of Object.entries(rejected)) {
			for (const level of ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const) {
				const { payload } = await send(id, level);
				expect(bad).not.toContain(payload.reasoning_effort);
			}
		}
	});

	it("sends x-session-affinity to Gemma 4 only", async () => {
		expect((await send("gemma4", "off", "session-1")).headers.get("x-session-affinity")).toBe("session-1");
		expect((await send("glm5.3", "low", "session-1")).headers.get("x-session-affinity")).toBeNull();
	});

	it("reads the reasoning trace, the answer, cached tokens and cost", async () => {
		const { message } = await send("sarvam-105b", "low");
		expect(message.stopReason).toBe("stop");
		expect(message.content).toEqual([
			expect.objectContaining({ type: "thinking", thinking: "17*23 = 391." }),
			expect.objectContaining({ type: "text", text: "391" }),
		]);
		expect(message.usage).toMatchObject({ output: 8, cacheRead: 4 });
		expect(message.usage.cost.total).toBeGreaterThan(0);
	});
});
