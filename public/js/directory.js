/**
 * Fetches published Google Sheet CSV and renders a filterable volunteer directory.
 * No contact info (phone/email/address) is shown — only name, role, and geography.
 *
 * Configure SHEET_CSV_URL below with your published Google Sheet CSV URL.
 */

// Replace with your published Google Sheet CSV URL:
// File > Share > Publish to web > CSV
const SHEET_CSV_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vQtiwhh5XkH2YlF4ZsMhjgKaQj-JgpruWLq4bXE0IptzKZwqFmpjWELtjVgDTt6lvTSgLX6ACk3tZ0f/pub?output=csv";

// Column indices in the full sheet CSV
// Volunteers tab: Region, Zone, Name, Phone, Email, Address, Zip, Role, Active
const COLS = {
  REGION: 0,
  ZONE: 1,
  NAME: 2,
  // Phone (3), Email (4), Address (5), Zip (6) — never displayed
  ROLE: 7,
  ACTIVE: 8,
};

let allVolunteers = [];

async function init() {
  const directoryEl = document.getElementById("directory");

  if (!SHEET_CSV_URL) {
    directoryEl.innerHTML =
      '<div class="error">Directory not configured. Set SHEET_CSV_URL in directory.js.</div>';
    return;
  }

  try {
    const response = await fetch(SHEET_CSV_URL);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const csv = await response.text();
    allVolunteers = parseCsv(csv);

    populateFilters();
    render();

    document.getElementById("search").addEventListener("input", render);
    document.getElementById("filter-region").addEventListener("change", onRegionChange);
    document.getElementById("filter-zone").addEventListener("change", render);
  } catch (err) {
    directoryEl.innerHTML = `<div class="error">Failed to load directory: ${err.message}</div>`;
  }
}

function parseCsv(csv) {
  const lines = csv.split("\n").filter((line) => line.trim());
  if (lines.length < 2) return [];

  return lines
    .slice(1)
    .map((line) => {
      const cells = parseCSVLine(line);
      return {
        region: cells[COLS.REGION]?.trim() || "",
        zone: cells[COLS.ZONE]?.trim() || "",
        name: cells[COLS.NAME]?.trim() || "",
        role: cells[COLS.ROLE]?.trim() || "",
        active: cells[COLS.ACTIVE]?.trim().toLowerCase() || "",
      };
    })
    .filter((v) => v.active === "yes" && v.name);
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

function populateFilters() {
  populateSelect("filter-region", unique(allVolunteers.map((v) => v.region)), "All Regions");
  populateSelect("filter-zone", unique(allVolunteers.map((v) => v.zone)), "All Zones");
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

function onRegionChange() {
  const region = document.getElementById("filter-region").value;
  const filtered = region
    ? allVolunteers.filter((v) => v.region === region)
    : allVolunteers;

  populateSelect("filter-zone", unique(filtered.map((v) => v.zone)), "All Zones");
  render();
}

function render() {
  const search = document.getElementById("search").value.toLowerCase();
  const region = document.getElementById("filter-region").value;
  const zone = document.getElementById("filter-zone").value;

  const filtered = allVolunteers.filter((v) => {
    if (region && v.region !== region) return false;
    if (zone && v.zone !== zone) return false;
    if (search && !v.name.toLowerCase().includes(search)) return false;
    return true;
  });

  const directoryEl = document.getElementById("directory");
  const countEl = document.getElementById("count");

  countEl.textContent = `${filtered.length} volunteer${filtered.length !== 1 ? "s" : ""}`;

  if (filtered.length === 0) {
    directoryEl.innerHTML = '<div class="empty">No volunteers found.</div>';
    return;
  }

  directoryEl.innerHTML = filtered
    .map(
      (v) => `
    <div class="volunteer-card">
      <div>
        <div class="name">${escapeHtml(v.name)}</div>
        <div class="meta">${v.zone ? escapeHtml(v.zone) : ""}${v.zone && v.region ? " · " : ""}${v.region ? escapeHtml(v.region) : ""}</div>
      </div>
      ${v.role ? `<span class="badge">${escapeHtml(v.role)}</span>` : ""}
    </div>`
    )
    .join("");
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

document.addEventListener("DOMContentLoaded", init);
