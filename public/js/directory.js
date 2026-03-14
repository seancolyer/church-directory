/**
 * Combined directory + map page.
 * Fetches published Google Sheet CSV, renders a filterable volunteer list
 * and a Leaflet.js map with volunteers plotted by zip code.
 */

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

const ZONE_COLORS = [
  "#2563eb", "#dc2626", "#16a34a", "#d97706", "#7c3aed",
  "#db2777", "#0891b2", "#65a30d", "#ea580c", "#6366f1",
];

let allVolunteers = [];
let zipData = {};
let map;
let markers = [];

async function init() {
  const directoryEl = document.getElementById("directory");

  if (!SHEET_CSV_URL) {
    directoryEl.innerHTML =
      '<div class="error">Directory not configured. Set SHEET_CSV_URL in directory.js.</div>';
    return;
  }

  // Initialize map centered on Virginia
  map = L.map("map").setView([37.5, -79.0], 7);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    maxZoom: 18,
  }).addTo(map);

  try {
    const [csvResponse, zipResponse] = await Promise.all([
      fetch(SHEET_CSV_URL),
      fetch("/data/zipcodes.json"),
    ]);

    if (!csvResponse.ok) throw new Error(`CSV fetch failed: HTTP ${csvResponse.status}`);

    const csv = await csvResponse.text();
    allVolunteers = parseCsv(csv);

    if (zipResponse.ok) {
      zipData = await zipResponse.json();
    }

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
        zip: cells[COLS.ZIP]?.trim() || "",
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

/**
 * Filter and render both the directory list and the map markers.
 */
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

  renderDirectory(filtered);
  renderMap(filtered, zone);
}

function renderDirectory(filtered) {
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

function renderMap(filtered, activeZone) {
  // Clear existing markers
  markers.forEach((m) => map.removeLayer(m));
  markers = [];

  // Build zone → color mapping
  const zones = unique(allVolunteers.map((v) => v.zone));
  const zoneColorMap = {};
  zones.forEach((z, i) => {
    zoneColorMap[z] = ZONE_COLORS[i % ZONE_COLORS.length];
  });

  // Group by zip
  const byZip = {};
  filtered.forEach((v) => {
    if (!v.zip) return;
    if (!byZip[v.zip]) byZip[v.zip] = [];
    byZip[v.zip].push(v);
  });

  const bounds = [];

  Object.entries(byZip).forEach(([zip, volunteers]) => {
    const coords = zipData[zip];
    if (!coords) return;

    const [lat, lng] = coords;
    bounds.push([lat, lng]);

    const color = zoneColorMap[volunteers[0].zone] || "#6b7280";

    const marker = L.circleMarker([lat, lng], {
      radius: Math.min(6 + volunteers.length * 2, 20),
      fillColor: color,
      color: "#fff",
      weight: 2,
      opacity: 1,
      fillOpacity: 0.8,
    }).addTo(map);

    const names = volunteers
      .map((v) => `<strong>${escapeHtml(v.name)}</strong>${v.role ? ` — ${escapeHtml(v.role)}` : ""}`)
      .join("<br>");
    marker.bindPopup(
      `<div style="font-size:13px;"><div style="font-weight:600;margin-bottom:4px;">${escapeHtml(zip)}${volunteers[0].zone ? ` · ${escapeHtml(volunteers[0].zone)}` : ""}</div>${names}</div>`
    );

    markers.push(marker);
  });

  if (bounds.length > 0) {
    map.fitBounds(bounds, { padding: [30, 30] });
  }

  // Render legend
  const legendEl = document.getElementById("legend");
  const entries = Object.entries(zoneColorMap).filter(
    ([z]) => !activeZone || z === activeZone
  );

  if (entries.length === 0) {
    legendEl.innerHTML = "";
    return;
  }

  legendEl.innerHTML =
    '<h3>Zones</h3><div class="legend-items">' +
    entries
      .map(
        ([z, color]) =>
          `<div class="legend-item"><span class="legend-dot" style="background:${color}"></span>${escapeHtml(z)}</div>`
      )
      .join("") +
    "</div>";
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

document.addEventListener("DOMContentLoaded", init);
