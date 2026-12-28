#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createOrvadoServer } from "./server.js";
import { startHttpServer } from "./http.js";

/**
 * parsePortFlag reads an optional --port <number> CLI argument.
 */
function parsePortFlag(argv: string[]): number | undefined {
  const idx = argv.indexOf("--port");
  if (idx !== -1 && argv[idx + 1]) {
    const parsed = Number(argv[idx + 1]);
    if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) {
      return parsed;
    }
  }
  return undefined;
}

/**
 * parseHostFlag reads an optional --host <addr> CLI argument.
 */
function parseHostFlag(argv: string[]): string | undefined {
  const idx = argv.indexOf("--host");
  if (idx !== -1 && argv[idx + 1]) {
    return argv[idx + 1];
  }
  return undefined;
}

const args = process.argv.slice(2);
const useHttp =
  args.includes("--http") ||
  (process.env.MCP_TRANSPORT || "").toLowerCase() === "http";

if (useHttp) {
  await startHttpServer({
    port: parsePortFlag(args),
    host: parseHostFlag(args),
  });
} else {
  const server = createOrvadoServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
