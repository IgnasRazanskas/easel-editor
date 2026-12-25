import { CLAUDE_TOOLS, EASEL_SERVER } from '../../shared/claude-tools';
import type { ToolResult } from '../../shared/claude';
import { offered, type PackageTool } from '../../shared/package-tools';
import { asRecord } from '../../shared/records';
import type { Message } from './claude-process';

/** The version of the protocol that is used if the program does not ask for one. */
const PROTOCOL_VERSION = '2025-06-18';
const METHOD_NOT_FOUND = -32601;

/**
 * Offers the tools of Easel to Claude Code, as a server of the Model Context Protocol. The messages
 * go through the program's own input and output, so there is no port that others could use.
 * @param message A JSON-RPC message for the server.
 * @param packageTools What packages add to the tools of Easel.
 * @param call Runs a tool.
 * @returns The answer to it.
 */
export async function answerToolServer(
  message: Message,
  packageTools: readonly PackageTool[],
  call: (name: string, input: Record<string, unknown>) => Promise<ToolResult>,
): Promise<Message> {
  const { id = 0, method } = message;
  const params = asRecord(message.params);
  const tools = [...CLAUDE_TOOLS, ...packageTools];
  const reply = (result: Message): Message => ({ jsonrpc: '2.0', id, result });
  switch (method) {
    case 'initialize':
      return reply({
        protocolVersion: params.protocolVersion ?? PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: EASEL_SERVER, version: '1.0.0' },
      });
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: tools.map(offered) });
    case 'tools/call': {
      const { text, isError = false } = await run(String(params.name), asRecord(params.arguments));
      return reply({ content: [{ type: 'text', text }], isError });
    }
  }
  // Notifications have no answer, but the program waits for one to every message.
  if (typeof method === 'string' && method.startsWith('notifications/')) return reply({});
  const error = { code: METHOD_NOT_FOUND, message: `${String(method)} is not supported` };
  return { jsonrpc: '2.0', id, error };

  async function run(name: string, input: Record<string, unknown>): Promise<ToolResult> {
    if (!tools.some((tool) => tool.name === name)) {
      return { text: `There is no tool ${name}.`, isError: true };
    }
    try {
      return await call(name, input);
    } catch (error) {
      return { text: (error as Error).message, isError: true };
    }
  }
}
