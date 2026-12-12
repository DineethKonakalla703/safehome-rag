import Anthropic from '@anthropic-ai/sdk';
import { aiConfig } from './aiConfig.js';
import { parseClaudeJson } from './claudeJsonParser.js';

export async function callClaudeJson(systemPrompt, userPrompt, fallbackValue) {
  if (!process.env.ANTHROPIC_API_KEY) return fallbackValue;
  const model = process.env.CLAUDE_MODEL || aiConfig.model;
  try {
    if (globalThis.__safehomeClaudeMeter?.beforeCall) {
      globalThis.__safehomeClaudeMeter.beforeCall({ caller: 'callClaudeJson', model });
    }
    const client = new Anthropic({
      apiKey: process.env.ANTHROPIC_API_KEY,
      maxRetries: globalThis.__safehomeClaudeMeter ? 0 : 2,
    });
    const response = await client.messages.create({
      model,
      max_tokens: globalThis.__safehomeClaudeMeter?.maxOutputTokens || 1024,
      temperature: 0,
      system: `${systemPrompt}\nReturn valid JSON only. Do not include markdown fences or commentary.`,
      messages: [{ role: 'user', content: userPrompt }],
    }, { signal: AbortSignal.timeout(Number(process.env.AI_REQUEST_TIMEOUT_MS || 30000)) });
    if (globalThis.__safehomeClaudeMeter?.afterCall) {
      globalThis.__safehomeClaudeMeter.afterCall({ caller: 'callClaudeJson', model, response });
    }
    const text = response.content.filter((item) => item.type === 'text').map((item) => item.text).join('\n');
    return parseClaudeJson(text) ?? fallbackValue;
  } catch (error) {
    if (globalThis.__safehomeClaudeMeter?.onError) {
      globalThis.__safehomeClaudeMeter.onError({ caller: 'callClaudeJson', error });
    }
    console.warn(`Claude request failed; safe fallback used (${error.name || 'Error'}: ${error.message}).`);
    return fallbackValue;
  }
}

export async function callClaudeVisionJson(systemPrompt, userPrompt, imageBase64, mediaType, fallbackValue) {
  if (!process.env.ANTHROPIC_API_KEY) return fallbackValue;
  try {
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const response = await client.messages.create({ model: process.env.CLAUDE_MODEL || aiConfig.model, max_tokens: 1000, temperature: 0, system: `${systemPrompt}\nReturn valid JSON only.`, messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: mediaType, data: imageBase64 } }, { type: 'text', text: userPrompt }] }] }, { signal: AbortSignal.timeout(Number(process.env.AI_REQUEST_TIMEOUT_MS || 30000)) });
    const text = response.content.filter((item) => item.type === 'text').map((item) => item.text).join('\n');
    return parseClaudeJson(text) ?? fallbackValue;
  } catch (error) { console.warn(`Claude vision failed; image retained without AI analysis (${error.name || 'Error'}).`); return fallbackValue; }
}
