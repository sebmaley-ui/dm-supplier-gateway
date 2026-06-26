# Devaney Maley — Supplier Status Gateway

University supplier triage tool. Sorts a new supplier into cleared / light-touch /
status review / likely-employment, with a Companies House lookup and an optional
"drop their supplier form" extraction step.

## What's in here (flat, root-level — no nesting)

    public/index.html                     the tool
    netlify/functions/companies-house.js  Companies House lookup
    netlify/functions/extract.js          supplier-form (.docx) extraction via Claude
    netlify.toml                          publish + functions config
    package.json                          mammoth dependency

The tool calls the two functions when deployed. If a function is ever unreachable it
falls back to built-in mock data, so the page still demos.

## Deploy (Git route — recommended)

1. Create a NEW private GitHub repo, e.g. `dm-supplier-gateway`.
2. Upload the CONTENTS of this folder to the repo ROOT (the `public` folder, the
   `netlify` folder, and the loose files) — do NOT nest them inside a subfolder.
3. In Netlify: Add new site -> Import an existing project -> pick the repo.
   netlify.toml is read automatically: publish `public`, functions `netlify/functions`,
   build command blank. Leave base directory blank.
4. Set the API key: Site configuration -> Environment variables -> Add a variable:
     Key:   ANTHROPIC_API_KEY
     Value: your sk-ant-... key   (the same key already used on the chain checker)
   Tick "Contains secret values", set scope to Functions (and Builds), save.
5. Deploys -> Trigger deploy -> Deploy site (env vars only apply to deploys made
   after they're set).

The same API key works on both this site and the chain checker — one key, two sites.

## Companies House key (optional, for the live lookup)

The lookup also needs a Companies House API key (free, from
developer.company-information.service.gov.uk). Add it the same way:
     Key:   CH_API_KEY
     Value: your CH key
Scope to Functions. Without it, the Companies House check falls back to mock data.

## Keep it private pre-launch

netlify.toml already sends a noindex header. For stronger protection use Netlify
password protection (paid tier) or an unguessable site name.

## After deploy — sanity check

Open the site, run the four test forms through Import (Strangeface, Hertfordshire,
DRINKROOT5 -> out of scope; Maha -> status review) and confirm the Companies House
lookup nudges (genuine business down, one-person consultancy up). If the ledger
mapping on any extraction looks off, that's a prompt tweak in extract.js (the
SYSTEM_PROMPT mapping lines) — keep LEDGER_IDS in sync with the ledger groups in
public/index.html.
