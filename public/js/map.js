/**
 * Volunteer map page — plots volunteers on a Leaflet.js map by zip code.
 * Loads zip code centroids from /data/zipcodes.json (VA-area zips starting with 2).
 *
 * Configure SHEET_CSV_URL below with the same published Google Sheet CSV URL.
 */

// Same published CSV URL as directory.js
const SHEET_CSV_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vQtiwhh5XkH2YlF4ZsMhjgKaQj-JgpruWLq4bXE0IptzKZwqFmpjWELtjVgDTt6lvTSgLX6ACk3tZ0f/pub?output=csv";

// Column indices in the full sheet CSV
// Volunteers tab: Region, Zone, Name, Phone, Email, Address, Zip, Role, Active
const COLS = {
  REGION: 0,
  ZONE: 1,
  NAME: 2,
  ZIP: 6,
  ROLE: 7,
  ACTIVE: 8,
};

// Zone colors for map markers
const ZONE_COLORS = [
  "#2563eb", "#dc2626", "#16a34a", "#d97706", "#7c3aed",
  "#db2777", "#0891b2", "#65a30d", "#ea580c", "#6366f1",
];

let map;
let allVolunteers = [];
let zipData = {};
let markers = [];

async function init() {
  // Initialize map centered on Virginia
  map = L.map("map").setView([37.5, -79.0], 7);

  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    maxZoom: 18,
  }).addTo(map);

  try {
    // Load zip code data and volunteer data in parallel
    const [zipResponse, csvResponse] = await Promise.all([
      fetch("/data/zipcodes.json"),
      fetch(SHEET_CSV_URL),
    ]);

    if (!zipResponse.ok) throw new Error("Failed to load zip code data");
    if (!csvResponse.ok) throw new Error("Failed to load volunteer data");

    zipData = await zipResponse.json();
    const csv = await csvResponse.text();
    allVolunteers = parseCsv(csv);

    populateFilters();
    renderMap();

    document.getElementById("filter-region").addEventListener("change", onRegionChange);
    document.getElementById("filter-zone").addEventListener("change", renderMap);
  } catch (err) {
    document.getElementById("count").textContent = `Error: ${err.message}`;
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
        zip: cells[COLS.ZIP]?.trim() || "",
        role: cells[COLS.ROLE]?.trim() || "",
        active: cells[COLS.ACTIVE]?.trim().toLowerCase() || "",
      };
    })
    .filter((v) => v.active === "yes" && v.name && v.zip);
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

function onRegionChange() {
  const region = document.getElementById("filter-region").value;
  const filtered = region
    ? allVolunteers.filter((v) => v.region === region)
    : allVolunteers;
  populateSelect("filter-zone", unique(filtered.map((v) => v.zone)), "All Zones");
  renderMap();
}

function renderMap() {
  const region = document.getElementById("filter-region").value;
  const zone = document.getElementById("filter-zone").value;

  // Clear existing markers
  markers.forEach((m) => map.removeLayer(m));
  markers = [];

  const filtered = allVolunteers.filter((v) => {
    if (region && v.region !== region) return false;
    if (zone && v.zone !== zone) return false;
    return true;
  });

  // Build zone → color mapping
  const zones = unique(allVolunteers.map((v) => v.zone));
  const zoneColorMap = {};
  zones.forEach((z, i) => {
    zoneColorMap[z] = ZONE_COLORS[i % ZONE_COLORS.length];
  });

  // Group volunteers by zip to avoid overlapping markers
  const byZip = {};
  filtered.forEach((v) => {
    if (!byZip[v.zip]) byZip[v.zip] = [];
    byZip[v.zip].push(v);
  });

  const bounds = [];

  Object.entries(byZip).forEach(([zip, volunteers]) => {
    const coords = zipData[zip];
    if (!coords) return;

    const [lat, lng] = coords;
    bounds.push([lat, lng]);

    // Use the zone of the first volunteer for marker color
    const color = zoneColorMap[volunteers[0].zone] || "#6b7280";

    const marker = L.circleMarker([lat, lng], {
      radius: Math.min(6 + volunteers.length * 2, 20),
      fillColor: color,
      color: "#fff",
      weight: 2,
      opacity: 1,
      fillOpacity: 0.8,
    }).addTo(map);

    // Build popup with volunteer names
    const names = volunteers
      .map((v) => `<strong>${escapeHtml(v.name)}</strong>${v.role ? ` — ${escapeHtml(v.role)}` : ""}`)
      .join("<br>");
    const popupContent = `<div style="font-size:13px;"><div style="font-weight:600;margin-bottom:4px;">${escapeHtml(zip)}${volunteers[0].zone ? ` · ${escapeHtml(volunteers[0].zone)}` : ""}</div>${names}</div>`;
    marker.bindPopup(popupContent);

    markers.push(marker);
  });

  // Fit map to markers
  if (bounds.length > 0) {
    map.fitBounds(bounds, { padding: [30, 30] });
  }

  // Update count
  document.getElementById("count").textContent =
    `${filtered.length} volunteer${filtered.length !== 1 ? "s" : ""} across ${Object.keys(byZip).filter((z) => zipData[z]).length} zip codes`;

  // Render legend
  renderLegend(zoneColorMap, zone);
}

function renderLegend(zoneColorMap, activeZone) {
  const legendEl = document.getElementById("legend");
  const entries = Object.entries(zoneColorMap).filter(
    ([z]) => !activeZone || z === activeZone
  );

  if (entries.length === 0) {
    legendEl.innerHTML = "";
    return;
  }

  legendEl.innerHTML =
    "<h3>Zones</h3>" +
    entries
      .map(
        ([z, color]) =>
          `<div class="legend-item"><span class="legend-dot" style="background:${color}"></span>${escapeHtml(z)}</div>`
      )
      .join("");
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

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

document.addEventListener("DOMContentLoaded", init);
