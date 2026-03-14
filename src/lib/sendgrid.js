/**
 * SendGrid v3 REST API helper using fetch.
 * Docs: https://docs.sendgrid.com/api-reference/mail-send/mail-send
 */

/**
 * Send an email via SendGrid REST API.
 * @param {object} env - Worker environment with SENDGRID_API_KEY
 * @param {object} options - { to, subject, text, html? }
 *   - to: string email or array of email strings
 */
export async function sendEmail(env, { to, subject, text, html }) {
  const recipients = Array.isArray(to) ? to : [to];
  const personalizations = [
    {
      to: recipients.map((email) => ({ email })),
    },
  ];

  const response = await fetch("https://api.sendgrid.com/v3/mail/send", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.SENDGRID_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      personalizations,
      from: { email: env.SENDGRID_FROM_EMAIL || "noreply@example.com" },
      subject,
      content: [
        { type: "text/plain", value: text },
        ...(html ? [{ type: "text/html", value: html }] : []),
      ],
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`SendGrid send failed (${response.status}): ${error}`);
  }

  return { success: true, status: response.status };
}
