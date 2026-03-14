/**
 * Google Sheets REST API v4 helper using fetch + self-signed JWT.
 * Auth: Service account JWT signed with crypto.subtle (Web Crypto API).
 * Docs: https://developers.google.com/sheets/api/reference/rest
 */

const SCOPES = "https://www.googleapis.com/auth/spreadsheets";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

/**
 * Create a signed JWT for Google service account auth.
 */
async function getAccessToken(serviceAccountKey) {
  const sa = typeof serviceAccountKey === "string"
    ? JSON.parse(serviceAccountKey)
    : serviceAccountKey;

  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const payload = {
    iss: sa.client_email,
    scope: SCOPES,
    aud: TOKEN_URL,
    iat: now,
    exp: now + 3600,
  };

  const encodedHeader = base64url(JSON.stringify(header));
  const encodedPayload = base64url(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  // Import the private key for signing
  const pemContents = sa.private_key
    .replace(/-----BEGIN PRIVATE KEY-----/, "")
    .replace(/-----END PRIVATE KEY-----/, "")
    .replace(/\n/g, "");
  const keyBuffer = Uint8Array.from(atob(pemContents), (c) => c.charCodeAt(0));

  const cryptoKey = await crypto.subtle.importKey(
    "pkcs8",
    keyBuffer,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    cryptoKey,
    new TextEncoder().encode(signingInput)
  );

  const jwt = `${signingInput}.${base64url(signature)}`;

  // Exchange JWT for access token
  const tokenResponse = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
  });

  if (!tokenResponse.ok) {
    const error = await tokenResponse.text();
    throw new Error(`Google auth failed (${tokenResponse.status}): ${error}`);
  }

  const { access_token } = await tokenResponse.json();
  return access_token;
}

/**
 * Read rows from a Google Sheet.
 * @returns {string[][]} Array of rows, each row is an array of cell values.
 */
export async function readSheet(env, range = "Sheet1") {
  const token = await getAccessToken(env.GOOGLE_SERVICE_ACCOUNT_KEY);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${env.GOOGLE_SHEETS_ID}/values/${encodeURIComponent(range)}`;

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Sheets read failed (${response.status}): ${error}`);
  }

  const data = await response.json();
  return data.values || [];
}

/**
 * Append a row to a Google Sheet.
 */
export async function appendRow(env, values, range = "Sheet1") {
  const token = await getAccessToken(env.GOOGLE_SERVICE_ACCOUNT_KEY);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${env.GOOGLE_SHEETS_ID}/values/${encodeURIComponent(range)}:append?valueInputOption=USER_ENTERED`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      values: [values],
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Sheets append failed (${response.status}): ${error}`);
  }

  return response.json();
}

/**
 * Update a specific row in a Google Sheet.
 * @param {string} range - e.g., "Sheet1!A5:H5"
 */
export async function updateRow(env, range, values) {
  const token = await getAccessToken(env.GOOGLE_SERVICE_ACCOUNT_KEY);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${env.GOOGLE_SHEETS_ID}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`;

  const response = await fetch(url, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      values: [values],
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Sheets update failed (${response.status}): ${error}`);
  }

  return response.json();
}

/**
 * Find a row by matching a column value.
 * @returns {{ rowIndex: number, row: string[] } | null}
 */
export async function findRow(env, columnIndex, value, range = "Sheet1") {
  const rows = await readSheet(env, range);
  for (let i = 1; i < rows.length; i++) { // skip header
    if (rows[i][columnIndex] === value) {
      return { rowIndex: i + 1, row: rows[i] }; // 1-indexed for Sheets API
    }
  }
  return null;
}

// --- Utilities ---

function base64url(input) {
  let str;
  if (input instanceof ArrayBuffer) {
    str = btoa(String.fromCharCode(...new Uint8Array(input)));
  } else {
    str = btoa(input);
  }
  return str.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
