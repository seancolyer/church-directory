/**
 * Twilio inbound SMS webhook handler.
 * Receives incoming texts, uses Claude Haiku to parse them,
 * tracks registration state in Workers KV, and writes completed
 * registrations to Google Sheets.
 */
import { validateTwilioSignature, twimlResponse } from "../lib/twilio.js";
import { parseRegistrationMessage } from "../lib/haiku.js";
import { appendRow, findRow } from "../lib/sheets.js";

// Column indices in the Google Sheet (0-indexed)
const COLS = {
  REGION: 0,
  ZONE: 1,
  NEIGHBORHOOD: 2,
  NAME: 3,
  PHONE: 4,
  EMAIL: 5,
  ROLE: 6,
  ACTIVE: 7,
};

const KV_TTL = 86400; // 24 hours — auto-expire incomplete registrations

export async function handleSmsWebhook(request, env) {
  const url = new URL(request.url);
  const requestUrl = `${url.protocol}//${url.host}${url.pathname}`;

  // Validate the request is from Twilio
  const isValid = await validateTwilioSignature(request, env, requestUrl);
  if (!isValid) {
    return new Response("Unauthorized", { status: 403 });
  }

  // Parse the incoming SMS
  const formData = await request.formData();
  const from = formData.get("From");
  const body = formData.get("Body")?.trim();

  if (!from || !body) {
    return twimlResponse("Sorry, I couldn't read your message. Please try again.");
  }

  // Check if volunteer wants to be removed
  if (body.toUpperCase() === "STOP") {
    await env.REGISTRATION_STATE.delete(from);
    return twimlResponse(
      "You've been removed from the registration process. Text us anytime to re-register."
    );
  }

  // Get current conversation state from KV
  const stateJson = await env.REGISTRATION_STATE.get(from);
  const state = stateJson ? JSON.parse(stateJson) : null;

  // Check if this phone is already registered in the sheet
  if (!state && body.toUpperCase() !== "UPDATE") {
    const existing = await findRow(env, COLS.PHONE, from);
    if (existing) {
      // Already registered — prompt for update
      await env.REGISTRATION_STATE.put(
        from,
        JSON.stringify({
          mode: "update",
          extracted: {
            name: existing.row[COLS.NAME],
            email: existing.row[COLS.EMAIL],
            neighborhood: existing.row[COLS.NEIGHBORHOOD],
          },
          history: [],
          sheetRow: existing.rowIndex,
        }),
        { expirationTtl: KV_TTL }
      );
      return twimlResponse(
        `Hi ${existing.row[COLS.NAME]}! You're already registered. What would you like to update? (name, email, or neighborhood)`
      );
    }
  }

  // Parse the message with Claude Haiku
  const result = await parseRegistrationMessage(env, body, state);

  if (result.action === "remove") {
    // Remove from sheet if they exist
    await env.REGISTRATION_STATE.delete(from);
    return twimlResponse(result.reply);
  }

  if (result.complete) {
    // Registration complete — write to Google Sheet
    const { name, email, neighborhood } = result.extracted;
    const row = [
      "", // Region — admin fills in
      "", // Zone — admin fills in
      neighborhood || "",
      name || "",
      from,
      email || "",
      "", // Role — admin fills in
      "Yes", // Active
    ];

    if (state?.mode === "update" && state?.sheetRow) {
      // Update existing row
      const { updateRow } = await import("../lib/sheets.js");
      await updateRow(
        env,
        `Sheet1!A${state.sheetRow}:H${state.sheetRow}`,
        row
      );
    } else {
      await appendRow(env, row);
    }

    // Clear KV state
    await env.REGISTRATION_STATE.delete(from);

    return twimlResponse(result.reply);
  }

  // Registration in progress — update KV state
  const updatedHistory = [...(state?.history || [])];
  updatedHistory.push({ role: "user", content: body });
  updatedHistory.push({ role: "assistant", content: result.reply });

  // Keep only last 10 messages to avoid KV size limits
  const trimmedHistory = updatedHistory.slice(-10);

  await env.REGISTRATION_STATE.put(
    from,
    JSON.stringify({
      mode: state?.mode || "register",
      extracted: result.extracted,
      history: trimmedHistory,
      sheetRow: state?.sheetRow || null,
    }),
    { expirationTtl: KV_TTL }
  );

  return twimlResponse(result.reply);
}
