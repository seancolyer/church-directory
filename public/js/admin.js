/**
 * Admin page logic — send SMS or email to volunteers filtered by geography.
 *
 * Configure API_BASE_URL below with your Cloudflare Worker URL.
 * Configure SHEET_CSV_URL with the same published CSV URL used in directory.js.
 */

// Replace with your Worker URL (e.g., https://church-directory-api.your-subdomain.workers.dev)
const API_BASE_URL = "https://church-directory-api.sean-966.workers.dev";

// Same published CSV URL as directory.js — used here to populate filter dropdowns
const SHEET_CSV_URL = "";

let password = "";
let allVolunteers = [];

async function init() {
  document.getElementById("login-btn").addEventListener("click", login);
  document.getElementById("password").addEventListener("keydown", (e) => {
    if (e.key === "Enter") login();
  });
  document.getElementById("send-sms-btn").addEventListener("click", () => send("sms"));
  document.getElementById("send-email-btn").addEventListener("click", () => send("email"));
}

function login() {
  password = document.getElementById("password").value;
  if (!password) return;

  document.getElementById("login-section").style.display = "none";
  document.getElementById("message-section").style.display = "block";

  loadFilters();
}

async function loadFilters() {
  if (!SHEET_CSV_URL) return;

  try {
    const response = await fetch(SHEET_CSV_URL);
    const csv = await response.text();
    const lines = csv.split("\n").filter((l) => l.trim());

    allVolunteers = lines.slice(1).map((line) => {
      const cells = parseCSVLine(line);
      return {
        region: cells[0]?.trim() || "",
        zone: cells[1]?.trim() || "",
        neighborhood: cells[2]?.trim() || "",
      };
    });

    populateSelect("filter-region", unique(allVolunteers.map((v) => v.region)), "All Regions");
    document.getElementById("filter-region").addEventListener("change", onRegionChange);
    document.getElementById("filter-zone").addEventListener("change", onZoneChange);
  } catch {
    // Filters will remain empty — admin can still send to all
  }
}

function onRegionChange() {
  const region = document.getElementById("filter-region").value;
  const filtered = region ? allVolunteers.filter((v) => v.region === region) : allVolunteers;
  populateSelect("filter-zone", unique(filtered.map((v) => v.zone)), "All Zones");
  populateSelect("filter-neighborhood", unique(filtered.map((v) => v.neighborhood)), "All Neighborhoods");
}

function onZoneChange() {
  const region = document.getElementById("filter-region").value;
  const zone = document.getElementById("filter-zone").value;
  let filtered = allVolunteers;
  if (region) filtered = filtered.filter((v) => v.region === region);
  if (zone) filtered = filtered.filter((v) => v.zone === zone);
  populateSelect("filter-neighborhood", unique(filtered.map((v) => v.neighborhood)), "All Neighborhoods");
}

async function send(type) {
  const message = document.getElementById("message").value.trim();
  const subject = document.getElementById("subject").value.trim();
  const region = document.getElementById("filter-region").value;
  const zone = document.getElementById("filter-zone").value;
  const neighborhood = document.getElementById("filter-neighborhood").value;
  const resultEl = document.getElementById("result");

  if (!message) {
    showResult("Please enter a message.", "error");
    return;
  }

  if (type === "email" && !subject) {
    showResult("Please enter a subject for the email.", "error");
    return;
  }

  if (!API_BASE_URL) {
    showResult("API not configured. Set API_BASE_URL in admin.js.", "error");
    return;
  }

  // Disable buttons while sending
  const smsBtn = document.getElementById("send-sms-btn");
  const emailBtn = document.getElementById("send-email-btn");
  smsBtn.disabled = true;
  emailBtn.disabled = true;

  try {
    const endpoint = type === "sms" ? "/api/send-sms" : "/api/send-email";
    const body = { password, message, region, zone, neighborhood };
    if (type === "email") body.subject = subject;

    const response = await fetch(API_BASE_URL + endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    const data = await response.json();

    if (!response.ok) {
      showResult(data.error || "Failed to send.", "error");
      return;
    }

    const label = type === "sms" ? "SMS messages" : "emails";
    showResult(`Sent ${data.sent} ${label} successfully.`, "success");
  } catch (err) {
    showResult(`Error: ${err.message}`, "error");
  } finally {
    smsBtn.disabled = false;
    emailBtn.disabled = false;
  }
}

function showResult(message, type) {
  const el = document.getElementById("result");
  el.className = `result ${type}`;
  el.textContent = message;
}

function populateSelect(id, values, allLabel) {
  const select = document.getElementById(id);
  select.innerHTML = `<option value="">${allLabel}</option>`;
  values.forEach((val) => {
    if (!val) return;
    const opt = document.createElement("option");
    opt.value = val;
    opt.textContent = val;
    select.appendChild(opt);
  });
}

function unique(arr) {
  return [...new Set(arr)].filter(Boolean).sort();
}

function parseCSVLine(line) {
  const cells = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        cells.push(current);
        current = "";
      } else {
        current += ch;
      }
    }
  }
  cells.push(current);
  return cells;
}

document.addEventListener("DOMContentLoaded", init);
