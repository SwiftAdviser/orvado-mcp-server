# orvado-mcp-server

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-swiftadviser-orvado-mcp-server-9ce7873e/badge.svg)](https://www.tensorblock.co/mcp/servers/github-swiftadviser-orvado-mcp-server-9ce7873e)

MCP (Model Context Protocol) server for **[Orvado](https://orvado.dev)** — generate AI videos (Kling 4.0, MAGI-2, Seedance 2.6, Runway Gen-4.5), images (GPT Image 2.6, Nano Banana 3), and query live USD pricing directly from Claude Code, Cursor, Windsurf, Cline, and OpenClaw.

Supports both **local stdio** (default) and **hosted Streamable HTTP / SSE** (`/mcp`, `/sse`, `/healthz`).

## Tools

- `orvado_list_pricing` — Query live public retail models and USD prices (`https://orvado.dev/v1/pricing`, no API key required).
- `orvado_generate_video` — Submit durable async video generation jobs (`/v1/async/videos`) with automatic refunds on failures.
- `orvado_get_video_task` — Poll task status and retrieve final MP4 URLs.
- `orvado_generate_image` — Generate 1K/2K/4K images (`/v1/images/generations`) with GPT Image 2.6 ($0.02/1K) and Nano Banana 3 ($0.025/1K).

## Local Mode (stdio — Claude Desktop / Cursor / Windsurf / Cline)

```json
{
  "mcpServers": {
    "orvado": {
      "command": "npx",
      "args": ["-y", "github:SwiftAdviser/orvado-mcp-server"],
      "env": {
        "ORVADO_API_KEY": "td-your-orvado-key"
      }
    }
  }
}
```

## Hosted Mode (Streamable HTTP & SSE)

Run the HTTP server locally or deploy with Docker / Kubernetes (`mcp.orvado.dev`):

```bash
# Via CLI flag
node dist/index.js --http --port 3000

# Or via the HTTP entrypoint
PORT=3000 bun run start:http

# Or via Docker
docker build -t orvado-mcp-server .
docker run -p 3000:3000 orvado-mcp-server
```

Hosted endpoints:
- `POST /mcp` — MCP Streamable HTTP (stateless, horizontally scalable)
- `GET /sse` + `POST /messages` — Legacy MCP SSE transport
- `GET /healthz` — Liveness/readiness health probe

In hosted mode, clients pass their own Orvado key via `Authorization: Bearer td-...` (or `X-Orvado-API-Key: td-...`). `orvado_list_pricing` requires no API key.

Remote MCP client configuration:

```json
{
  "mcpServers": {
    "orvado": {
      "url": "https://mcp.orvado.dev/mcp",
      "headers": {
        "Authorization": "Bearer td-your-orvado-key"
      }
    }
  }
}
```

Get an API key at [orvado.dev/dashboard](https://orvado.dev/dashboard). Documentation: [docs.orvado.dev/mcp](https://docs.orvado.dev/mcp). Live pricing: [`https://orvado.dev/v1/pricing`](https://orvado.dev/v1/pricing).
