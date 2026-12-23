import { AGENT_NAMES, AGENTS, PROGRAM_NAMES, type AgentId } from '../../../shared/claude';
import { h } from './dom';
import { icon } from './icons';

/** Shows whether something is by Claude or by ChatGPT, with its icon in its color. */
export function agentMark(agent: AgentId): HTMLElement {
  const name = AGENT_NAMES[agent];
  const attrs = { role: 'img', 'aria-label': name };
  return h('span', { class: 'claude-agent', title: name, attrs, dataset: { agent } }, icon(agent));
}

/** What a list has to choose one of them. Those whose program is missing cannot be chosen. */
export function agentOptions(hasProgram: (agent: AgentId) => boolean): HTMLOptionElement[] {
  return AGENTS.map((agent) => {
    const isThere = hasProgram(agent);
    const name = AGENT_NAMES[agent];
    const option = new Option(isThere ? name : `${name} (not found)`, agent);
    option.disabled = !isThere;
    if (!isThere) option.title = `Install ${PROGRAM_NAMES[agent]} to use it`;
    return option;
  });
}

/** Who was chosen in such a list. */
export function chosenAgent({ value }: HTMLSelectElement): AgentId {
  return value === 'chatgpt' ? 'chatgpt' : 'claude';
}
