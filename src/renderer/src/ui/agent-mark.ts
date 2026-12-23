import { AGENT_NAMES, type AgentId } from '../../../shared/claude';
import { h } from './dom';
import { icon } from './icons';

/** Shows whether something is by Claude or by ChatGPT, with its icon in its color. */
export function agentMark(agent: AgentId): HTMLElement {
  const name = AGENT_NAMES[agent];
  const attrs = { role: 'img', 'aria-label': name };
  return h('span', { class: 'claude-agent', title: name, attrs, dataset: { agent } }, icon(agent));
}
