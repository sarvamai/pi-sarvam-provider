import type { Model, ThinkingLevelMap } from "@earendil-works/pi-ai";

export const PROVIDER_ID = "sarvam";
export const PROVIDER_NAME = "Sarvam AI";
export const DEFAULT_BASE_URL = "https://api.sarvam.ai/v2";

/**
 * `GET /v2/models` publishes no output cap, and Sarvam's own defaults are small (`glm5.3` defaults to
 * 2,048, and reasoning counts toward it), so a cap is always sent. Each catalog model's cap stays well
 * below its window: Sarvam refuses a request whose real prompt tokens plus the cap exceed the window,
 * and Pi lowers the cap only by an estimate of the prompt (about characters / 4), which code exceeds
 * (1.1x to 3.8x measured). GLM 5.3 and DeepSeek get 131,072 for long reasoning (their windows are
 * 1M tokens); Sarvam 105B, Qwen 3.8 and Gemma 4 get 32,768. A model the catalog does not describe gets a
 * quarter of its window, at most this value.
 */
export const DEFAULT_MAX_TOKENS = 32_768;

/**
 * Models served on `/v2/models` that this provider never lists. `sarvam-105b-conversations` is the
 * voice-agent variant: a 32K window with reasoning always off is too small for a coding session's
 * system prompt and tool definitions.
 */
export const EXCLUDED_MODEL_IDS: ReadonlySet<string> = new Set(["sarvam-105b-conversations"]);

export type SarvamModel = Model<"openai-completions">;

/** Request-shape facts verified against the live API on 2026-12-17. */
const BASE_COMPAT = {
	// Sarvam reads `reasoning_effort`; pin it so a proxy base URL does not change detection.
	thinkingFormat: "openai",
	supportsReasoningEffort: true,
	supportsDeveloperRole: false,
	// Sarvam documents no extended prompt-cache retention, so Pi never asks for 24h retention.
	supportsLongCacheRetention: false,
} as const satisfies NonNullable<SarvamModel["compat"]>;

/**
 * Pi thinking levels mapped to the `reasoning_effort` value Sarvam accepts. `null` hides a level the
 * model rejects (Pi then clamps to the next allowed level), and an unmapped `xhigh`/`max` stays hidden.
 * `off` is a string only where the model can turn reasoning off; otherwise off is not offered.
 */
const LEVELS = {
	/** Sarvam 105B: none/low/medium/high, server default low. */
	sarvam105b: { off: "none", minimal: null, low: "low", medium: "medium", high: "high" },
	/** GLM 5.3 and 5.3 Flash: low/high/max only; `none` and `medium` return 400. */
	glm: { off: null, minimal: null, low: "low", medium: null, high: "high", max: "max" },
	/** DeepSeek V4.1 Flash: none/low/high/max, server default high. */
	deepseek: { off: "none", minimal: null, low: "low", medium: null, high: "high", max: "max" },
	/** Gemma 4: answers directly unless an effort is set; Chat Completions takes low/high/max. */
	gemma: { off: "none", minimal: null, low: "low", medium: null, high: "high", max: "max" },
	/** Qwen 3.8: thinks by default, `none` turns it off; other efforts do not change the thinking. */
	qwen: { off: "none", minimal: null, low: null, medium: null, high: "high" },
} as const satisfies Record<string, ThinkingLevelMap>;

/** INR list price per 1M tokens, converted at ₹94 per USD, the rate Sarvam's pricing page uses. */
const INR_PER_USD = 94;
function inr(input: number, output: number, cacheRead: number): SarvamModel["cost"] {
	const usd = (value: number) => Math.round((value / INR_PER_USD) * 1e8) / 1e8;
	return { input: usd(input), output: usd(output), cacheRead: usd(cacheRead), cacheWrite: 0 };
}

interface Seed {
	id: string;
	name: string;
	image: boolean;
	contextWindow: number;
	maxTokens: number;
	thinkingLevelMap: ThinkingLevelMap;
	cost: SarvamModel["cost"];
	compat?: SarvamModel["compat"];
}

