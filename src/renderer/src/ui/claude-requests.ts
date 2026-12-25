/** What an AI asks the user: whether it may do something, and questions with choices. */

import {
  readQuestions,
  type ClaudeQuestion,
  type PermissionAnswer,
  type PermissionRequest,
} from '../../../shared/claude';
import { nameTool, toolDetails, type MessageContext } from './claude-messages';
import { h } from './dom';
import { icon, type IconName } from './icons';
import { button } from './settings-dialog';

/** @param name Who asks. */
export function renderRequest(
  request: PermissionRequest,
  name: string,
  context: MessageContext,
  answer: (answer: PermissionAnswer) => void,
): HTMLElement {
  const questions = request.tool === 'AskUserQuestion' ? readQuestions(request.input) : [];
  return questions.length > 0
    ? questionForm(request.id, name, questions, answer)
    : permissionForm(request, name, context, answer);
}

function permissionForm(
  { tool, input, reason, canRemember }: PermissionRequest,
  name: string,
  context: MessageContext,
  answer: (answer: PermissionAnswer) => void,
): HTMLElement {
  const { title, subject } = nameTool(tool, input, context.folder);
  const instead = h('input', {
    attrs: {
      placeholder: `If not, what should ${name} do instead?`,
      'aria-label': `What ${name} should do instead`,
    },
  });
  const deny = (): void => {
    const message = instead.value.trim();
    answer(message === '' ? { allow: false } : { allow: false, message });
  };
  const allow = withIcon(
    'check',
    h('button', { class: 'primary', text: 'Allow', attrs: { type: 'button' } }),
  );
  allow.addEventListener('click', () => answer({ allow: true }));
  const form = h(
    'form',
    { class: 'claude-request', attrs: { 'aria-label': `${name} asks to use ${title}` } },
    h(
      'div',
      { class: 'claude-request-title' },
      icon('shield'),
      h('p', {}, `${name} asks for permission: `, h('strong', { text: title }), ` ${subject}`),
    ),
    reason !== undefined && h('p', { class: 'dim', text: reason }),
    h('div', { class: 'claude-request-details' }, ...toolDetails(tool, input, context)),
    instead,
    h(
      'div',
      { class: 'claude-buttons' },
      allow,
      canRemember &&
        withIcon(
          'repeat',
          titled(
            button('Allow Similar', () => answer({ allow: true, remember: true })),
            'Also allows the like in this chat, until its program ends',
          ),
        ),
      withIcon(
        'shield',
        titled(
          button('Allow All in This Chat', () => answer({ allow: true, everything: true })),
          `${name} no longer asks before it runs commands, opens web pages or changes files in this chat, also outside of the project`,
        ),
      ),
      withIcon('close', button('Deny', deny)),
    ),
  );
  // Enter in the text field, which is about not allowing it.
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (instead.value.trim() !== '') deny();
  });
  return form;
}

function titled(element: HTMLButtonElement, title: string): HTMLButtonElement {
  element.title = title;
  return element;
}

function withIcon(name: IconName, element: HTMLButtonElement): HTMLButtonElement {
  element.prepend(icon(name));
  return element;
}

function questionForm(
  id: string,
  name: string,
  questions: readonly ClaudeQuestion[],
  answer: (answer: PermissionAnswer) => void,
): HTMLElement {
  const submit = withIcon(
    'send',
    h('button', { class: 'primary', text: 'Answer', attrs: { type: 'submit' } }),
  );
  const fields = questions.map((question, i) => questionField(question, `claude-${id}-${i}`));
  const update = (): void => {
    submit.disabled = fields.some(({ read }) => read() === '');
  };
  const form = h(
    'form',
    { class: 'claude-request', attrs: { 'aria-label': `${name} has a question` } },
    ...fields.map(({ element }) => element),
    h(
      'div',
      { class: 'claude-buttons' },
      submit,
      withIcon(
        'close',
        button('Skip', () => {
          answer({ allow: false, message: 'I do not want to answer this. Decide it yourself.' });
        }),
      ),
    ),
  );
  form.addEventListener('input', update);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (submit.disabled) return;
    const answers = Object.fromEntries(
      fields.map(({ read }, i) => [questions[i]!.question, read()]),
    );
    answer({ allow: true, answers });
  });
  update();
  return form;
}

function questionField(
  { question, multiSelect, options }: ClaudeQuestion,
  name: string,
): { element: HTMLElement; read: () => string } {
  const type = multiSelect ? 'checkbox' : 'radio';
  const choices = options.map(({ label, description }) => {
    const input = h('input', { attrs: { type, name } });
    const text = h(
      'span',
      {},
      h('strong', { text: label }),
      description !== '' && h('span', { class: 'dim', text: ` ${description}` }),
    );
    return { label, input, element: h('label', {}, input, text) };
  });
  const other = h('input', {
    attrs: { placeholder: 'Something else', 'aria-label': `Another answer to: ${question}` },
  });
  if (!multiSelect) {
    // One answer: writing one takes back the choice, and the other way around.
    other.addEventListener('input', () => {
      if (other.value.trim() !== '') for (const { input } of choices) input.checked = false;
    });
    for (const { input } of choices) input.addEventListener('input', () => (other.value = ''));
  }
  const element = h(
    'fieldset',
    {},
    h('legend', {}, icon('question'), question),
    ...choices.map((choice) => choice.element),
    other,
  );
  const read = (): string => {
    const chosen = choices.filter(({ input }) => input.checked).map(({ label }) => label);
    return [...chosen, other.value.trim()].filter((text) => text !== '').join(', ');
  };
  return { element, read };
}
