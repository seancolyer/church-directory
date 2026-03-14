/**
 * Twilio inbound SMS webhook handler.
 * Receives incoming texts, uses Claude Haiku to parse them,
 * tracks registration state in Workers KV, and writes completed
 * registrations to Google Sheets.
 *
 * Zone/Region are auto-assigned by looking up the volunteer's zip code
 * in the "Zones" tab of the Google Sheet.
 */
import { validateTwilioSignature, twimlResponse } from "../lib/twilio.js";
import { parseRegistrationMessage } from "../lib/haiku.js";
import { appendRow, findRow, readSheet, updateRow } from "../lib/sheets.js";

// Column indices in the Volunteers sheet (0-indexed)
const COLS = {
  REGION: 0,
  ZONE: 1,
  NAME: 2,
  PHONE: 3,
  EMAIL: 4,
  ADDRESS: 5,
  ZIP: 6,
  ROLE: 7,
  ACTIVE: 8,
};

// Column indices in the Zones sheet
const ZONE_COLS = {
  ZIP: 0,
  ZONE: 1,
  REGION: 2,
};

const KV_TTL = 86400; // 24 hours — auto-expire incomplete registrations

/**
 * Look up zone and region for a zip code from the Zones sheet tab.
 * @returns {{ zone: string, region: string } | null}
 */
async function lookupZone(env, zip) {
  if (!zip) return null;
  try {
    const rows = await readSheet(env, "Zones");
    for (let i = 1; i < rows.length; i++) {
      if (rows[i][ZONE_COLS.ZIP] === zip) {
        return {
          zone: rows[i][ZONE_COLS.ZONE] || "",
          region: rows[i][ZONE_COLS.REGION] || "",
        };
      }
    }
  } catch {
    // Zones sheet may not exist yet — return null
  }
  return null;
}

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
    const existing = await findRow(env, COLS.PHONE, from, "Volunteers");
    if (existing) {
      await env.REGISTRATION_STATE.put(
        from,
        JSON.stringify({
          mode: "update",
          extracted: {
            name: existing.row[COLS.NAME],
            email: existing.row[COLS.EMAIL],
            address: existing.row[COLS.ADDRESS],
            zip: existing.row[COLS.ZIP],
          },
          history: [],
          sheetRow: existing.rowIndex,
        }),
        { expirationTtl: KV_TTL }
      );
      return twimlResponse(
        `Hi ${existing.row[COLS.NAME]}! You're already registered. What would you like to update? (name, email, or address)`
      );
    }
  }

  // Parse the message with Claude Haiku
  const result = await parseRegistrationMessage(env, body, state);

  if (result.action === "remove") {
    await env.REGISTRATION_STATE.delete(from);
    return twimlResponse(result.reply);
  }

  if (result.complete) {
    const { name, email, address, zip } = result.extracted;

    // Look up zone/region from the Zones sheet
    const zoneInfo = await lookupZone(env, zip);

    const row = [
      zoneInfo?.region || "", // Region — auto-assigned or admin fills in
      zoneInfo?.zone || "",   // Zone — auto-assigned or admin fills in
      name || "",
      from,
      email || "",
      address || "",
      zip || "",
      "", // Role — admin fills in
      "Yes", // Active
    ];

    if (state?.mode === "update" && state?.sheetRow) {
      await updateRow(
        env,
        `Volunteers!A${state.sheetRow}:I${state.sheetRow}`,
        row
      );
    } else {
      await appendRow(env, row, "Volunteers");
    }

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
