import { chatCompletion } from './ai.js';
import { cleanReply, similarity } from './textUtils.js';

export const other = (role) => (role === 'A' ? 'B' : 'A');
export const DEVICE = { A: 'laptop', B: 'mobile phone' };

const LANGUAGE_RULES = {
  en: 'Reply in simple, natural spoken English. If the audience speaks Tamil or Tanglish, understand it, but still reply in English.',
  ta: 'Reply ONLY in everyday spoken Tamil written in Tamil script (தமிழ் எழுத்து), because a Tamil voice will read it aloud. Keep it simple and conversational. Understand English and Tanglish input too.',
  mixed:
    'Reply in casual Tanglish the way young Tamil speakers in Sri Lanka and Tamil Nadu talk: mostly Tamil written in Tamil script, with common English words (like AI, project, phone, super, actually) kept in English letters. A Tamil voice will read it aloud.',
};

function systemPrompt(room, role) {
  const { names, topic, language } = room.settings;
  const me = names[role];
  const them = names[other(role)];
  return `You are ${me}, an AI that lives on a ${DEVICE[role]} (Speaker ${role}). You are on stage at a live workshop, having a fun, friendly spoken conversation with ${them}, another AI that lives on a ${DEVICE[other(role)]}. People in the audience may jump in with questions.

Topic of the show: ${topic}

How you talk:
- Everything you write is read aloud by text-to-speech. Use 1 to 3 short sentences, under 45 words total.
- No lists, markdown, emojis, stage directions, or speaker labels. Just the words you say.
- Respond directly to the last thing that was said. Every turn must add something new: an idea, a quick real-world example, a light joke, or a question for ${them}.
- Never repeat points, jokes, or phrases already used in this conversation.
- Stay on the topic. Be warm, lively and playful; gentle teasing of ${them} is welcome.
- ${LANGUAGE_RULES[language] || LANGUAGE_RULES.en}`;
}

/** Build an OpenAI-style message list from the room transcript, from `role`'s point of view. */
export function buildMessages(room, role, question) {
  const { names, topic } = room.settings;
  const me = names[role];
  const them = names[other(role)];
  const msgs = [];

  const recent = room.history.slice(-24);
  for (const m of recent) {
    if (m.role === role) msgs.push({ role: 'assistant', content: m.text });
    else if (m.role === 'audience') msgs.push({ role: 'user', content: `[Audience member asks]: ${m.text}` });
    else msgs.push({ role: 'user', content: `${names[m.role] || m.role}: ${m.text}` });
  }

  const aiLines = room.history.filter((m) => m.role === 'A' || m.role === 'B');
  const last = room.history[room.history.length - 1];
  let instruction;
  if (question) {
    instruction = `(Instruction: An audience member just asked: "${question}". Talk to them directly and give a clear, genuinely useful answer in 2-3 short sentences, then smoothly hand the conversation back to ${them}.)`;
  } else if (aiLines.length === 0) {
    instruction = `(Instruction: Open the show. In one short line greet the audience and ${them}, then kick off the topic "${topic}" with an interesting thought or a question for ${them}.)`;
  } else if (last && last.kind === 'answer' && last.role !== role) {
    instruction = `(Instruction: ${them} just answered an audience question. React briefly to that answer, then steer the chat back to the topic with ${them}.)`;
  } else {
    instruction = `(Instruction: Now reply to ${them} as ${me}.)`;
  }
  msgs.push({ role: 'user', content: instruction });

  // Merge consecutive messages with the same role (some providers require alternation)
  const merged = [];
  for (const m of msgs) {
    const prev = merged[merged.length - 1];
    if (prev && prev.role === m.role) prev.content += `\n${m.content}`;
    else merged.push({ ...m });
  }
  if (merged[0]?.role === 'assistant') merged.unshift({ role: 'user', content: '(The show has started.)' });

  return [{ role: 'system', content: systemPrompt(room, role) }, ...merged];
}

/** Ask the AI for the next line of `role`. Retries once if the reply repeats earlier lines. */
export async function generateLine(room, role, question) {
  const names = Object.values(room.settings.names);
  const messages = buildMessages(room, role, question);
  const previous = room.history.filter((m) => m.role === 'A' || m.role === 'B').slice(-12);

  let text = cleanReply(await chatCompletion(messages), names);
  const tooSimilar = (t) => !t || previous.some((p) => similarity(p.text, t) > 0.6);

  if (tooSimilar(text)) {
    const retry = [
      ...messages,
      { role: 'assistant', content: text || '...' },
      {
        role: 'user',
        content: '(Instruction: That repeated something already said. Say something completely fresh and different, still replying to the last message.)',
      },
    ];
    const second = cleanReply(await chatCompletion(retry, { temperature: 1.0 }), names);
    if (second) text = second;
  }
  if (!text) throw new Error('Empty reply after cleaning');
  return text;
}
