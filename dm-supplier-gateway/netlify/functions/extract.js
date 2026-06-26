// netlify/functions/extract.js
//
// Supplier-form extraction for the Supplier Status Gateway.
// Upload a .docx -> mammoth pulls clean text -> Claude returns a
// strict JSON object matching the gateway's import schema.
//
// Env vars required (set in Netlify, mark ANTHROPIC_API_KEY secret):
//   ANTHROPIC_API_KEY  - your sk-ant-... key
//
// Returns the shape the gateway's extractForm() expects:
//   { supplier, entity, entityConfidence, workDescription,
//     proposedLedger, ledgerConfidence, note }

const mammoth = require("mammoth");

// Ledger item ids the gateway's university pack exposes. Keep this
// in sync with sectorPacks.university.ledgerGroups in the HTML.
const LEDGER_IDS = [
  "room_hire","accommodation","equipment_hire",
  "equipment","software","books","catering","printing",
  "grant","expenses",
  "prof_services","maintenance","it_services",
  "teaching","research","advisory","speaking","other_person"
];

const SYSTEM_PROMPT = `You read a university "new supplier" form and extract ONLY two things: who the supplier is, and what work or supply is being paid for.

CRITICAL RULES:
- IGNORE every self-declared tax or employment-status field on the form. Do not read, trust, or repeat any "are you a PSC", IR35, SDC, or status self-classification box. Those boxes are unreliable and must not influence anything.
- Determine the supplier's entity type ONLY from factual identity fields: a company registration number and "limited company" wording means a limited company; "sole trader"/"self-employed" wording with no company means a sole trader; "partnership" means a partnership; another university, college, NHS body, council or incorporated body means a body corporate; an individual with no business means an individual.
- Read the work description from the free-text "what is being supplied / nature of work" fields, in the supplier's own words.
- Do NOT conclude employment status, IR35 position, or whether anything is in or out of scope. Only state facts and, where you had to infer, say so.

Form text is extracted from a Word table so label and value may sit on adjacent lines.

Return ONLY a JSON object, no prose, no markdown fences, with EXACTLY these keys:
{
  "supplier": "<supplier name>",
  "entity": "psc | sole | individual | agency | bodycorp | partnership",
  "entityConfidence": "read | inferred",
  "workDescription": "<short plain description of the work or supply>",
  "proposedLedger": "<one id from the allowed list, or null>",
  "ledgerConfidence": "read | inferred",
  "note": "<one sentence: anything the human should confirm, e.g. whether a company supplying a worker is a genuine service rather than personal service. Neutral, never a conclusion.>"
}

"entity" must be one of: psc (their own limited company), sole, individual, agency, bodycorp, partnership.
"proposedLedger" must be one of these ids or null:
${LEDGER_IDS.join(", ")}.
Map goods to equipment/software/books/catering/printing; facility/venue hire to room_hire/accommodation/equipment_hire; education or tuition supplied by a body corporate to books; a person teaching to teaching; research to research; consultancy/advisory/creative personal services to advisory; a talk or appearance to speaking; anything else a person does to other_person; firm-supplied services to prof_services/maintenance/it_services.
Set confidence to "read" only when the form states it plainly; otherwise "inferred".`;

function detectProtected(buf) {
  // Rights-protected / encrypted OOXML often carries this signature
  const head = buf.slice(0, 8).toString("latin1");
  return head.indexOf("MSMAMARPCRYPT") > -1 || head.charCodeAt(0) === 0xD0; // OLE compound (encrypted) marker
}

// crude multipart/form-data file extractor (no deps)
function getFileBuffer(event) {
  const ct = event.headers["content-type"] || event.headers["Content-Type"] || "";
  const m = ct.match(/boundary=(.+)$/);
  if (!m) return null;
  const boundary = "--" + m[1];
  const raw = Buffer.from(event.body, event.isBase64Encoded ? "base64" : "utf8");
  const parts = raw.toString("latin1").split(boundary);
  for (const p of parts) {
    if (p.indexOf("filename=") > -1) {
      const idx = p.indexOf("\r\n\r\n");
      if (idx > -1) {
        const content = p.slice(idx + 4, p.lastIndexOf("\r\n"));
        return Buffer.from(content, "latin1");
      }
    }
  }
  return null;
}

exports.handler = async function (event) {
  const headers = { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" };
  try {
    if (!process.env.ANTHROPIC_API_KEY)
      return { statusCode: 500, headers, body: JSON.stringify({ msg: "Server is missing its API key." }) };

    const buf = getFileBuffer(event);
    if (!buf) return { statusCode: 400, headers, body: JSON.stringify({ msg: "No file received." }) };

    if (detectProtected(buf))
      return { statusCode: 200, headers, body: JSON.stringify({ msg: "This file looks rights-protected. Please open it in Word and save an unprotected copy, then re-upload." }) };

    let text;
    try {
      const out = await mammoth.extractRawText({ buffer: buf });
      text = (out.value || "").trim();
    } catch (e) {
      return { statusCode: 200, headers, body: JSON.stringify({ msg: "Could not read this Word file. If it is an old .doc, save it as .docx first." }) };
    }
    if (!text) return { statusCode: 200, headers, body: JSON.stringify({ msg: "The document had no readable text." }) };

    const resp = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: "claude-sonnet-4-6",
        max_tokens: 700,
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: "Supplier form text:\n\n" + text }]
      })
    });
    const data = await resp.json();
    let txt = (data.content || []).map(function (b) { return b.text || ""; }).join("").trim();
    txt = txt.replace(/```json|```/g, "").trim();

    let parsed;
    try { parsed = JSON.parse(txt); }
    catch (e) { return { statusCode: 200, headers, body: JSON.stringify({ msg: "Extraction did not return clean data. Fill the form in manually." }) }; }

    // guard: proposedLedger must be valid or null
    if (parsed.proposedLedger && LEDGER_IDS.indexOf(parsed.proposedLedger) === -1) parsed.proposedLedger = null;

    return { statusCode: 200, headers, body: JSON.stringify(parsed) };
  } catch (e) {
    return { statusCode: 500, headers, body: JSON.stringify({ msg: "Could not reach the extraction service." }) };
  }
};
