// netlify/functions/companies-house.js
//
// Drop-in serverless function for the Supplier Status Gateway.
// Set CH_API_KEY in your Netlify environment variables (Companies House
// "Live" REST API key, free from developer.company-information.service.gov.uk).
//
// The static tool calls:  /.netlify/functions/companies-house?q=<name or number>
// It returns the SAME shape the artifact's lookupCompany() expects:
//   { name, number, status, incorporated, officers, sic, sicDesc }
// or null if nothing matched.

const CH_BASE = "https://api.company-information.service.gov.uk";

function authHeader() {
  const key = process.env.CH_API_KEY || "";
  // Companies House uses HTTP Basic with the API key as username, blank password
  return "Basic " + Buffer.from(key + ":").toString("base64");
}

async function chGet(path) {
  const res = await fetch(CH_BASE + path, { headers: { Authorization: authHeader() } });
  if (!res.ok) return null;
  return res.json();
}

// Decide whether the query is a company number (8 chars, digits or 2 letters + 6 digits)
function looksLikeNumber(q) {
  return /^[A-Z0-9]{6,8}$/i.test(q.replace(/\s/g, ""));
}

async function resolveNumber(q) {
  if (looksLikeNumber(q)) return q.replace(/\s/g, "").toUpperCase();
  const sr = await chGet("/search/companies?items_per_page=1&q=" + encodeURIComponent(q));
  if (sr && sr.items && sr.items.length) return sr.items[0].company_number;
  return null;
}

exports.handler = async function (event) {
  const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*"
  };

  try {
    const q = (event.queryStringParameters && event.queryStringParameters.q) || "";
    if (!q.trim()) return { statusCode: 400, headers, body: JSON.stringify({ error: "missing q" }) };
    if (!process.env.CH_API_KEY) return { statusCode: 500, headers, body: JSON.stringify({ error: "CH_API_KEY not set" }) };

    const number = await resolveNumber(q);
    if (!number) return { statusCode: 200, headers, body: "null" };

    const profile = await chGet("/company/" + number);
    if (!profile) return { statusCode: 200, headers, body: "null" };

    // officer count: appointments list total
    let officers = null;
    const off = await chGet("/company/" + number + "/officers?items_per_page=1");
    if (off && typeof off.total_results === "number") officers = off.total_results;

    const sic = profile.sic_codes || [];
    // Companies House does not return SIC descriptions on the profile;
    // map the common ones, fall back to the code itself.
    const sicDesc = sic.map((c) => SIC_LABELS[c] || ("SIC " + c));

    const out = {
      name: profile.company_name,
      number: profile.company_number,
      status: profile.company_status,
      incorporated: profile.date_of_creation,
      officers: officers,
      sic: sic,
      sicDesc: sicDesc
    };
    return { statusCode: 200, headers, body: JSON.stringify(out) };
  } catch (e) {
    return { statusCode: 500, headers, body: JSON.stringify({ error: String(e) }) };
  }
};

// Minimal SIC label map. Extend as needed, or wire in the full
// Companies House SIC condensed list you already use in chregister.
const SIC_LABELS = {
  "62020": "Information technology consultancy activities",
  "62090": "Other IT service activities",
  "70229": "Management consultancy activities (other than financial)",
  "70221": "Financial management",
  "74909": "Other professional, scientific and technical activities",
  "82990": "Other business support service activities",
  "68209": "Letting and operating of own or leased real estate",
  "68320": "Management of real estate on a fee or contract basis",
  "82301": "Activities of conference organisers",
  "81221": "Window cleaning services",
  "81210": "General cleaning of buildings",
  "85590": "Other education n.e.c.",
  "85600": "Educational support services",
  "90030": "Artistic creation",
  "93120": "Activities of sport clubs",
  "85510": "Sports and recreation education"
};