/**
 * The serverless chat catalog (docs.sarvam.ai model pages and pricing, checked 2026-12-17).
 * These rows win over the live listing for the same ID, because `/v2/models` under-reports some
 * models (`gemma4` lists no reasoning block, `qwen38-27b` lists only `none`).
 */
const SEEDS: readonly Seed[] = [
	{
		id: "sarvam-105b",
		name: "Sarvam 105B",
		image: false,
		contextWindow: 128_000,
		maxTokens: 32_768,
		thinkingLevelMap: LEVELS.sarvam105b,
		cost: inr(10, 25, 0.25),
	},
	{
		id: "glm5.3",
		name: "GLM 5.3",
		image: false,
		contextWindow: 1_048_576,
		maxTokens: 131_072,
		thinkingLevelMap: LEVELS.glm,
		cost: inr(126, 390, 20),
	},
	{
		id: "glm5.3-flash",
		name: "GLM 5.3 Flash",
		image: true,
		contextWindow: 1_048_576,
		maxTokens: 131_072,
		thinkingLevelMap: LEVELS.glm,
		cost: inr(13.5, 45, 2.5),
	},
	{
		id: "deepseekv4.1-flash-1214",
		name: "DeepSeek V4.1 Flash 1214",
		image: true,
		contextWindow: 1_048_576,
		maxTokens: 131_072,
		thinkingLevelMap: LEVELS.deepseek,
		cost: inr(14, 55, 0.25),
	},
	{
		id: "deepseekv4.1-flash-1017",
		name: "DeepSeek V4.1 Flash 1017",
		image: true,
		contextWindow: 1_048_576,
		maxTokens: 131_072,
		thinkingLevelMap: LEVELS.deepseek,
		cost: inr(14, 55, 0.25),
	},
	{
		id: "deepseekv4.1-flash-1017-interactive",
		name: "DeepSeek V4.1 Flash 1017 Interactive",
		image: true,
		contextWindow: 1_048_576,
		maxTokens: 131_072,
		thinkingLevelMap: LEVELS.deepseek,
		cost: inr(25, 105, 0.5),
	},
	{
		id: "qwen38-27b",
		name: "Qwen 3.8 27B",
		image: true,
		contextWindow: 262_144,
		maxTokens: 32_768,
		thinkingLevelMap: LEVELS.qwen,
		cost: inr(18, 230, 5),
	},
	{
		id: "gemma4",
		name: "Gemma 4 31B",
		image: true,
		contextWindow: 262_144,
		maxTokens: 32_768,
		thinkingLevelMap: LEVELS.gemma,
		cost: inr(35, 90, 10),
		// Gemma 4 keeps its prompt cache per replica: the same `x-session-affinity` on every turn
		// routes a session to one replica. `prompt_cache_key` does not route it to the same replica
		// (no better than sending nothing), so it is not sent.
		compat: {
			sendSessionAffinityHeaders: true,
			sessionAffinityFormat: "openai-nosession",
			promptCacheKeyMode: "disabled",
		},
	},
];

function toModel(seed: Seed, baseUrl: string): SarvamModel {
	return {
		id: seed.id,
		name: seed.name,
		api: "openai-completions",
		provider: PROVIDER_ID,
		baseUrl,
		reasoning: true,
		thinkingLevelMap: seed.thinkingLevelMap,
		input: seed.image ? ["text", "image"] : ["text"],
		cost: seed.cost,
		contextWindow: seed.contextWindow,
		maxTokens: seed.maxTokens,
		compat: { ...BASE_COMPAT, ...seed.compat },
	};
}

export function seedModels(baseUrl: string = DEFAULT_BASE_URL): SarvamModel[] {
	return SEEDS.map((seed) => toModel(seed, baseUrl));
}

const SEED_BY_ID = new Map(SEEDS.map((seed) => [seed.id, seed]));

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Keep a row only when it is a serverless chat model. Sarvam lists Provisioned Throughput rows
 * (`access: "provisioned"`, which need a dedicated deployment) and decision and embedding rows
 * beside them. A row that omits `type` or `access`, as an OpenAI-compatible proxy lists it, is kept.
 */
