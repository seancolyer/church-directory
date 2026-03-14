/**
 * Main Cloudflare Worker entry point.
 * Routes requests to the appropriate handler.
 */
import { handleSmsWebhook } from "./workers/sms-webhook.js";
import { handleSendSms } from "./workers/send-sms.js";
import { handleSendEmail } from "./workers/send-email.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // API routes
    if (url.pathname === "/api/sms-webhook" && request.method === "POST") {
      return handleSmsWebhook(request, env);
    }

    if (url.pathname === "/api/send-sms" && request.method === "POST") {
      return handleSendSms(request, env);
    }

    if (url.pathname === "/api/send-email" && request.method === "POST") {
      return handleSendEmail(request, env);
    }

    return new Response("Not found", { status: 404 });
  },
};
