/**
 * Claude Haiku integration for parsing SMS registration messages.
 */
import Anthropic from "@anthropic-ai/sdk";

const SYSTEM_PROMPT = `You are an SMS registration assistant for a church volunteer directory. Your job is to collect volunteer information through a natural text conversation.

Required fields to collect:
- name (full name)
- email (email address)
- address (their address — can be a full street address or just a zip code, either is fine)

You will receive the conversation history and the volunteer's latest message. Respond with JSON only — no markdown, no explanation.

Response format:
{
  "extracted": {
    "name": "string or null",
    "email": "string or null",
    "address": "string or null",
    "zip": "string or null"
  },
  "reply": "Your friendly reply text to send back via SMS",
  "complete": false
}

Rules:
- Set "complete" to true only when all three required fields (name, email, address) have been collected and confirmed.
- For address: accept a full address or just a zip code. If they give a full address, also extract the zip code into the "zip" field. If they only give a zip code, put it in both "address" and "zip".
- If the volunteer corrects a previously given field, update it in "extracted".
- If the volunteer wants to update their existing info (says UPDATE, CHANGE, etc.), ask which field they want to change.
- If the volunteer says STOP or REMOVE, set reply to a confirmation and set "action": "remove".
- Be friendly and concise — these are SMS messages, keep replies short.
- If you can infer a field from context, do so, but confirm it.
- Always include ALL previously extracted fields in the "extracted" object, not just new ones.`;

/**
 * Parse an incoming SMS message using Claude Haiku.
 * @param {object} env - Worker environment with ANTHROPIC_API_KEY
 * @param {string} message - The incoming SMS text
 * @param {object} state - Current registration state from KV (or null for new)
 * @returns {object} { extracted, reply, complete, action? }
 */
export async function parseRegistrationMessage(env, message, state) {
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });

  const conversationHistory = state?.history || [];

  const messages = [
    ...conversationHistory,
    { role: "user", content: message },
  ];

  const response = await client.messages.create({
    model: "claude-haiku-4-5-20251001",
    max_tokens: 300,
    system: SYSTEM_PROMPT,
    messages,
  });

  const text = response.content[0].text;

  try {
    const parsed = JSON.parse(text);

    // Merge with existing extracted fields (preserve previously collected data)
    const extracted = {
      ...(state?.extracted || {}),
      ...Object.fromEntries(
        Object.entries(parsed.extracted || {}).filter(([, v]) => v !== null)
      ),
    };

    return {
      extracted,
      reply: parsed.reply,
      complete: parsed.complete || false,
      action: parsed.action || null,
    };
  } catch {
    // If Haiku returns non-JSON, treat as an error and ask the user to try again
    return {
      extracted: state?.extracted || {},
      reply: "Sorry, I had trouble understanding that. Could you try again?",
      complete: false,
      action: null,
    };
  }
}