export function isServerlessChatRow(row: Record<string, unknown>): boolean {
	return (
		typeof row.id === "string" &&
		row.id.length > 0 &&
		!EXCLUDED_MODEL_IDS.has(row.id) &&
		(row.type === undefined || row.type === "chat") &&
		(row.access === undefined || row.access === "standard")
	);
}

const PI_EFFORT_LEVELS = ["minimal", "low", "medium", "high", "xhigh", "max"] as const;

/**
 * A listed model with no seed takes its levels from its own `reasoning` block: each effort Sarvam
 * accepts maps to the Pi level of the same name, `none` is the off switch, and every other level is
 * hidden. `reasoning: null` means no reasoning controls.
 */
export function thinkingFromListing(reasoning: unknown): { reasoning: boolean; map?: ThinkingLevelMap } {
	if (!isRecord(reasoning) || !Array.isArray(reasoning.efforts)) return { reasoning: false };
	const efforts = reasoning.efforts.filter((effort): effort is string => typeof effort === "string");
	const levels = efforts.filter((effort) => effort !== "none");
	if (levels.length === 0) {
		// Reasoning is on and only `none` is accepted: one "on" level plus off.
		return efforts.includes("none") ? { reasoning: true, map: LEVELS.qwen } : { reasoning: false };
	}
	const map: Record<string, string | null> = {
		off: efforts.includes("none") && reasoning.can_disable !== false ? "none" : null,
	};
	for (const level of PI_EFFORT_LEVELS) map[level] = levels.includes(level) ? level : null;
	return { reasoning: true, map: map as ThinkingLevelMap };
}

function positiveInteger(value: unknown): number | undefined {
	return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : undefined;
}

/** Image input from `modalities.input`, then `supports_image_input`; `null` counts as missing. */
function acceptsImages(row: Record<string, unknown>): boolean | undefined {
	if (isRecord(row.modalities) && Array.isArray(row.modalities.input)) {
		return row.modalities.input.includes("image");
	}
	return typeof row.supports_image_input === "boolean" ? row.supports_image_input : undefined;
}

/** Map one `/v2/models` row to a Pi model, or `undefined` when it is not a serverless chat model. */
export function modelFromRow(row: unknown, baseUrl: string): SarvamModel | undefined {
	if (!isRecord(row) || !isServerlessChatRow(row)) return undefined;
	const id = row.id as string;
	const seed = SEED_BY_ID.get(id);
	if (seed) return toModel(seed, baseUrl);

	const contextWindow = positiveInteger(row.context_length) ?? 128_000;
	const thinking = thinkingFromListing(row.reasoning);
	const name =
		typeof row.display_name === "string" && row.display_name.trim() ? row.display_name.trim() : id;
	return {
		id,
		name,
		api: "openai-completions",
		provider: PROVIDER_ID,
		baseUrl,
		reasoning: thinking.reasoning,
		...(thinking.map ? { thinkingLevelMap: thinking.map } : {}),
		input: acceptsImages(row) ? ["text", "image"] : ["text"],
		// `/v2/models` publishes no prices; an unseeded model shows no cost until a release adds it.
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow,
		// A quarter of the window, at most the shared cap, so a small-window model keeps room for input.
		maxTokens: Math.min(DEFAULT_MAX_TOKENS, Math.floor(contextWindow / 4)),
		compat: { ...BASE_COMPAT },
	};
}

/** Map a `/v2/models` response body (`{ data: [...] }`, or a bare array from a proxy). */
export function modelsFromListing(body: unknown, baseUrl: string): SarvamModel[] {
	const rows = isRecord(body) && Array.isArray(body.data) ? body.data : Array.isArray(body) ? body : undefined;
	if (!rows) throw new Error("Sarvam /models response has no data array");
	const models: SarvamModel[] = [];
	const seen = new Set<string>();
	for (const row of rows) {
		const model = modelFromRow(row, baseUrl);
		if (model && !seen.has(model.id)) {
			seen.add(model.id);
			models.push(model);
		}
	}
	return models;
}
