#!/usr/bin/env node
import http from "node:http";
import { URL, fileURLToPath } from "node:url";
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createOrvadoServer, PACKAGE_NAME, PACKAGE_VERSION } from "./server.js";
/**
 * extractApiKey reads an optional per-request Orvado API key from Authorization
 * (Bearer token) or X-Orvado-API-Key headers without logging secrets.
 */
function extractApiKey(req) {
    const authHeader = req.headers["authorization"];
    if (typeof authHeader === "string") {
        const match = authHeader.match(/^Bearer\s+(.+)$/i);
        if (match && match[1].trim()) {
            return match[1].trim();
        }
    }
    const customHeader = req.headers["x-orvado-api-key"];
    if (typeof customHeader === "string" && customHeader.trim()) {
        return customHeader.trim();
    }
    return undefined;
}
/**
 * setCorsHeaders applies permissive CORS headers required by browser and remote MCP clients.
 */
function setCorsHeaders(res) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Orvado-API-Key, Mcp-Session-Id, Last-Event-ID");
    res.setHeader("Access-Control-Expose-Headers", "Mcp-Session-Id");
}
/**
 * writeJson writes a JSON HTTP response with the provided status code and payload.
 */
function writeJson(res, statusCode, payload) {
    const body = JSON.stringify(payload);
    res.writeHead(statusCode, {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Length": Buffer.byteLength(body),
    });
    res.end(body);
}
/**
 * startHttpServer launches the hosted Orvado MCP server supporting both Streamable HTTP
 * (/mcp) and legacy SSE (/sse + /messages), plus K3s health probes (/healthz).
 */
export async function startHttpServer(options = {}) {
    const port = options.port ?? Number(process.env.PORT || 3000);
    const host = options.host ?? (process.env.HOST || "0.0.0.0");
    const sseSessions = new Map();
    const httpServer = http.createServer(async (req, res) => {
        setCorsHeaders(res);
        if (req.method === "OPTIONS") {
            res.writeHead(204);
            res.end();
            return;
        }
        const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
        const pathname = url.pathname;
        try {
            if (pathname === "/healthz" || pathname === "/health") {
                writeJson(res, 200, {
                    status: "ok",
                    service: PACKAGE_NAME,
                    version: PACKAGE_VERSION,
                    transports: ["streamable-http", "sse"],
                });
                return;
            }
            if (pathname === "/" && req.method === "GET") {
                writeJson(res, 200, {
                    name: PACKAGE_NAME,
                    version: PACKAGE_VERSION,
                    description: "Orvado AI Gateway MCP Server (Video, Image, and Live USD Pricing)",
                    endpoints: {
                        streamableHttp: "/mcp",
                        sse: "/sse",
                        messages: "/messages",
                        health: "/healthz",
                    },
                    auth: "Pass Authorization: Bearer <ORVADO_API_KEY> (optional for orvado_list_pricing)",
                    docs: "https://docs.orvado.dev/mcp",
                    pricing: "https://orvado.dev/v1/pricing",
                });
                return;
            }
            // Streamable HTTP transport (MCP 2025-03-26+ stateless mode for horizontal K3s scaling)
            if (pathname === "/mcp") {
                const apiKey = extractApiKey(req);
                const mcpServer = createOrvadoServer({ apiKey });
                const transport = new StreamableHTTPServerTransport({
                    sessionIdGenerator: undefined,
                });
                res.on("close", () => {
                    void transport.close();
                    void mcpServer.close();
                });
                await mcpServer.connect(transport);
                await transport.handleRequest(req, res);
                return;
            }
            // Legacy SSE transport: GET /sse opens the event stream
            if (pathname === "/sse" && req.method === "GET") {
                const apiKey = extractApiKey(req);
                const mcpServer = createOrvadoServer({ apiKey });
                const transport = new SSEServerTransport("/messages", res);
                const sessionId = transport.sessionId;
                sseSessions.set(sessionId, { transport, server: mcpServer });
                res.on("close", () => {
                    sseSessions.delete(sessionId);
                    void mcpServer.close();
                });
                await mcpServer.connect(transport);
                return;
            }
            // Legacy SSE transport: POST /messages?sessionId=... delivers client JSON-RPC payloads
            if (pathname === "/messages" && req.method === "POST") {
                const sessionId = url.searchParams.get("sessionId") || "";
                const session = sseSessions.get(sessionId);
                if (!session) {
                    writeJson(res, 404, { error: "Unknown or expired SSE sessionId" });
                    return;
                }
                await session.transport.handlePostMessage(req, res);
                return;
            }
            writeJson(res, 404, { error: "Not found" });
        }
        catch (err) {
            const message = err instanceof Error ? err.message : "Internal server error";
            console.error(`[${PACKAGE_NAME}] HTTP handler error on ${req.method} ${pathname}: ${message}`);
            if (!res.headersSent) {
                writeJson(res, 500, {
                    jsonrpc: "2.0",
                    error: { code: -32603, message: "Internal server error" },
                    id: null,
                });
            }
        }
    });
    await new Promise((resolve, reject) => {
        httpServer.once("error", reject);
        httpServer.listen(port, host, () => {
            httpServer.removeListener("error", reject);
            console.error(`[${PACKAGE_NAME}] Hosted MCP server listening on http://${host}:${port} (/mcp, /sse, /healthz)`);
            resolve();
        });
    });
    const shutdown = (signal) => {
        console.error(`[${PACKAGE_NAME}] Received ${signal}, shutting down gracefully`);
        for (const [id, session] of sseSessions.entries()) {
            sseSessions.delete(id);
            void session.transport.close();
            void session.server.close();
        }
        httpServer.close(() => {
            process.exit(0);
        });
    };
    process.once("SIGTERM", () => shutdown("SIGTERM"));
    process.once("SIGINT", () => shutdown("SIGINT"));
    return httpServer;
}
const isDirectRun = process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1];
if (isDirectRun) {
    await startHttpServer();
}
