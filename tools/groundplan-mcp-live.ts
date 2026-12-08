#!/usr/bin/env node
/**
 * Live MCP server for a checkout: `npm run mcp:live`.
 *
 * Same server the packaged app runs with `Groundplan --mcp`. It forwards every
 * tool call to the Groundplan window that is open, so the app must be running
 * with Settings → AI assistants switched on.
 */
import { runMcpStdio } from '../src/agent/mcp-stdio.js';

void runMcpStdio({ version: 'dev' }).then(() => process.exit(0));
