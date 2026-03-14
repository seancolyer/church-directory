/**
 * Outbound SMS handler — sends a message to volunteers filtered by geography.
 * Called from the admin page.
 */
import { sendSms } from "../lib/twilio.js";
import { readSheet } from "../lib/sheets.js";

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

export async function handleSendSms(request, env) {
  // Verify admin password
  const body = await request.json();
  if (body.password !== env.ADMIN_PASSWORD) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { message, region, zone, neighborhood } = body;
  if (!message) {
    return Response.json({ error: "Message is required" }, { status: 400 });
  }

  // Read volunteers from sheet
  const rows = await readSheet(env);
  if (rows.length < 2) {
    return Response.json({ error: "No volunteers found" }, { status: 404 });
  }

  // Filter by geography (skip header row)
  const volunteers = rows.slice(1).filter((row) => {
    if (row[COLS.ACTIVE]?.toLowerCase() !== "yes") return false;
    if (region && row[COLS.REGION] !== region) return false;
    if (zone && row[COLS.ZONE] !== zone) return false;
    if (neighborhood && row[COLS.NEIGHBORHOOD] !== neighborhood) return false;
    return !!row[COLS.PHONE];
  });

  if (volunteers.length === 0) {
    return Response.json({ error: "No matching volunteers found" }, { status: 404 });
  }

  // Send SMS to each volunteer
  const results = await Promise.allSettled(
    volunteers.map((row) => sendSms(env, row[COLS.PHONE], message))
  );

  const sent = results.filter((r) => r.status === "fulfilled").length;
  const failed = results.filter((r) => r.status === "rejected").length;

  return Response.json({ sent, failed, total: volunteers.length });
}
