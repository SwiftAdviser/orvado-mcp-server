import crypto from "crypto";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
export const PACKAGE_NAME = "orvado-mcp-server";
export const PACKAGE_VERSION = "0.2.3";
/**
 * createOrvadoServer builds a configured MCP Server instance exposing Orvado pricing,
 * video generation, async task polling, and image generation tools.
 */
export function createOrvadoServer(options = {}) {
    const baseUrl = (options.baseUrl || process.env.ORVADO_BASE_URL || "https://orvado.dev/v1").replace(/\/+$/, "");
    /**
     * requireApiKey resolves the Orvado API key from request options or environment.
     */
    function requireApiKey() {
        const key = (options.apiKey || process.env.ORVADO_API_KEY || "").trim();
        if (!key) {
            throw new Error("ORVADO_API_KEY is required. Pass an Authorization: Bearer <key> header (hosted mode) or set ORVADO_API_KEY (stdio mode). Get a key at https://orvado.dev/dashboard");
        }
        return key;
    }
    /**
     * orvadoFetch executes a JSON HTTP request against the Orvado API.
     */
    async function orvadoFetch(path, init = {}, auth = true) {
        const headers = {
            "Content-Type": "application/json",
            ...init.headers,
        };
        if (auth) {
            headers["Authorization"] = `Bearer ${requireApiKey()}`;
        }
        const resp = await fetch(`${baseUrl}${path}`, { ...init, headers });
        const text = await resp.text();
        if (!resp.ok) {
            throw new Error(`Orvado API HTTP ${resp.status}: ${text.slice(0, 400)}`);
        }
        return text ? JSON.parse(text) : {};
    }
    const server = new Server({ name: PACKAGE_NAME, version: PACKAGE_VERSION }, { capabilities: { tools: {} } });
    server.setRequestHandler(ListToolsRequestSchema, async () => ({
        tools: [
            {
                name: "orvado_list_pricing",
                description: "Fetch live public Orvado retail models and USD prices across video, image, and text modalities (no API key required).",
                inputSchema: {
                    type: "object",
                    properties: {
                        modality: { type: "string", enum: ["video", "image", "text", "audio"] },
                        vendor: {
                            type: "string",
                            description: "Optional vendor filter (kling, bytedance, google, openai, anthropic, runway)",
                        },
                        q: { type: "string", description: "Optional search substring for model ID" },
                    },
                },
            },
            {
                name: "orvado_generate_video",
                description: "Submit an AI video generation task on Orvado (Kling 4.0, MAGI-2, Seedance 2.6, Runway Gen-4.5). Jobs that end as failed are refunded in full.",
                inputSchema: {
                    type: "object",
                    required: ["prompt"],
                    properties: {
                        model: { type: "string", default: "kling-4.0" },
                        prompt: { type: "string" },
                        duration: { type: "integer", default: 5 },
                        resolution: { type: "string", enum: ["480p", "720p", "1080p", "4k"], default: "720p" },
                        aspect_ratio: { type: "string", enum: ["16:9", "9:16", "1:1", "4:3"], default: "16:9" },
                        first_frame: { type: "string", description: "Optional HTTPS image URL for image-to-video" },
                    },
                },
            },
            {
                name: "orvado_get_video_task",
                description: "Check the status, billing state, and final MP4 result URL of an Orvado async video task.",
                inputSchema: {
                    type: "object",
                    required: ["task_id"],
                    properties: {
                        task_id: { type: "string", description: "Orvado video task ID (e.g. at_...)" },
                    },
                },
            },
            {
                name: "orvado_generate_image",
                description: "Generate AI images via Orvado (GPT Image 2.6, Nano Banana 3, Nano Banana Pro). Call orvado_list_pricing for current prices.",
                inputSchema: {
                    type: "object",
                    required: ["prompt"],
                    properties: {
                        model: { type: "string", default: "gpt-image-2.6-sunburst" },
                        prompt: { type: "string" },
                        size: { type: "string", default: "1024x1024" },
                        quality: { type: "string", enum: ["auto", "low", "medium", "high"], default: "auto" },
                        n: { type: "integer", default: 1 },
                    },
                },
            },
        ],
    }));
    server.setRequestHandler(CallToolRequestSchema, async (request) => {
        const { name, arguments: rawArgs } = request.params;
        const args = (rawArgs ?? {});
        if (name === "orvado_list_pricing") {
            const params = new URLSearchParams();
            if (typeof args.modality === "string" && args.modality)
                params.set("modality", args.modality);
            if (typeof args.vendor === "string" && args.vendor)
                params.set("vendor", args.vendor);
            if (typeof args.q === "string" && args.q)
                params.set("q", args.q);
            const qs = params.toString() ? `?${params.toString()}` : "";
            const data = await orvadoFetch(`/pricing${qs}`, { method: "GET" }, false);
            return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
        }
        if (name === "orvado_generate_video") {
            const body = {
                model: typeof args.model === "string" && args.model ? args.model : "kling-4.0",
                prompt: String(args.prompt ?? ""),
                duration: typeof args.duration === "number" ? args.duration : 5,
                resolution: typeof args.resolution === "string" ? args.resolution : "720p",
                aspect_ratio: typeof args.aspect_ratio === "string" ? args.aspect_ratio : "16:9",
            };
            if (typeof args.first_frame === "string" && args.first_frame.trim()) {
                body.content = [
                    { type: "image_url", image_url: { url: args.first_frame.trim() }, role: "first_frame" },
                ];
            }
            const data = await orvadoFetch("/async/videos", {
                method: "POST",
                headers: { "Idempotency-Key": `mcp-${crypto.randomUUID()}` },
                body: JSON.stringify(body),
            });
            return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
        }
        if (name === "orvado_get_video_task") {
            const taskId = String(args.task_id ?? "").trim();
            if (!taskId)
                throw new Error("task_id is required");
            const data = await orvadoFetch(`/async/videos/${encodeURIComponent(taskId)}`, { method: "GET" });
            return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
        }
        if (name === "orvado_generate_image") {
            const data = await orvadoFetch("/images/generations", {
                method: "POST",
                body: JSON.stringify({
                    model: typeof args.model === "string" && args.model ? args.model : "gpt-image-2.6-sunburst",
                    prompt: String(args.prompt ?? ""),
                    size: typeof args.size === "string" ? args.size : "1024x1024",
                    quality: typeof args.quality === "string" ? args.quality : "auto",
                    n: typeof args.n === "number" ? args.n : 1,
                    // Ask for links: without this the API can return megabytes of base64.
                    response_format: "url",
                }),
            });
            return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
        }
        throw new Error(`Unknown tool: ${name}`);
    });
    return server;
}
