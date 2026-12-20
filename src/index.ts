/**
 * Sarvam AI provider for Pi.
 *
 * Sarvam's Token Factory serves an OpenAI-compatible Chat Completions API at
 * https://api.sarvam.ai/v2, so this extension supplies the endpoint, the API key and the model
 * catalog, and Pi's built-in `openai-completions` implementation sends the requests.
 *
 * - Auth: `/login` -> Sarvam AI -> API key (stored in Pi's auth.json), or `SARVAM_API_KEY`.
 * - Models: a bundled catalog of the serverless chat models, refreshed from the public
 *   `GET /v2/models` listing. Provisioned Throughput, decision and embedding models are left out.
 */
import { createProvider, envApiKeyAuth, type Provider } from "@earendil-works/pi-ai";
import { openAICompletionsApi } from "@earendil-works/pi-ai/compat";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
	DEFAULT_BASE_URL,
	modelsFromListing,
	PROVIDER_ID,
	PROVIDER_NAME,
	type SarvamModel,
	seedModels,
} from "./models.ts";

export { modelsFromListing, seedModels } from "./models.ts";

const MODELS_TIMEOUT_MS = 10_000;

export interface SarvamProviderOptions {
	/** Injected for tests. Defaults to the global `fetch`. */
	fetch?: typeof fetch;
}

/** Fetch the public model listing. It needs no API key, so none is sent. */
async function fetchListing(baseUrl: string, signal: AbortSignal, fetchImpl: typeof fetch): Promise<SarvamModel[]> {
	const url = `${baseUrl.replace(/\/+$/, "")}/models`;
	const response = await fetchImpl(url, {
		headers: { accept: "application/json" },
		signal: AbortSignal.any([signal, AbortSignal.timeout(MODELS_TIMEOUT_MS)]),
	});
	if (!response.ok) {
		throw new Error(`Sarvam model listing failed: HTTP ${response.status}`);
	}
	const models = modelsFromListing(await response.json(), baseUrl);
	if (models.length === 0) {
		// Never publish an empty catalog: keep the bundled and previously stored models instead.
		throw new Error("Sarvam model listing has no serverless chat models");
	}
	return models;
}

export function createSarvamProvider(options: SarvamProviderOptions = {}): Provider<"openai-completions"> {
	const fetchImpl = options.fetch ?? fetch;
	return createProvider({
		id: PROVIDER_ID,
		name: PROVIDER_NAME,
		baseUrl: DEFAULT_BASE_URL,
		auth: { apiKey: envApiKeyAuth("Sarvam API key", ["SARVAM_API_KEY"]) },
		models: seedModels(DEFAULT_BASE_URL),
		// `context.baseUrl` carries a models.json `baseUrl` override, so a proxy lists its own models.
		fetchModels: (context) => fetchListing(context.baseUrl ?? DEFAULT_BASE_URL, context.signal, fetchImpl),
		api: openAICompletionsApi(),
	});
}

export default function sarvam(pi: ExtensionAPI): void {
	pi.registerProvider(createSarvamProvider());
}
