/**
 * Outbound email handler — sends a message to volunteers filtered by geography.
 * Called from the admin page.
 */
import { sendEmail } from "../lib/sendgrid.js";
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

export async function handleSendEmail(request, env) {
  // Verify admin password
  const body = await request.json();
  if (body.password !== env.ADMIN_PASSWORD) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { subject, message, region, zone, neighborhood } = body;
  if (!message || !subject) {
    return Response.json(
      { error: "Subject and message are required" },
      { status: 400 }
    );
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
    return !!row[COLS.EMAIL];
  });

  if (volunteers.length === 0) {
    return Response.json({ error: "No matching volunteers found" }, { status: 404 });
  }

  // Collect email addresses and send as a batch
  const emails = volunteers.map((row) => row[COLS.EMAIL]);

  try {
    await sendEmail(env, { to: emails, subject, text: message });
    return Response.json({ sent: emails.length, total: volunteers.length });
  } catch (error) {
    return Response.json(
      { error: `Email send failed: ${error.message}` },
      { status: 500 }
    );
  }
}
