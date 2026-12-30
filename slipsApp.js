(function () {
 "use strict";
 const THEME_KEY = "slips.theme", THEMES = ["wood", "glass"];
 function applyTheme(name, save) {
  const t = THEMES.includes(name) ? name : "wood";
  document.documentElement.dataset.theme = t;
  if (save) { try { localStorage.setItem(THEME_KEY, t); } catch {} }
  return t;
 }
 function cycleTheme() {
  const cur = document.documentElement.dataset.theme || "wood";
  const next = THEMES[(THEMES.indexOf(cur) + 1) % THEMES.length];
  applyTheme(next, true);
 }
 applyTheme((() => { try { return localStorage.getItem(THEME_KEY); } catch { return "wood"; } })(), false);
 // ============================================================
 // Slips — a front-end-only bank.
 // All state is derived by replaying a ScrollSet history file of
 // slips. The file is stored in localStorage; an incoming URL with a log or deep link is read once on load.
 // To add a backend later, sync the history file instead of the state.
 // ============================================================
 const DAY = 86400000;
 // Display caps (largest first via in-memory index); all balances/totals/reconcile still use all data.
 // Override via URL params ?maxAccounts=N&maxSlips=N&maxSlipsPerDay=N (or "all" for uncapped).
 const DEFAULT_MAX_ACCOUNTS = 100;
 const DEFAULT_MAX_SLIPS = 1000;
 let maxAccounts = DEFAULT_MAX_ACCOUNTS;
 let maxSlips = DEFAULT_MAX_SLIPS;
 let maxSlipsPerDay = null; // optional explicit URL override; null means automatic. Badges always show the real count
 const SLIP_VIEW_WINDOW = 10; // zoomed slip stack: slips rendered at once; others are created/removed as the user flips
 const PERSIST_MAX_TXS = 8000;
 const $ = (sel, root) => (root || document).querySelector(sel);
 const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
 const round2 = n => Math.round((Number(n) || 0) * 1e8) / 1e8; // 8 decimals so crypto amounts survive
 const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
 const usdCompact = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 0 });
 const money = n => usd.format(Number(n) || 0);
 const enc = encodeURIComponent;
 const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
 const initials = name => String(name || "?").trim().split(/\s+/).slice(0, 2).map(w => w[0]).join("").toUpperCase();
 const isFiat = c => c === "USD" || c === "Cash";
 const trimNum = (n, d) => (Number(n) || 0).toLocaleString("en-US", { maximumFractionDigits: d });
 const CURRENCY_SYMBOLS = { BTC: "₿" };
 function formatMoney(amount, currency) {
  const raw = String(currency || "USD").trim();
  const c = raw.toUpperCase(), n = Number(amount) || 0;
  if (CURRENCY_SYMBOLS[raw] || CURRENCY_SYMBOLS[c]) {
   const sym = CURRENCY_SYMBOLS[raw] || CURRENCY_SYMBOLS[c];
   return (n < 0 ? "-" : "") + sym + trimNum(Math.abs(n), c === "BTC" ? 8 : 2);
  }
  if (isFiat(raw) || isFiat(c)) return (n < 0 ? "-" : "") + "$" + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (/^[A-Z]{3}$/.test(c)) {
   try {
    const nf = new Intl.NumberFormat("en-US", { style: "currency", currency: c, currencyDisplay: "narrowSymbol" });
    const sym = (nf.formatToParts(1).find(p => p.type === "currency") || {}).value || "";
    if (sym && sym !== c && !/^[A-Za-z]+$/.test(sym)) return nf.format(n);
   } catch (e) {}
  }
  return trimNum(n, c === "USDC" ? 6 : 8) + " " + raw;
 }
 // ===== Muted monochrome SVG pictograph library (24 locations + UI) =====
 // Account icons come from the account location/type for every account, own or other.
 // Business directory is a ScrollSet in businesses.scroll; buildConcepts compiles it to businesses.js.
 const BUSINESS_ICONS = {}, BUSINESS_LOCATIONS = [], BUSINESS_LOC_MAP = {}, BUSINESS_STEMS = [];
 businesses.forEach(c => {
  if (c.path) {
   BUSINESS_ICONS[c.id] = c.path;
   if (c.name) {
    BUSINESS_LOCATIONS.push(c.name);
    String(c.aliases || "").split(",").filter(Boolean).forEach(k => { BUSINESS_LOC_MAP[k] = c.id; });
   }
  }
  if (c.stem) String(c.stem).split(",").filter(Boolean).forEach(s => BUSINESS_STEMS.push(s.trim()));
 });
 const BUSINESS_STEM_SET = new Set(BUSINESS_STEMS.map(s => s.toLowerCase()));
 const smartTagsForId = id => {
  const out = [];
  String(id || "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).forEach(part => {
   if (BUSINESS_STEM_SET.has(part) && !out.includes(part)) out.push(part);
  });
  return out;
 };
 const parseTagList = raw => {
  const out = [], seen = new Set();
  String(raw == null ? "" : raw).split(/[\s,]+/).forEach(x => {
   const tg = x.trim();
   if (!tg || seen.has(tg.toLowerCase())) return;
   seen.add(tg.toLowerCase()); out.push(tg);
  });
  return out;
 };
 const BUSINESSES = businesses.filter(c => !c.path && !c.stem).map(c => {
  const domain = c.id, host = domain.split("/")[0];
  const keys = [host.split(".")[0].toLowerCase().replace(/[^a-z0-9]/g, "")].concat(c.aliases ? String(c.aliases).split(",").map(k => k.trim().toLowerCase()).filter(Boolean) : []);
  return { domain, name: c.name || "", icon: c.icon || "", keys: keys.filter(k => !BUSINESS_STEMS.includes(k)) };
 });
 const ALL_LOCATIONS = BUSINESS_LOCATIONS;
 const ICONS = {
  ...BUSINESS_ICONS,
  default: '<path d="M3 10l9-6 9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 18h18M2 20h20"/>',
  man: '<circle cx="12" cy="8.5" r="3.8"/><path d="M8.4 7.5c.8-2 2.2-3 3.6-3 1.8 0 3 1 3.6 2.8"/><path d="M5.5 20a6.5 6.5 0 0 1 13 0"/>',
  woman: '<circle cx="12" cy="8.5" r="3.6"/><path d="M8.4 8.5c-.5 2.4-.9 4-1.4 5M15.6 8.5c.5 2.4.9 4 1.4 5"/><path d="M6 20l2.4-6h7.2L18 20H6z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  sort: '<path d="M8 4v16M8 4L5 7M8 4l3 3"/><path d="M16 20V4M16 20l-3-3M16 20l3-3"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  file: '<path d="M6 3h8l4 4v14H6V3z"/><path d="M14 3v4h4M9 12h6M9 16h4"/>',
  pencil: '<path d="M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17v3z"/><path d="M13.5 6.5l3 3"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  map: '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2V6z"/><path d="M9 4v14M15 6v14"/>',
  bowl: '<ellipse cx="12" cy="7" rx="7" ry="2.2"/><path d="M5 7c-1.8 3.2-1.2 8.2 2.4 11.2 1.2 1 2.8 1.5 4.6 1.5s3.4-.5 4.6-1.5C20.2 15.2 20.8 10.2 19 7"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
  report: '<path d="M4 20V4M4 20h16"/><rect x="7" y="12" width="3" height="5" rx=".6"/><rect x="12" y="9" width="3" height="8" rx=".6"/><rect x="17" y="6" width="3" height="11" rx=".6"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 0 1 4.8.8c0 1.5-2.3 2-2.3 3.2"/><circle cx="12" cy="17" r=".8" fill="currentColor" stroke="none"/>',
  request: '<path d="M18 10a6 6 0 1 0-12 0c0 5-2 6-2 6h16s-2-1-2-6z"/><path d="M10 19a2 2 0 0 0 4 0"/>',
  activity: '<path d="M4 12h3l2.5-5 4 10 2.5-5H20"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'
 };
 const LOC_MAP = Object.assign({ man:"man", boy:"man", woman:"woman", girl:"woman" }, BUSINESS_LOC_MAP);
 function svgIcon(name) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || ICONS.default) + "</svg>"; }
 // ===== Provider directory (ScrollSet in businesses.scroll; domain, name, icon, aliases) =====
 const PROVIDERS = BUSINESSES;
 const PROVIDER_KEYS = (() => { const m = {}; PROVIDERS.forEach(p => p.keys.forEach(k => { if (!m[k]) m[k] = p; })); return m; })();
 const providerKey = v => String(v || "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[^a-z0-9]/g, "");
 const accountSegments = a => String(typeof a === "string" ? a : (a && a.id) || "").split(".").map(s => providerKey(s)).filter(Boolean);
 const networkKeyOf = a => {
  const segs = accountSegments(a);
  return segs.find(s => PROVIDER_KEYS[s]) || segs[0] || "";
 };
 // Resolve an account to a provider from any provider segment in its id.
 function matchProvider(a) {
  if (!a) return null;
  for (const cand of accountSegments(a)) {
   const p = PROVIDER_KEYS[cand];
   if (p) return { provider: p, url: "https://" + p.domain, label: p.domain };
  }
  return null;
 }
 // Icon comes from the account's explicit icon, otherwise any provider segment in its id, then currency.
 function accountIcon(a) {
  if (a && a.icon) return String(a.icon).trim();
  const k = networkKeyOf(a);
  if (k && LOC_MAP[k]) return LOC_MAP[k];
  const m = matchProvider(a);
  if (m && m.provider && m.provider.icon) return m.provider.icon;
  const c = String(a && a.currency || "").toLowerCase();
  if (c === "cash") return "cash";
  if (c === "tokens") return "coins";
  if (c === "tickets") return "funfactory";
  return "default";
 }
 const homepageLinkHtml = a => {
  const m = matchProvider(a), given = a && a.url ? String(a.url).trim() : "";
  if (!given && !m) return "";
  const href = given ? (/^https?:\/\//i.test(given) ? given : "https://" + given) : m.url;
  const label = given ? given.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/.*$/, "") : m.label;
  return '<a class="acct-home-btn" href="' + esc(href) + '" target="_blank" rel="noopener noreferrer" title="Open ' + esc(label) + '" aria-label="Open ' + esc(label) + '">' + esc(label) + "</a>";
 };
 function locationIcon(loc, cur) {
  const k = String(loc || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (LOC_MAP[k]) return LOC_MAP[k];
  const c = String(cur || "").toLowerCase();
  if (c === "cash") return "cash";
  if (c === "tokens") return "coins";
  if (c === "tickets") return "funfactory";
  return "default";
 }
 // @@REDUCER-START
 // ===== The history file: a ScrollSet of slips =====
 // One concept per slip, concepts separated by blank lines,
 // each line is "key value". All app state is derived by replaying it.
 const NARRATIVE_ADMIN_COMMANDS = new Set(["createFile","setName","setState","createAccount","changeAccountOrder","updateAccount","closeAccount","addLink","removeLink","addTag","removeTag","importSlips","importStream"]);
 const NARRATIVE_SELF = new Set(["i","me","self","you"]);
 const narrativeAmountValue = v => {
  const s = String(v == null ? "" : v).trim();
  if (!s) return "";
  const m = s.replace(/[,$\s]/g, "").match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : s;
 };
 function parseNarrativeFields(lines) {
  const fields = {};
  let sawField = false, i = 0;
  while (i < lines.length) {
   const raw = lines[i].replace(/\s+$/, "");
   if (!raw.trim() || raw.trim().startsWith("//")) { i++; continue; }
   const indent = (raw.match(/^ */) || [""])[0].length;
   if (indent > 0) { i++; continue; }
   const trimmed = raw.trim();
   if (!sawField && !/^[A-Za-z_]/.test(trimmed)) { fields.on = trimmed; sawField = true; i++; continue; }
   const m = trimmed.match(/^(\S+)(?:[ \t]+([\s\S]*))?$/);
   const key = m[1]; let val = m[2] || "";
   i++;
   const cont = [];
   while (i < lines.length && lines[i].trim() && ((lines[i].match(/^ */) || [""])[0].length > 0)) { cont.push(lines[i].replace(/\s+$/, "")); i++; }
   if (cont.length) {
    const minIndent = Math.min(...cont.map(l => (l.match(/^ */) || [""])[0].length));
    const joined = cont.map(l => l.slice(minIndent)).join("\n");
    val = val ? val + "\n" + joined : joined;
   }
   fields[key] = val;
   sawField = true;
  }
  return fields;
 }
 function parseNarrativeBlock(block) {
  const lines = String(block || "").replace(/\r/g, "").split("\n");
  while (lines.length && !lines[0].trim()) lines.shift();
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  const sepIdx = lines.findIndex(l => !/^[ \t]/.test(l) && l.trim() === ".");
  if (sepIdx < 0) return null;
  const header = lines.slice(0, sepIdx).map(l => l.trim()).filter(l => l && !l.startsWith("//"));
  if (!header.length) return null;
  const actor = header[0] || "", verb = (header[1] || "").toLowerCase();
  let cp = "", amountRaw = "";
  if (header.length >= 4) { cp = header[2] || ""; amountRaw = header[3] || ""; }
  else if (header.length === 3) {
   const third = header[2] || "";
   if (/^[-+]?\$?\d/.test(third.trim())) amountRaw = third; else cp = third;
  }
  const fields = parseNarrativeFields(lines.slice(sepIdx + 1));
  const amount = narrativeAmountValue(amountRaw);
  const time = fields.on || fields.date || fields.time || "";
  const note = fields.for != null ? fields.for : (fields.note != null ? fields.note : "");
  const baseSkip = new Set(["on", "date", "time", "for", "note"]);
  if ((verb === "updated" || verb === "update") && cp.toLowerCase() === "slips") {
   const cmdKey = Object.keys(fields).find(k => NARRATIVE_ADMIN_COMMANDS.has(k));
   if (!cmdKey) return null;
   const arg = String(fields[cmdKey] || "").trim(), parts = () => arg.split(/\s+/).filter(Boolean);
   const out = { command: cmdKey };
   const copy = keys => keys.forEach(k => { if (Object.prototype.hasOwnProperty.call(fields, k)) out[k] = fields[k]; });
   if (cmdKey === "createFile") out.id = arg;
   else if (cmdKey === "setName") out.name = arg;
   else if (cmdKey === "setState") out.state = arg;
   else if (cmdKey === "createAccount") { out.id = arg; copy(["currency", "number", "icon", "url", "tags"]); }
   else if (cmdKey === "updateAccount") { out.account = arg; copy(["id", "currency", "number", "icon", "url", "tags"]); }
   else if (cmdKey === "changeAccountOrder") out.order = arg;
   else if (cmdKey === "closeAccount") out.account = arg;
   else if (cmdKey === "addTag" || cmdKey === "removeTag") { const p = parts(); out.account = p[0] || fields.account || ""; out.tag = p.slice(1).join(" ") || fields.tag || ""; }
   else if (cmdKey === "addLink" || cmdKey === "removeLink") { const p = parts(); out.from = p[0] || fields.from || ""; out.to = p[1] || fields.to || ""; }
   else if (cmdKey === "importSlips") { out.path = arg; copy(["as"]); }
   else if (cmdKey === "importStream") { out.id = arg; copy(["type","ratePerDay","ratePerSecond","seed","currency","from","to","start","end","avgAmount","minAmount","maxAmount","merchants","inflowShare","neutralShare","tags"]); }
   Object.keys(fields).forEach(k => { if (k !== cmdKey && !baseSkip.has(k) && !(k in out)) out[k] = fields[k]; });
   if (time) out.time = time;
   return out;
  }
  const out = {}, consume = new Set(baseSkip);
  const actorRef = String(actor || "").trim();
  const fget = (...keys) => { for (const k of keys) if (fields[k] != null) return fields[k]; return ""; };
  const fromField = fget("from", "account"), toField = fget("to");
  if (verb === "paid" || verb === "gave") {
   if (NARRATIVE_SELF.has(cp.toLowerCase())) { out.command = "deposit"; out.account = toField || fget("account"); out.amount = amount; out.note = note; }
   else { out.command = "pay"; out.from = fromField; out.to = cp; out.amount = amount; out.note = note; }
   consume.add("from"); consume.add("to"); consume.add("account");
  } else if (verb === "transferred") {
   out.command = "transfer"; out.from = fromField; out.to = fields.to != null ? fields.to : cp; out.amount = amount; out.note = note; consume.add("from"); consume.add("to"); consume.add("account");
  } else if (verb === "withdrew") {
   out.command = "transfer"; out.from = fromField; out.to = fields.to != null ? fields.to : cp; out.amount = amount; out.note = note; consume.add("from"); consume.add("to"); consume.add("account");
  } else if (verb === "destroyed") {
   out.command = "transfer"; out.from = fromField || cp; out.to = ""; out.amount = amount; out.note = note; consume.add("from"); consume.add("to"); consume.add("account");
  } else if (verb === "removed") {
   out.command = "transfer"; out.from = fromField || cp; out.to = ""; out.amount = amount; out.note = note; consume.add("from"); consume.add("to"); consume.add("account");
  } else if (verb === "appraised" || verb === "appraise") {
   out.command = "appraise"; out.account = fields.account != null ? fields.account : cp; out.amount = amount; out.note = note; consume.add("from"); consume.add("to"); consume.add("account");
  } else if (verb === "lent") {
   if (NARRATIVE_SELF.has(cp.toLowerCase())) { out.command = "borrow"; out.from = actor; if (fields.to != null) out.to = fields.to; out.amount = amount; out.note = note; }
   else { out.command = "lend"; out.to = cp; out.amount = amount; out.note = note; }
   consume.add("from"); consume.add("to"); consume.add("account");
  } else if (verb === "borrowed") {
   out.command = "borrow"; out.from = fromField || cp; if (fields.to != null) out.to = fields.to; out.amount = amount; out.note = note; consume.add("from"); consume.add("to"); consume.add("account");
  } else if (verb === "owe" || verb === "owes" || verb === "owed") {
   out.command = "billDue"; out.from = fromField; out.to = cp; out.amount = amount; out.note = note; consume.add("from"); consume.add("to"); consume.add("account");
  } else if (verb === "expect" || verb === "expects" || verb === "expected") {
   out.command = "incomeExpected"; out.account = toField || fget("account"); out.amount = amount; out.note = note; consume.add("from"); consume.add("to"); consume.add("account");
  } else if (verb === "requested" || verb === "request") {
   out.command = "request"; out.from = actor; out.to = cp; out.amount = amount; out.note = note; consume.add("from"); consume.add("to"); consume.add("name");
  } else if (verb === "approved" || verb === "approve") {
   out.command = "approveRequest"; out.request = fields.request || cp; if (fields.account != null) out.account = fields.account; if (fields.from != null) out.from = fields.from; consume.add("request"); consume.add("account"); consume.add("from");
  } else if (verb === "declined" || verb === "decline") {
   out.command = "declineRequest"; out.request = fields.request || cp; consume.add("request");
  } else if (verb === "received") {
   out.command = "deposit"; out.account = toField || fget("account"); out.amount = amount; out.note = note; consume.add("from"); consume.add("to"); consume.add("account");
  } else {
   out.command = verb; out.amount = amount; out.note = note; out.from = fromField; out.to = cp; consume.add("from"); consume.add("to"); consume.add("account");
  }
  Object.keys(fields).forEach(k => { if (!consume.has(k) && !(k in out)) out[k] = fields[k]; });
  if (actorRef && actorRef.toLowerCase() !== "i" && !out.actor) out.actor = actorRef;
  if (time) out.time = time;
  return out;
 }
 function parseBlock(block) {
  const raw = String(block || "").replace(/\r/g, "");
  const lines = raw.split("\n");
  // Ignore standalone comment blocks, such as the story notes in the narrative examples.
  if (lines.some(l => l.trim()) && lines.every(l => !l.trim() || l.trim().startsWith("//"))) return {};
  if (lines.some(l => !/^[ \t]/.test(l) && l.trim() === ".")) {
   const narrated = parseNarrativeBlock(raw);
   if (narrated) return narrated;
  }
  const o = {};
  lines.forEach(line => {
   line = line.replace(/\s+$/, "");
   if (!line) return;
   const i = line.indexOf(" ");
   let k = i < 0 ? line : line.slice(0, i);
   if (k === "date") k = "time";
   if (k === "command") { o.command = i < 0 ? "" : line.slice(i + 1); return; }
   o[k] = i < 0 ? "" : line.slice(i + 1);
  });
  return o;
 }
 function parseLog(text) {
  return String(text || "").split(/\n[ \t]*\n/).map(parseBlock).filter(o => o.command);
 }
 // Used by the history editor: a block with lines but no command is an error, not a silent drop.
 function parseLogStrict(text) {
  const txs = [];
  String(text || "").split(/\n[ \t]*\n/).forEach(block => {
   const o = parseBlock(block);
   if (!Object.keys(o).length) return;
   if (!o.command) throw new Error("Slip " + (txs.length + 1) + " is missing a command");
   txs.push(o);
  });
  return txs;
 }
 const TZ_LABELS = { "Pacific/Honolulu": "Hawaii", "America/Anchorage": "Alaska", "America/Los_Angeles": "Pacific", "America/Denver": "Mountain", "America/Phoenix": "Mountain", "America/Chicago": "Central", "America/New_York": "Eastern" };
 const TZ_OFFSETS = { hawaii: -10, hst: -10, alaska: -9, akst: -9, akdt: -8, pst: -8, pacific: -8, pdt: -7, mst: -7, mountain: -7, mdt: -6, cst: -6, central: -6, cdt: -5, est: -5, eastern: -5, edt: -4, utc: 0, gmt: 0, z: 0 };
 function localTzLabel(d) {
  try {
   const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
   if (tz && TZ_LABELS[tz]) return TZ_LABELS[tz];
   const parts = new Intl.DateTimeFormat("en-US", { timeZoneName: "short" }).formatToParts(d);
   const z = parts.find(p => p.type === "timeZoneName");
   if (z && z.value) return z.value;
  } catch (e) {}
  return "";
 }
 function formatHumanTime(ms) {
  const d = new Date(Number(ms) || 0);
  if (isNaN(d.getTime())) return String(ms || "");
  let h = d.getHours();
  const ap = h >= 12 ? "pm" : "am";
  h = h % 12 || 12;
  const m = String(d.getMinutes()).padStart(2, "0");
  const tz = localTzLabel(d);
  return (d.getMonth() + 1) + "/" + d.getDate() + "/" + String(d.getFullYear()).slice(-2) + " " + h + ":" + m + ap + (tz ? " " + tz : "");
 }
 function parseTime(v, fallback) {
  if (typeof v === "number" && isFinite(v)) return v < 1e11 ? v * 1000 : v;
  const str = String(v == null ? "" : v).trim();
  if (!str) return fallback || 0;
  if (/^-?\d+(?:\.\d+)?$/.test(str)) { const n = Number(str); return n < 1e11 ? n * 1000 : n; }
  const rel = str.match(/^([+-]?\d+(?:\.\d+)?)([dhms])$/i);
  if (rel) return Math.round((fallback || Date.now()) + Number(rel[1]) * { d: DAY, h: 3600000, m: 60000, s: 1000 }[rel[2].toLowerCase()]);
  const us = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:[,\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?)?(?:\s+([A-Za-z][A-Za-z0-9/_+-]*))?$/i);
  if (us) {
   let yr = Number(us[3]);
   if (us[3].length === 2) yr += yr < 70 ? 2000 : 1900;
   const mo = Number(us[1]) - 1, dy = Number(us[2]);
   let hr = us[4] != null ? Number(us[4]) : 0;
   const mn = us[5] != null ? Number(us[5]) : 0, sc = us[6] != null ? Number(us[6]) : 0;
   const ap = us[7] ? us[7].toLowerCase() : "";
   if (ap === "pm" && hr < 12) hr += 12;
   else if (ap === "am" && hr === 12) hr = 0;
   const tzKey = us[8] ? us[8].toLowerCase() : "";
   if (tzKey && Object.prototype.hasOwnProperty.call(TZ_OFFSETS, tzKey)) {
    return Date.UTC(yr, mo, dy, hr, mn, sc) - TZ_OFFSETS[tzKey] * 3600000;
   }
   return new Date(yr, mo, dy, hr, mn, sc).getTime();
  }
  const parsed = Date.parse(str);
  if (!isNaN(parsed)) return parsed;
  return fallback || 0;
 }
 // Slip field order: verb, amount, from, to (account on deposits), date, then any other fields.
 const SLIP_FIELD_ORDER = ["command", "amount", "from", "to", "account", "time"];
 const slipFieldName = k => k === "time" ? "date" : k;
 // requests can name their receiver with "name"; show it where "from" goes.
 const slipOrderKeys = t => t.command === "request" && t.name && !t.from && !t.to ? SLIP_FIELD_ORDER.map(k => k === "from" ? "name" : k) : SLIP_FIELD_ORDER;
 const txValue = v => typeof v === "number" ? v.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 20 }) : String(v);
 function narrativeFieldLine(k, v) {
  const s = String(v == null ? "" : v);
  if (!s.includes("\n")) return k + (s ? " " + s : "");
  const parts = s.split(/\r?\n/);
  return k + (parts[0] ? " " + parts[0] : "") + "\n" + parts.slice(1).map(l => " " + l).join("\n");
 }
 function narrativeAmountText(t) {
  if (t.amount === undefined || t.amount === null || t.amount === "") return "";
  let cur = "USD";
  try { if (state && state.accounts) { const acc = findAccountIn(state.accounts, t.from || t.account || t.to || "", state.owner); if (acc && acc.currency) cur = acc.currency; } } catch (e) {}
  const s = txValue(t.amount);
  return isFiat(cur) ? "$" + s : s + (cur ? " " + cur : "");
 }
 function narrativeRef(ref) { try { if (state && state.accounts) { const acc = findAccountIn(state.accounts, ref, state.owner); if (acc) return acc.id; } } catch (e) {} return String(ref || ""); }
 function narrativeDepositSource(t) {
  const note = String(t.note || "").trim();
  const parts = note.split(" · ").map(x => x.trim()).filter(Boolean);
  let src = parts.length ? parts[parts.length - 1] : "";
  if (src.includes(",")) src = src.split(",")[0].trim();
  return src || "external";
 }
 function narrativeMetaLines(t) {
  const c = t.command, lines = [];
  const isDefaultCurrency = v => String(v == null ? "" : v).trim().toUpperCase() === "USD";
  if (c === "createFile") lines.push("createFile " + (t.id || ""));
  else if (c === "setName") lines.push("setName " + (t.name || ""));
  else if (c === "setState") lines.push("setState " + (t.state || ""));
  else if (c === "createAccount") { lines.push("createAccount " + (t.id || "")); ["currency","number","icon","url","tags"].forEach(k => { if (k === "currency" && isDefaultCurrency(t[k])) return; if (t[k] !== undefined && t[k] !== null && String(t[k]) !== "") lines.push(narrativeFieldLine(k, txValue(t[k]))); }); }
  else if (c === "updateAccount") { lines.push("updateAccount " + (t.account || "")); ["id","currency","number","icon","url","tags"].forEach(k => { if (t[k] !== undefined && t[k] !== null) lines.push(narrativeFieldLine(k, txValue(t[k]))); }); }
  else if (c === "changeAccountOrder") lines.push("changeAccountOrder " + (t.order || ""));
  else if (c === "closeAccount") lines.push("closeAccount " + (t.account || ""));
  else if (c === "addTag" || c === "removeTag") lines.push(c + " " + (t.account || "") + " " + (t.tag || ""));
  else if (c === "addLink" || c === "removeLink") lines.push(c + " " + (t.from || "") + " " + (t.to || ""));
  else if (c === "importSlips") { lines.push("importSlips " + (t.path || "")); if (t.as) lines.push(narrativeFieldLine("as", txValue(t.as))); }
  else if (c === "importStream") { lines.push("importStream " + (t.id || "")); ["type","ratePerDay","ratePerSecond","seed","currency","from","to","start","end","avgAmount","minAmount","maxAmount","merchants","inflowShare","neutralShare","tags"].forEach(k => { if (t[k] !== undefined && t[k] !== null && String(t[k]) !== "") lines.push(narrativeFieldLine(k, txValue(t[k]))); }); }
  return lines;
 }
 function serializeTx(t) {
  if (NARRATIVE_ADMIN_COMMANDS.has(t.command)) {
   const body = ["I", "updated", "slips", "."];
   if (t.time) body.push("on " + String(t.time));
   body.push(...narrativeMetaLines(t));
   return body.join("\n");
  }
  const amount = narrativeAmountText(t);
  const linesFor = (actor, verb, cp, fields) => {
   const body = [actor, verb, cp];
   if (amount !== "") body.push(amount);
   body.push(".");
   if (t.time) body.push("on " + String(t.time));
   fields.filter(Boolean).forEach(f => body.push(f));
   return body.join("\n");
  };
  const actorName = String(t.actor || "").trim() || "I";
  const extras = skip => Object.keys(t).filter(k => !skip.has(k) && !["command","amount","time","date","note","actor"].includes(k) && t[k] !== undefined && t[k] !== null && String(t[k]) !== "").map(k => narrativeFieldLine(k, txValue(t[k])));
  const noteLine = () => t.note ? narrativeFieldLine("for", txValue(t.note)) : "";
  const c = t.command;
  if (c === "pay") return linesFor(actorName, "paid", t.to || "", [t.from ? "from " + narrativeRef(t.from) : "", noteLine(), ...extras(new Set(["from","to"]))]);
  if (c === "deposit" || c === "receive") return linesFor(String(t.actor || "").trim() || narrativeDepositSource(t), "paid", "me", [t.account ? "to " + narrativeRef(t.account) : "", noteLine(), ...extras(new Set(["account","to","from"]))]);
  if (c === "transfer") {
   if (String(t.to || "").trim()) {
    const body = [actorName, "transferred"];
    if (amount !== "") body.push(amount);
    body.push(".");
    if (t.time) body.push("on " + String(t.time));
    if (t.from) body.push("from " + narrativeRef(t.from));
    if (t.to) body.push("to " + narrativeRef(t.to));
    const nl = noteLine(); if (nl) body.push(nl);
    body.push(...extras(new Set(["from","to"])));
    return body.join("\n");
   }
   return linesFor(actorName, "removed", narrativeRef(t.from) || "funds", [t.from ? "from " + narrativeRef(t.from) : "", noteLine(), ...extras(new Set(["from","to"]))]);
  }
  if (c === "borrow") {
   if (String(t.to || "").trim()) return linesFor(actorName, "borrowed", t.to, [t.from ? "from " + narrativeRef(t.from) : "", noteLine(), ...extras(new Set(["from","to"]))]);
   return linesFor(String(t.actor || "").trim() || narrativeRef(t.from) || "I", "lent", "me", [noteLine(), ...extras(new Set(["from","to"]))]);
  }
  if (c === "lend") return linesFor(actorName, "lent", narrativeRef(t.to || t.name || t.account || "external"), [noteLine(), ...extras(new Set(["from","to","name","account"]))]);
  if (c === "billDue") return linesFor(actorName, "owe", t.to || "", [t.from ? "from " + narrativeRef(t.from) : "", noteLine(), ...extras(new Set(["from","to"]))]);
  if (c === "incomeExpected") return linesFor(actorName, "expect", narrativeDepositSource(t), [t.account ? "to " + narrativeRef(t.account) : "", noteLine(), ...extras(new Set(["account","to","from"]))]);
  if (c === "request") return linesFor(String(t.actor || "").trim() || t.from || t.name || "requester", "requested", t.to || "me", [noteLine(), ...extras(new Set(["from","to","name"]))]);
  if (c === "approveRequest") return linesFor(actorName, "approved", t.request || "request", [t.account ? "account " + narrativeRef(t.account) : "", t.from ? "from " + narrativeRef(t.from) : "", ...extras(new Set(["request","account","from"]))]);
  if (c === "declineRequest") return linesFor(actorName, "declined", t.request || "request", [...extras(new Set(["request"]))]);
  if (c === "appraise") return linesFor(actorName, "appraised", narrativeRef(t.account), [noteLine(), ...extras(new Set(["account","to"]))]);
  return "command " + c + "\n" + Object.keys(t).filter(k => k !== "command" && t[k] !== undefined && t[k] !== null).map(k => k === "time" ? "date " + txValue(t[k]) : narrativeFieldLine(k, txValue(t[k]))).join("\n");
 }
 const logToText = txs => txs.map(serializeTx).join("\n\n") + "\n";
 function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }
 function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
 const ID_RE = /^[A-Za-z0-9]+(?:\.[A-Za-z0-9]+)*$/, ADDR_RE = /^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*$/;
 // Account ids are full names: single segments ("steph") or any number of dot-separated segments ("john.venmo.steph").
 // An account in file "breck" with id "navyfed" can be addressed as "navyfed" or "breck.navyfed".
 const normAddr = ref => String(ref == null ? "" : ref).trim();
 function normalizeSlip(t) {
  const o = Object.assign({}, t);
  if (o.command === "createFile") { if (o.id != null) o.id = cleanOwner(o.id); return o; }
  ["account", "from", "to"].forEach(k => { if (typeof o[k] === "string") o[k] = normAddr(o[k]); });
  return o;
 }
 const normalizeSlips = list => (list || []).map(normalizeSlip);
 const cleanOwner = v => String(v || "").replace(/[^A-Za-z0-9_]/g, "");
 const requestPartyIsSelf = (party, s) => {
  const p = String(party || "").trim().toLowerCase();
  if (!p) return false;
  if (p === "me" || p === "you" || p === "self") return true;
  const owner = cleanOwner(s && s.owner ? s.owner : "").toLowerCase();
  const holder = String((s && s.holder) || "").trim().toLowerCase();
  if (owner && p === owner) return true;
  return !!(holder && p === holder);
 };
 const requestWeReceive = (r, s) => requestPartyIsSelf(r.from, s) && !requestPartyIsSelf(r.to, s);
 const accountAddr = a => String(a && a.id || "");
 const sameNetwork = (a, b) => { if (!a || !b || a === b) return false; const ka = networkKeyOf(a), kb = networkKeyOf(b); return !!ka && ka === kb; };
 const linkMatch = (l, a, b) => { const al = a.toLowerCase(), bl = b.toLowerCase(), lf = l.from.toLowerCase(), lt = l.to.toLowerCase(); return (lf === al && lt === bl) || (lf === bl && lt === al); };
 const ACCT_INDEX = new WeakMap();
 function findAccountIn(list, ref, h) {
  const raw = String(ref == null ? "" : ref).trim();
  if (!raw || !list) return null;
  const r = raw.toLowerCase();
  const map = ACCT_INDEX.get(list);
  const lookup = map
   ? (key => map.get(key) || null)
   : (key => list.find(a => String(a.id || "").toLowerCase() === key) || list.find(a => (a.aliases || []).some(al => String(al).toLowerCase() === key)));
  const hit = lookup(r);
  if (hit) return hit;
  const fid = cleanOwner(h || (state && state.owner) || "breckyunits").toLowerCase();
  if (fid && r.startsWith(fid + ".")) return lookup(r.slice(fid.length + 1));
  return null;
 }
 function hasExplicitLink(aAddr, bAddr, links) {
  return (links || (state && state.links) || []).some(l => linkMatch(l, aAddr, bAddr));
 }
 function areLinked(a, b, s) {
  s = s || state;
  if (!a || !b || a === b) return false;
  return sameNetwork(a, b) || hasExplicitLink(accountAddr(a, s.owner), accountAddr(b, s.owner), s.links);
 }
 function accountLinks(a, s) {
  s = s || state;
  if (!a) return [];
  return s.accounts.filter(o => o !== a && areLinked(a, o, s)).map(o => ({ account: o, kind: sameNetwork(a, o) ? "network" : "link" }));
 }
 function findRoute(fromRef, toRef, s) {
  s = s || state;
  const src = findAccountIn(s.accounts, fromRef, s.owner), dst = findAccountIn(s.accounts, toRef, s.owner);
  if (!src || !dst || src === dst || src.currency !== dst.currency) return null;
  const queue = [[src]], visited = new Set([accountAddr(src, s.owner).toLowerCase()]);
  while (queue.length) {
   const path = queue.shift(), cur = path[path.length - 1];
   for (let i = 0; i < s.accounts.length; i++) {
    const next = s.accounts[i];
    if (next === cur || next.currency !== src.currency || !areLinked(cur, next, s)) continue;
    const key = accountAddr(next, s.owner).toLowerCase();
    if (visited.has(key)) continue;
    const nextPath = path.concat([next]);
    if (next === dst) return nextPath.slice(0, -1).map((f, idx) => ({ from: f, to: nextPath[idx + 1], kind: "transfer" }));
    visited.add(key);
    queue.push(nextPath);
   }
  }
  return null;
 }
 const slipTagList = raw => parseTagList(Array.isArray(raw) ? raw.join(" ") : raw);
 const parseAccountOrder = v => Array.from(new Set(String(v || "").split(",").map(x => String(x).trim().toLowerCase()).filter(Boolean)));
 // Pure reducer: log in, state out. Account ids are user-chosen; request IDs are sequential (r1, r2, ...),
 // randomness is seeded from each slip, so replay is identical everywhere.
 // ===== File imports (importSlips) & live/virtual slip streams (importStream) =====
 const droppedFileTexts = new Map();
 const fetchedImportTexts = new Map();
 const pendingImportFetches = new Set();
 const streamSlipCache = new Map();
 function registerDroppedFileText(name, text) {
  if (!name || typeof text !== "string") return;
  const raw = String(name).replace(/\\/g, "/").replace(/^\.\//, "");
  const base = raw.split("/").pop() || raw;
  const stem = base.replace(/\.(scroll|slips|txt)$/i, "");
  [raw, raw.toLowerCase(), base, base.toLowerCase(), stem, stem.toLowerCase(), "examples/" + base, "examples/" + stem].forEach(k => { if (k) droppedFileTexts.set(k, text); });
 }
 function normalizeImportPath(p) {
  return String(p || "").trim().replace(/\\/g, "/").replace(/^\.\//, "");
 }
 function resolveImportSlips(rawPath) {
  const norm = normalizeImportPath(rawPath);
  if (!norm) return null;
  const low = norm.toLowerCase();
  const base = norm.split("/").pop() || norm;
  const stem = base.replace(/\.(scroll|slips|txt)$/i, "");
  const stemLow = stem.toLowerCase();
  if (droppedFileTexts.has(norm)) return { text: droppedFileTexts.get(norm), resolvedPath: norm };
  if (droppedFileTexts.has(low)) return { text: droppedFileTexts.get(low), resolvedPath: norm };
  if (droppedFileTexts.has(base)) return { text: droppedFileTexts.get(base), resolvedPath: base };
  if (droppedFileTexts.has(stem)) return { text: droppedFileTexts.get(stem), resolvedPath: base };
  if (typeof document !== "undefined") {
   const ids = [norm.replace(/\.(scroll|slips|txt)$/i, ""), "examples/" + stem, stem];
   for (let i = 0; i < ids.length; i++) {
    const el = document.getElementById(ids[i]);
    if (el && el.tagName === "SCRIPT" && el.textContent) return { text: el.textContent, resolvedPath: ids[i] };
   }
  }
  if (typeof DEMOS !== "undefined") {
   const d = DEMOS.find(x => x.id.toLowerCase() === stemLow);
   if (d) {
    if (lazyDemoTexts[d.id] != null) return { text: lazyDemoTexts[d.id], resolvedPath: "examples/" + d.id + ".scroll" };
    if (d.lazy) {
     loadLazyDemo(d).then(() => { if (typeof refresh === "function") refresh(); }).catch(err => console.warn("[slips] Could not lazy-load importSlips:", rawPath, err));
     return { pending: true, resolvedPath: d.lazy };
    }
   }
  }
  if (fetchedImportTexts.has(norm)) {
   const hit = fetchedImportTexts.get(norm);
   return hit != null ? { text: hit, resolvedPath: norm } : null;
  }
  if (typeof fetch === "function" && typeof location !== "undefined" && location.protocol !== "file:") {
   if (!pendingImportFetches.has(norm)) {
    pendingImportFetches.add(norm);
    fetch(norm).then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); }).then(txt => {
     fetchedImportTexts.set(norm, txt);
     pendingImportFetches.delete(norm);
     if (typeof refresh === "function") refresh();
    }).catch(() => {
     fetchedImportTexts.set(norm, null);
     pendingImportFetches.delete(norm);
     console.warn("[slips] Could not resolve importSlips:", rawPath);
    });
   }
   return { pending: true, resolvedPath: norm };
  }
  return null;
 }
 const STREAM_CATEGORY_MERCHANTS = {
  grocery: ["Trader Joe's", "Whole Foods", "Kroger", "Safeway", "Costco", "Aldi", "Publix", "H-E-B"],
  dining: ["Starbucks", "Chipotle", "Sweetgreen", "McDonald's", "Panera Bread", "Local Cafe", "Ramen House", "Chick-fil-A"],
  retail: ["Target", "Walmart", "Home Depot", "IKEA", "Best Buy", "Nike", "Uniqlo", "Walgreens"],
  online: ["Amazon", "Apple Store", "Shopify Merchant", "Etsy", "eBay", "Stripe Checkout", "Chewy"],
  fuel: ["Shell", "Chevron", "Uber", "Lyft", "MTA Transit", "ExxonMobil", "BP Station"],
  utilities: ["AT&T", "Verizon", "ConEd", "PG&E", "Comcast", "T-Mobile", "Spectrum"],
  travel: ["Marriott", "Hilton", "Airbnb", "United Airlines", "Delta Air Lines", "Hertz", "Expedia"],
  healthcare: ["CVS Pharmacy", "Walgreens Rx", "Quest Diagnostics", "Kaiser Clinic", "One Medical"],
  entertainment: ["AMC Theatres", "Spotify", "Ticketmaster", "Netflix", "Steam", "Nintendo eShop"]
 };
 const STREAM_HUBS = [
  { name: "New York", weight: 18 }, { name: "London", weight: 13 }, { name: "Tokyo", weight: 11 },
  { name: "San Francisco", weight: 11 }, { name: "Chicago", weight: 9 }, { name: "Singapore", weight: 8 },
  { name: "Paris", weight: 8 }, { name: "Sydney", weight: 7 }, { name: "Toronto", weight: 8 },
  { name: "Honolulu", weight: 7 }
 ];
 function parseStreamMerchants(raw) {
  const def = "Grocery:22, Dining & Coffee:18, Retail:16, Online Shopping:13, Fuel & Transit:11, Utilities & Bills:8, Travel & Hotels:5, Healthcare:4, Entertainment:3";
  const items = String(raw || def).split(",").map(s => s.trim()).filter(Boolean).map(entry => {
   const parts = entry.split(":");
   const label = parts[0].trim();
   const weight = Math.max(0.1, Number(parts[1]) || 1);
   const low = label.toLowerCase();
   let names = null;
   if (/grocer|market|food/.test(low)) names = STREAM_CATEGORY_MERCHANTS.grocery;
   else if (/din|coffee|restaur|cafe/.test(low)) names = STREAM_CATEGORY_MERCHANTS.dining;
   else if (/retail|store|shop/.test(low) && !/online/.test(low)) names = STREAM_CATEGORY_MERCHANTS.retail;
   else if (/online|ecom|web/.test(low)) names = STREAM_CATEGORY_MERCHANTS.online;
   else if (/fuel|gas|transit|transport|uber/.test(low)) names = STREAM_CATEGORY_MERCHANTS.fuel;
   else if (/util|bill|telecom/.test(low)) names = STREAM_CATEGORY_MERCHANTS.utilities;
   else if (/travel|hotel|air|flight/.test(low)) names = STREAM_CATEGORY_MERCHANTS.travel;
   else if (/health|med|pharm/.test(low)) names = STREAM_CATEGORY_MERCHANTS.healthcare;
   else if (/entertain|media|stream|game/.test(low)) names = STREAM_CATEGORY_MERCHANTS.entertainment;
   else names = [label];
   // Optional third field fixes the direction of a category: "Label:weight:in|out|neutral".
   const direction = (parts[2] || "").trim().toLowerCase();
   if (direction === "in" || direction === "out" || direction === "neutral") return { label, weight, names: [label], direction };
   return { label, weight, names };
  });
  const totalW = items.reduce((n, x) => n + x.weight, 0) || 1;
  let acc = 0;
  return items.map(x => { acc += x.weight / totalW; return Object.assign({}, x, { cdf: acc }); });
 }
 function createSlipStream(spec, fallbackTs) {
  const id = String(spec.id || "stream").trim() || "stream";
  const type = String(spec.type || "virtual").trim().toLowerCase();
  const rSecIn = Number(String(spec.ratePerSecond || "").replace(/[,\s]/g, ""));
  const rDayIn = Number(String(spec.ratePerDay || "").replace(/[,\s]/g, ""));
  const ratePerDay = isFinite(rSecIn) && rSecIn > 0 ? rSecIn * 86400 : (isFinite(rDayIn) && rDayIn > 0 ? rDayIn : 1000);
  const ratePerSecond = ratePerDay / 86400;
  const seedStr = String(spec.seed != null && spec.seed !== "" ? spec.seed : id);
  const seedHash = hashStr(seedStr) >>> 0;
  const currency = String(spec.currency || "USD").trim() || "USD";
  const fromAcct = String(spec.from || (id + ".clearing")).trim();
  const toAcct = String(spec.to || "").trim();
  const refYear = fallbackTs ? new Date(fallbackTs).getFullYear() : new Date().getFullYear();
  const startMs = spec.start ? parseTime(spec.start, Date.UTC(refYear, 0, 1)) : Date.UTC(refYear, 0, 1);
  const endRaw = spec.end ? parseTime(spec.end, Date.UTC(refYear, 11, 31, 23, 59, 59)) : Date.UTC(refYear, 11, 31, 23, 59, 59);
  const endMs = endRaw <= startMs ? startMs + 365 * 86400000 : (spec.end && /^\d{4}-\d{2}-\d{2}$/.test(String(spec.end).trim()) ? endRaw + 86399999 : endRaw);
  const avgAmount = Math.max(0.01, Number(String(spec.avgAmount || "").replace(/[$,\s]/g, "")) || 48.5);
  const minAmount = Math.max(0.01, Number(String(spec.minAmount || "").replace(/[$,\s]/g, "")) || 1.25);
  const maxAmount = Math.max(minAmount, Number(String(spec.maxAmount || "").replace(/[$,\s]/g, "")) || 2500);
  const inflowShare = Math.max(0, Math.min(1, spec.inflowShare != null && spec.inflowShare !== "" ? Number(spec.inflowShare) : 0.06));
  const neutralShare = Math.max(0, Math.min(1 - inflowShare, spec.neutralShare != null && spec.neutralShare !== "" ? Number(spec.neutralShare) : 0.04));
  const outflowShare = Math.max(0, 1 - inflowShare - neutralShare);
  const merchants = parseStreamMerchants(spec.merchants);
  const directional = merchants.filter(c => c.direction);
  const baseTags = slipTagList(spec.tags);
  function dayFactor(dayIdx) {
   const r = rng((seedHash ^ Math.imul(dayIdx | 0, 2654435761)) >>> 0);
   const dow = ((dayIdx % 7) + 7) % 7;
   const wk = dow === 5 || dow === 6 ? 1.07 : dow === 0 ? 0.93 : 1.0;
   return wk * (0.93 + r() * 0.14);
  }
  function dayCount(dayStartMs) {
   const dayEndMs = dayStartMs + 86399999;
   const ovStart = Math.max(dayStartMs, startMs), ovEnd = Math.min(dayEndMs, endMs);
   if (ovEnd < ovStart) return 0;
   const frac = (ovEnd - ovStart + 1) / 86400000;
   const dayIdx = Math.floor(dayStartMs / 86400000);
   return Math.max(0, Math.round(ratePerDay * frac * dayFactor(dayIdx)));
  }
  function countInRange(sMs, eMs) {
   const a = Math.max(sMs, startMs), b = Math.min(eMs, endMs);
   if (b < a) return 0;
   const spanDays = (b - a + 1) / 86400000;
   if (spanDays > 400) return Math.round(ratePerDay * spanDays);
   const d0 = new Date(a); d0.setHours(0, 0, 0, 0);
   let total = 0;
   for (let ms = d0.getTime(); ms <= b; ms += 86400000) {
    const dayEnd = ms + 86399999;
    const ovA = Math.max(ms, a), ovB = Math.min(dayEnd, b);
    if (ovB >= ovA) total += Math.round(ratePerDay * ((ovB - ovA + 1) / 86400000) * dayFactor(Math.floor(ms / 86400000)));
   }
   return total;
  }
  function totalsInRange(sMs, eMs, filter) {
   const n = countInRange(sMs, eMs);
   const f = filter || { in: true, out: true, neu: true };
   const inN = f.in ? Math.round(n * inflowShare) : 0;
   const outN = f.out ? Math.round(n * outflowShare) : 0;
   const neuN = f.neu ? Math.max(0, n - Math.round(n * inflowShare) - Math.round(n * outflowShare)) : 0;
   return { count: inN + outN + neuN, inTotal: round2(inN * avgAmount), outTotal: round2(outN * avgAmount) };
  }
  function slipAt(dayStartMs, ordinal) {
   const dk = dayKey(dayStartMs);
   const ord = Math.max(0, Math.floor(ordinal) || 0);
   const key = "s:" + id + ":" + dk + ":" + ord;
   const cached = streamSlipCache.get(key);
   if (cached) return cached;
   const r = rng((seedHash ^ hashStr(dk + ":" + ord)) >>> 0);
   const uKind = r();
   const isIn = uKind < inflowShare;
   const isNeu = !isIn && uKind < inflowShare + neutralShare;
   const uCat = r();
   let cat = merchants[merchants.length - 1];
   for (let i = 0; i < merchants.length; i++) { if (uCat <= merchants[i].cdf) { cat = merchants[i]; break; } }
   if (directional.length === merchants.length) {
    const direction = isIn ? "in" : isNeu ? "neutral" : "out";
    const choices = directional.filter(c => c.direction === direction);
    if (choices.length) {
     let pick = uCat * choices.reduce((n, c) => n + c.weight, 0);
     cat = choices[choices.length - 1];
     for (const c of choices) { pick -= c.weight; if (pick < 0) { cat = c; break; } }
    }
   }
   const merchant = cat.names[Math.floor(r() * cat.names.length) % cat.names.length];
   const hub = STREAM_HUBS[Math.floor(r() * STREAM_HUBS.length) % STREAM_HUBS.length].name;
   const u1 = Math.max(1e-6, r()), u2 = r();
   const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
   const rawAmt = avgAmount * Math.exp(z * 0.85 - 0.36);
   const amount = round2(Math.max(minAmount, Math.min(maxAmount, rawAmt)));
   const ts = Math.min(endMs, Math.max(startMs, dayStartMs + Math.floor(r() * 86399) * 1000));
   const timeStr = formatHumanTime(ts);
   const catTag = cat.label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
   const tags = baseTags.concat(catTag ? [catTag] : []);
   let slip, rawTx;
   if (isNeu) {
    const dest = toAcct || fromAcct;
    const note = "Settlement batch · " + hub + " (" + cat.label + ")";
    rawTx = { command: "transfer", time: timeStr, from: fromAcct, to: dest, amount, note, tags: tags.join(" ") };
    slip = { id: key, ts, kind: "transfer", from: fromAcct, to: dest, amount, note, currency, tags, streamId: id, _streamTx: rawTx };
   } else if (isIn) {
    const note = (cat.direction ? merchant : merchant + " credit") + " · " + hub;
    rawTx = { command: "deposit", time: timeStr, actor: merchant, account: fromAcct, amount, note, tags: tags.join(" ") };
    slip = { id: key, ts, kind: "deposit", to: fromAcct, name: merchant, amount, note, currency, tags, streamId: id, _streamTx: rawTx };
   } else {
    const note = cat.label + " · " + hub;
    rawTx = { command: "pay", time: timeStr, from: fromAcct, to: merchant, amount, note, tags: tags.join(" ") };
    slip = { id: key, ts, kind: "pay", from: fromAcct, to: merchant, amount, note, currency, tags, streamId: id, _streamTx: rawTx };
   }
   if (streamSlipCache.size > 2400) streamSlipCache.clear();
   streamSlipCache.set(key, slip);
   return slip;
  }
  let running = false, startedAt = 0, elapsedBaseSec = 0;
  return {
   id, type, spec, ratePerDay, ratePerSecond, seed: seedStr, currency, from: fromAcct, to: toAcct,
   startMs, endMs, avgAmount, minAmount, maxAmount, inflowShare, neutralShare, outflowShare, merchants, tags: baseTags,
   dayCount, countInRange, totalsInRange, slipAt,
   start(baseSec) { running = true; startedAt = performance.now(); if (baseSec != null) elapsedBaseSec = baseSec; },
   stop() { if (running) { elapsedBaseSec += (performance.now() - startedAt) / 1000; running = false; } },
   elapsedSec() { return elapsedBaseSec + (running ? (performance.now() - startedAt) / 1000 : 0); },
   emittedCount() { return this.elapsedSec() * ratePerSecond; }
  };
 }
 function formatBadgeCount(n) {
  if (n >= 1e9) return (n / 1e9).toFixed(n >= 1e10 ? 1 : 2).replace(/\.0+$/, "") + "B";
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e8 ? 0 : 1).replace(/\.0$/, "") + "M";
  if (n >= 1e4) return (n / 1e3).toFixed(n >= 1e5 ? 0 : 1).replace(/\.0$/, "") + "K";
  return String(Math.round(n));
 }
 // Invalid slips (e.g. overdrafts) are skipped.
 function replay(txs) {
  streamSlipCache.clear();
  const s = { version: 3, owner: "breckyunits", file: { id: "" }, holder: "", accounts: [], accountOrder: [], links: [], requests: [], slips: [], streams: [], streamMap: new Map(), imports: [], settings: {}, index: null };
  const acctByKey = new Map();
  ACCT_INDEX.set(s.accounts, acctByKey);
  const orderSet = new Set();
  let orderNeedsSync = false;
  const n = { r: 0 };
  const find = (list, id) => list.find(x => x.id === id);
  const visitedImports = new Set();
  const applyTx = (t, i, importedFrom) => {
   const ts = parseTime(t.time, 0), amt = round2(t.amount);
   const log = o => {
    const slip = Object.assign({ id: importedFrom ? "imp:" + s.slips.length : "t" + (i + 1), ts }, o);
    if (importedFrom) { slip.importedFrom = importedFrom; slip._rawTx = t; }
    if (t.tags != null) { const tags = slipTagList(t.tags); if (tags.length) slip.tags = tags; }
    s.slips.push(slip);
   };
   const a = t.account ? findAccountIn(s.accounts, t.account, s.owner) : null;
   const from = t.from ? findAccountIn(s.accounts, t.from, s.owner) : null;
   if (t.command === "createFile") { if (!importedFrom || !s.file.id) { if (t.id) s.owner = cleanOwner(t.id); s.file = { id: s.owner }; } }
   else if (t.command === "setName") { if (!importedFrom || !s.holder) s.holder = t.name || ""; }
   else if (t.command === "setState") { if (!importedFrom || !s.settings.state) s.settings.state = String(t.state || "").trim().toUpperCase(); }
   else if (t.command === "importSlips") {
    const p = normalizeImportPath(t.path);
    const key = p.toLowerCase();
    if (!p) return;
    if (visitedImports.has(key)) { console.warn("[slips] Circular importSlips skipped:", p); return; }
    const res = resolveImportSlips(p);
    if (!res) { console.warn("[slips] Could not resolve importSlips:", p); return; }
    if (res.pending) return;
    visitedImports.add(key);
    s.imports.push(res.resolvedPath);
    const childTxs = normalizeSlips(parseLog(res.text));
    childTxs.forEach((ct, ci) => applyTx(ct, ci, res.resolvedPath));
    visitedImports.delete(key);
   }
   else if (t.command === "importStream") {
    const st = createSlipStream(t, ts);
    s.streams.push(st);
    s.streamMap.set(st.id, st);
   }
   else if (t.command === "createAccount") {
    const currency = t.currency || "USD", id = String(t.id || "");
    const addr = id.toLowerCase();
    if (ID_RE.test(id) && !acctByKey.has(addr)) {
     const acc = { id, currency, number: t.number != null ? String(t.number).trim() : "", icon: t.icon != null ? String(t.icon).trim() : "", url: t.url != null ? String(t.url).trim() : "", balance: 0, tags: t.tags != null ? slipTagList(t.tags) : smartTagsForId(id), createdAt: ts };
     s.accounts.push(acc);
     acctByKey.set(addr, acc);
     if (orderNeedsSync) {
      const rankMap = new Map();
      s.accountOrder.forEach((k, idx) => rankMap.set(k, idx));
      const others = s.accounts.slice(0, -1).map((x, idx) => { const k = accountAddr(x, s.owner).toLowerCase(); return { k, idx, r: rankMap.has(k) ? rankMap.get(k) : Infinity }; }).sort((x, y) => x.r === y.r ? x.idx - y.idx : x.r - y.r).map(x => x.k);
      s.accountOrder = others.filter(k => k !== addr);
      orderSet.clear();
      s.accountOrder.forEach(k => orderSet.add(k));
      orderNeedsSync = false;
     } else if (orderSet.has(addr)) {
      s.accountOrder = s.accountOrder.filter(k => k !== addr);
     }
     s.accountOrder.push(addr);
     orderSet.add(addr);
    }
   }
   else if (t.command === "changeAccountOrder") {
    s.accountOrder = parseAccountOrder(t.order);
    orderSet.clear();
    s.accountOrder.forEach(k => orderSet.add(k));
    orderNeedsSync = true;
   }
   else if (t.command === "updateAccount") { if (a) {
    if (t.number != null) a.number = String(t.number).trim();
    if (t.currency) a.currency = String(t.currency).trim().toUpperCase() || "USD";
    if (t.icon != null) a.icon = String(t.icon).trim();
    if (t.url != null) a.url = String(t.url).trim();
    const oldAddr = accountAddr(a, s.owner);
    const oldId = a.id;
    const nid = t.id != null ? String(t.id).trim() : a.id;
    const newAddr = accountAddr({ id: nid }, s.owner);
    const newKey = newAddr.toLowerCase(), oldKey = oldAddr.toLowerCase();
    const conflict = acctByKey.get(newKey);
    if (ID_RE.test(nid) && newKey !== oldKey && (!conflict || conflict === a)) {
     a.aliases = (a.aliases || []).concat([oldAddr]);
     a.id = nid;
     acctByKey.set(newKey, a);
     const oldSmart = smartTagsForId(oldId), newSmart = smartTagsForId(nid);
     const kept = (a.tags || []).filter(tg => !oldSmart.includes(tg.toLowerCase()) || newSmart.includes(tg.toLowerCase()));
     newSmart.forEach(tg => { if (!kept.some(x => x.toLowerCase() === tg)) kept.push(tg); });
     a.tags = kept;
     s.accountOrder = s.accountOrder.map(x => x === oldKey ? newKey : x);
     if (orderSet.delete(oldKey)) orderSet.add(newKey);
     s.slips.forEach(x => ["from", "to", "note"].forEach(k => { if (typeof x[k] === "string" && x[k].includes(oldAddr)) x[k] = x[k].split(oldAddr).join(newAddr); }));
     s.links.forEach(l => { if (l.from.toLowerCase() === oldKey) l.from = newAddr; if (l.to.toLowerCase() === oldKey) l.to = newAddr; });
    }
    if (t.tags != null) a.tags = slipTagList(t.tags);
   } }
   else if (t.command === "closeAccount") { if (a && a.balance <= 0.01) { const ad = accountAddr(a, s.owner).toLowerCase(); s.accounts.splice(s.accounts.indexOf(a), 1); acctByKey.delete(ad); (a.aliases || []).forEach(al => { const alk = String(al).toLowerCase(); if (acctByKey.get(alk) === a) acctByKey.delete(alk); }); s.accountOrder = s.accountOrder.filter(x => x !== ad); orderSet.delete(ad); s.links = s.links.filter(l => l.from.toLowerCase() !== ad && l.to.toLowerCase() !== ad); } }
   else if (t.command === "addLink") { const fa = findAccountIn(s.accounts, t.from, s.owner), fb = findAccountIn(s.accounts, t.to, s.owner); const ca = fa ? accountAddr(fa, s.owner) : String(t.from || "").trim(), cb = fb ? accountAddr(fb, s.owner) : String(t.to || "").trim(); if (ADDR_RE.test(ca) && ADDR_RE.test(cb) && ca.toLowerCase() !== cb.toLowerCase() && !s.links.some(l => linkMatch(l, ca, cb))) s.links.push({ from: ca, to: cb }); }
   else if (t.command === "removeLink") { const fa = findAccountIn(s.accounts, t.from, s.owner), fb = findAccountIn(s.accounts, t.to, s.owner); const ca = fa ? accountAddr(fa, s.owner) : String(t.from || "").trim(), cb = fb ? accountAddr(fb, s.owner) : String(t.to || "").trim(); s.links = s.links.filter(l => !linkMatch(l, ca, cb)); }
   else if (t.command === "addTag") { if (a) { const tag = String(t.tag || "").trim(); if (tag && !a.tags.some(x => x.toLowerCase() === tag.toLowerCase())) a.tags.push(tag); } }
   else if (t.command === "removeTag") { if (a) { const tag = String(t.tag || "").trim().toLowerCase(); a.tags = a.tags.filter(x => x.toLowerCase() !== tag); } }
   else if (t.command === "appraise") { if (a && amt >= 0) { a.balance = amt; log({ kind: "appraise", amount: amt, to: accountAddr(a, s.owner), note: t.note || ("Appraised · " + accountAddr(a, s.owner)) }); } }
   else if (t.command === "receive") { const ra = a || (t.to ? findAccountIn(s.accounts, t.to, s.owner) : null); if (ra && amt > 0) { ra.balance = round2(ra.balance + amt); log({ kind: "deposit", amount: amt, to: accountAddr(ra, s.owner), note: t.note || ("Received · " + accountAddr(ra, s.owner)) }); } }
   else if (t.command === "deposit") { if (a && amt > 0) { a.balance = round2(a.balance + amt); log({ kind: "deposit", amount: amt, to: accountAddr(a, s.owner), note: t.note || ("Deposit · " + accountAddr(a, s.owner)) }); } }
   else if (t.command === "transfer") { const toRaw = String(t.to || "").trim(), to = toRaw ? findAccountIn(s.accounts, t.to, s.owner) : null; if (from && amt > 0 && from.balance >= amt && (!toRaw || (to && to !== from && from.currency === to.currency))) { from.balance = round2(from.balance - amt); if (to) { to.balance = round2(to.balance + amt); log({ kind: "transfer", amount: amt, from: accountAddr(from, s.owner), to: accountAddr(to, s.owner), note: t.note || accountAddr(to, s.owner) }); } else log({ kind: "send", amount: amt, from: accountAddr(from, s.owner), to: "", note: t.note || "Removed" }); } }
   else if (t.command === "pay") { const to = String(t.to || ""), dest = findAccountIn(s.accounts, to, s.owner); if (from && ADDR_RE.test(to) && amt > 0 && from.balance >= amt && (!dest || (dest !== from && dest.currency === from.currency))) { from.balance = round2(from.balance - amt); if (dest) dest.balance = round2(dest.balance + amt); log({ kind: "send", amount: amt, from: accountAddr(from, s.owner), to, note: t.note || "" }); } }
   else if (t.command === "borrow") { const acct = (t.from && findAccountIn(s.accounts, t.from, s.owner)) || a; if (acct && amt > 0) { acct.balance = round2(acct.balance - amt); log({ kind: "borrow", amount: amt, from: accountAddr(acct, s.owner), to: String(t.to || t.name || ""), note: t.note || "" }); } }
   else if (t.command === "lend") { const acct = (t.to && findAccountIn(s.accounts, t.to, s.owner)) || a; if (acct && amt > 0) { acct.balance = round2(acct.balance + amt); log({ kind: "lend", amount: amt, from: accountAddr(acct, s.owner), to: String(t.name || ""), note: t.note || "" }); } }
   else if (t.command === "billDue") { if (from && amt > 0) log({ kind: "bill", amount: amt, from: accountAddr(from, s.owner), to: String(t.to || ""), note: t.note || "" }); }
   else if (t.command === "incomeExpected") { if (a && amt > 0) log({ kind: "income", amount: amt, to: accountAddr(a, s.owner), note: t.note || "" }); }
   else if (t.command === "request") { if (amt > 0) { const self = s.holder || s.owner || "You"; const fromParty = String(t.from || t.name || "Requester").trim() || "Requester"; const toParty = String(t.to || self).trim() || self; s.requests.push({ id: "r" + (++n.r), from: fromParty, to: toParty, amount: amt, note: t.note || "", status: "pending", createdAt: ts }); } }
   else if (t.command === "approveRequest") { const rq = find(s.requests, t.request); if (rq && rq.status === "pending") { if (requestWeReceive(rq, s)) { const acc = findAccountIn(s.accounts, t.account || t.to, s.owner); if (acc) { acc.balance = round2(acc.balance + rq.amount); rq.status = "paid"; log({ kind: "request", amount: rq.amount, to: accountAddr(acc, s.owner), name: rq.to, received: true, note: "Received from " + rq.to + (rq.note ? " · " + rq.note : "") }); } } else if (from && from.balance >= rq.amount) { from.balance = round2(from.balance - rq.amount); rq.status = "paid"; log({ kind: "request", amount: rq.amount, from: accountAddr(from, s.owner), name: rq.from, note: "Paid " + rq.from + (rq.note ? " · " + rq.note : "") }); } } }
   else if (t.command === "declineRequest") { const rq = find(s.requests, t.request); if (rq && rq.status === "pending") { rq.status = "declined"; const who = requestWeReceive(rq, s) ? rq.to : rq.from; log({ kind: "request", amount: 0, name: who, note: "Declined " + who }); } }
  };
  txs.forEach((t, i) => applyTx(t, i, null));
  s.slips.reverse();
  const slipCounts = new Map();
  let minTs = null;
  for (let i = 0; i < s.slips.length; i++) {
   const sl = s.slips[i];
   if (minTs === null || sl.ts < minTs) minTs = sl.ts;
   const fk = sl.from ? String(sl.from).toLowerCase() : "";
   const tk = sl.to ? String(sl.to).toLowerCase() : "";
   if (fk) slipCounts.set(fk, (slipCounts.get(fk) || 0) + 1);
   if (tk && tk !== fk) slipCounts.set(tk, (slipCounts.get(tk) || 0) + 1);
  }
  if (minTs === null && s.streams.length) { s.streams.forEach(st => { if (minTs === null || st.startMs < minTs) minTs = st.startMs; }); }
  const accountsBySize = s.accounts.map((a, i) => ({ a, i, mag: Math.abs(Number(a.balance) || 0) })).sort((x, y) => (y.mag - x.mag) || (x.i - y.i)).map(x => x.a);
  const slipsBySize = s.slips.map((t, idx) => ({ t, idx, amt: Math.abs(Number(t.amount) || 0) })).sort((a, b) => (b.amt - a.amt) || (b.t.ts - a.t.ts) || (a.idx - b.idx));
  s.index = { accountsBySize, slipsBySize, slipCounts, minTs };
  return s;
 }
 // Starter slips come from the seven examples in examples/, inlined as <script type="text/plain">.
 const DEMOS = [
  { id: "collegeStudent", label: "College student", desc: "Ethan, 19, a college student who also trades crypto." },
  { id: "youngProfessional", label: "Young professional", desc: "Daniel, 25, in his second year of his first career job." },
  { id: "carpenter", label: "Carpenter", desc: "Marcus, 35, runs his own carpentry shop and actively trades stocks." },
  { id: "singleMom", label: "Single mom", desc: "Denise, 50, a homeowner with a W-2 job and 2 kids." },
  { id: "startupFounder", label: "Startup founder", desc: "Owen, 45, runs his startup and invests as an angel." },
  { id: "bankOfSlips", label: "Bank of Slips", desc: "A community bank's own books holding all five customers' deposits and a shop loan." },
  { id: "slipchain", label: "Slip Chain", desc: "A blockchain ledger for slips (SLIP, $1 each) with all five users' wallets and validator fees." },
  { id: "bitcoin2009", label: "Bitcoin 2009", desc: "The first year of Bitcoin: all 32,490 mined blocks and the 219 transactions between people, from real chain data.", lazy: "examples/bitcoin2009.js" },
  { id: "visa", label: "Visa (stream)", desc: "Visa global card network (~771M slips/day, ~8,924/sec), generated lazily from an importStream block." },
  { id: "solana", label: "Solana (stream)", desc: "Solana blockchain (~168M slips/day, ~1,944/sec) in SOL, generated lazily from an importStream block." },
  { id: "federalReserve", label: "Federal Reserve (stream)", desc: "Federal Reserve payments and bank reserves (~130M slips/day), generated lazily from an importStream block." },
  { id: "usTreasury", label: "US Treasury (stream)", desc: "US Treasury tax receipts and federal payments (~3.7M slips/day), generated lazily from an importStream block." },
  { id: "hawaii", label: "State of Hawaii (stream)", desc: "State of Hawaii tax receipts and public spending (~150K slips/day), generated lazily from an importStream block." }
 ];
 const DEFAULT_DEMO = "youngProfessional";
 let demoId = DEFAULT_DEMO; // which demo the seed comes from
 const isDemoId = id => DEMOS.some(d => d.id === id);
 // Lazy demos live in a separate JS file (generated from examples/<id>.scroll by buildLazyDemos.mjs) and load on demand via a <script src>, which works on file:// and http.
 const lazyDemoTexts = {};
 const lazyDemoLoads = {};
 const lazyDemoOf = id => DEMOS.find(d => d.id === id && d.lazy);
 let demoLoadSeq = 0; // bumps whenever the chosen demo/data changes, so a stale lazy load is ignored
 function loadLazyDemo(d) {
  if (lazyDemoTexts[d.id] != null) return Promise.resolve(lazyDemoTexts[d.id]);
  if (lazyDemoLoads[d.id]) return lazyDemoLoads[d.id];
  lazyDemoLoads[d.id] = new Promise((resolve, reject) => {
   const el = document.createElement("script");
   el.src = d.lazy;
   el.async = true;
   el.onload = () => {
    const text = window.__SLIPS_LAZY_DEMOS && window.__SLIPS_LAZY_DEMOS[d.id];
    if (typeof text === "string" && text) { lazyDemoTexts[d.id] = text; resolve(text); }
    else { el.remove(); delete lazyDemoLoads[d.id]; reject(new Error(d.lazy + " did not contain the " + d.label + " demo.")); }
   };
   el.onerror = () => { el.remove(); delete lazyDemoLoads[d.id]; reject(new Error("Could not load " + d.lazy + ".")); };
   document.head.appendChild(el);
  });
  return lazyDemoLoads[d.id];
 }
 function seedTime(v, now) {
  return parseTime(v, now);
 }
 // seedLog re-parses the whole demo text on every call, and fullLog() is called once per rendered slip in the
 // zoomed stack, so cache the parsed seed (callers only read it; fullLog concatenates into a new array).
 let seedLogCache = null;
 function seedLog(now) {
  const id = isDemoId(demoId) ? demoId : DEFAULT_DEMO;
  const demo = document.getElementById("examples/" + id);
  const text = lazyDemoTexts[id] != null ? lazyDemoTexts[id] : (demo ? demo.textContent : "");
  if (seedLogCache && seedLogCache.id === id && seedLogCache.text === text && seedLogCache.now === now) return seedLogCache.log;
  const log = parseSeedLog(text, now);
  seedLogCache = { id, text, now, log };
  return log;
 }
 function parseSeedLog(text, now) {
  return normalizeSlips(parseLog(text)).map(t => {
   const o = Object.assign({}, t);
   o.time = formatHumanTime(seedTime(t.time, now));
   return o;
  });
 }
 // @@REDUCER-END
 // ===== Log <-> URL using Patch (https://breck.lol/patch.html) =====
 // Each slip is one Patch row: command=key=value=key=value...
 // "at" holds unix seconds and is only written when the time changes.
 // Rows are joined with "&", so the whole query string is the history file.
 class Patch {
   constructor(patchInput = "", rowDelimiter = "&", columnDelimiter = "=") {
     this.rowDelimiter = rowDelimiter
     this.columnDelimiter = columnDelimiter
     // The pipeline of encodings. Operations will be run in order for encoding (and reveresed for decoding).
     this.encoders = [
       {
         encode: (str) => encodeURIComponent(str),
         decode: (str) => decodeURIComponent(str),
       },
       {
         encode: (str) =>
           this.replaceAll(
             str,
             columnDelimiter,
             encodeURIComponent(columnDelimiter)
           ),
         decode: (str) =>
           this.replaceAll(
             str,
             encodeURIComponent(columnDelimiter),
             columnDelimiter
           ),
       },
       {
         encode: (str) =>
           this.replaceAll(str, rowDelimiter, encodeURIComponent(rowDelimiter)),
         decode: (str) =>
           this.replaceAll(str, encodeURIComponent(rowDelimiter), rowDelimiter),
       },
       {
         // Turn "%20" into "+" for prettier urls.
         encode: (str) => str.replace(/\%20/g, "+"),
         decode: (str) => str.replace(/\+/g, "%20"),
       },
     ]
     if (typeof patchInput === "string")
       this.uriEncodedString = patchInput.replace(/^\#/, "")
     else if (Array.isArray(patchInput))
       this.uriEncodedString = this.arrayToEncodedString(patchInput)
     else this.uriEncodedString = this.objectToEncodedString(patchInput)
   }
   replaceAll(str, search, replace) {
     return str.split(search).join(replace)
   }
   objectToEncodedString(obj) {
     return Object.keys(obj)
       .map((identifierCell) => {
         const value = obj[identifierCell]
         const valueCells = value instanceof Array ? value : [value]
         const row = [identifierCell, ...valueCells].map((cell) =>
           this.encodeCell(cell)
         )
         return row.join(this.columnDelimiter)
       })
       .join(this.rowDelimiter)
   }
   arrayToEncodedString(arr) {
     return arr
       .map((line) =>
         line.map((cell) => this.encodeCell(cell)).join(this.columnDelimiter)
       )
       .join(this.rowDelimiter)
   }
   get array() {
     return this.uriEncodedString
       .split(this.rowDelimiter)
       .map((line) =>
         line.split(this.columnDelimiter).map((cell) => this.decodeCell(cell))
       )
   }
   get object() {
     const patchObj = {}
     if (!this.uriEncodedString) return patchObj
     this.array.forEach((cells) => {
       const identifierCell = cells.shift()
       patchObj[identifierCell] = cells.length > 1 ? cells : cells[0] // If a single value, collapse to a simple tuple. todo: sure about this design?
     })
     return patchObj
   }
   encodeCell(unencodedCell) {
     return this.encoders.reduce(
       (str, encoder) => encoder.encode(str),
       unencodedCell
     )
   }
   decodeCell(encodedCell) {
     return this.encoders
       .slice()
       .reverse()
       .reduce((str, encoder) => encoder.decode(str), encodedCell)
   }
 }
 function logToPatch(txs) {
  let prev = null;
  return new Patch(txs.map(t => {
   const row = [t.command], sec = Math.round(parseTime(t.time, 0) / 1000);
   if (sec !== prev) { row.push("at", String(sec)); prev = sec; }
   Object.keys(t).forEach(k => { const v = t[k], keepEmpty = t.command === "updateAccount" && (k === "number" || k === "icon" || k === "url" || k === "tags"); if (k !== "command" && k !== "time" && v !== undefined && v !== null && (v !== "" || keepEmpty)) row.push(k, txValue(v)); });
   return row;
  })).uriEncodedString;
 }
 function patchToLog(str) {
  let prev = 0;
  return new Patch(String(str || "").replace(/^\?/, "")).array.filter(r => r[0]).map(r => {
   const t = { command: r[0] };
   for (let i = 1; i + 1 < r.length; i += 2) { if (r[i] === "at") prev = Number(r[i + 1]) * 1000; else t[r[i] === "date" ? "time" : r[i]] = r[i + 1]; }
   t.time = formatHumanTime(prev);
   return t;
  });
 }
 const nowSec = () => Math.floor(Date.now() / 1000) * 1000; // times are whole seconds so URLs replay exactly
 const LAST_KEY = "slips.lastLog"; // remembers the full slips log in localStorage
 const DEMO_KEY = "slips.demo"; // remembers which demo was chosen (its id; older saves stored "1") when the log is the demo
 // The slips log is persisted in localStorage, never in the URL.
 const seedNow = nowSec();
 let state = null;
 let txLog = [];
 let overrideSeed = false; // true after the history file is edited: txLog is the whole file, seed is not prepended
 const fullLog = () => overrideSeed ? txLog.slice() : seedLog(seedNow).concat(txLog);
 state = replay(fullLog());
 function persist() {
  // The full history lives in localStorage only; never write it into the URL.
  cleanUrl();
  if (txLog.length > PERSIST_MAX_TXS) {
   try { if (overrideSeed) localStorage.removeItem(DEMO_KEY); } catch (e) {}
   return;
  }
  const body = txLog.length ? logToPatch(txLog) : "";
  const qs = overrideSeed ? (body ? "fullHistory&" + body : "fullHistory") : body;
  try {
   if (qs) localStorage.setItem(LAST_KEY, qs); else localStorage.removeItem(LAST_KEY);
   if (overrideSeed) localStorage.removeItem(DEMO_KEY); else localStorage.setItem(DEMO_KEY, demoId);
  } catch (e) {}
 }
 // ===== Model helpers =====
 const getAccount = ref => findAccountIn(state.accounts, ref);
 const getRequest = id => state.requests.find(r => r.id === id);
 const accountName = id => { const a = getAccount(id); return a ? accountAddr(a) : String(id || "Account"); };
 function refresh() { state = replay(fullLog()); render(); persist(); }
 // Append slips to the slips file, then rebuild state from it.
 let rawCapture = null;
 function append() { if (rawCapture) { Array.from(arguments).forEach(t => rawCapture.push(Object.assign({}, t))); return 0; } const now = formatHumanTime(nowSec()); Array.from(arguments).forEach(t => txLog.push(Object.assign({ time: now }, t))); refresh(); return txLog.length; }
 // ===== Rendering =====
 const empty = text => '<div class="empty">' + esc(text) + "</div>";
 // ===== Account order + sort mode: replayed from changeAccountOrder slips; new accounts go last =====
 let sortMode = false, sortDrag = null;
 function orderedAccounts() {
  const rankMap = new Map();
  (state.accountOrder || []).forEach((x, i) => rankMap.set(String(x).toLowerCase(), i));
  return state.accounts.map((a, i) => { const k = accountAddr(a).toLowerCase(); return { a, i, r: rankMap.has(k) ? rankMap.get(k) : Infinity }; }).sort((x, y) => x.r === y.r ? x.i - y.i : x.r - y.r).map(x => x.a);
 }
 function displayAccounts() {
  if (state.accounts.length <= maxAccounts) return orderedAccounts();
  const bySize = state.index && state.index.accountsBySize ? state.index.accountsBySize : state.accounts;
  return bySize.slice(0, maxAccounts);
 }
 function commitAccountOrder() {
  const list = sortTiles().map(t => t.dataset.dragId.toLowerCase());
  const cur = orderedAccounts().map(a => accountAddr(a).toLowerCase());
  const shownSet = new Set(list);
  const merged = list.concat(cur.filter(k => !shownSet.has(k)));
  if (merged.length === cur.length && merged.every((x, i) => x === cur[i])) return;
  txLog.push({ time: formatHumanTime(nowSec()), command: "changeAccountOrder", order: merged.join(",") });
  state = replay(fullLog());
  persist();
 }
 let sortClone = null, sortSettleTimer = 0;
 function clearSortClone() { if (sortSettleTimer) { clearTimeout(sortSettleTimer); sortSettleTimer = 0; } if (sortClone) { sortClone.remove(); sortClone = null; } $$(".sort-placeholder").forEach(t => t.classList.remove("sort-placeholder")); }
 function setSortMode(on) { sortMode = !!on; endSortDrag(); clearSortClone(); renderAccounts(); }
 function endSortDrag() { sortDrag = null; }
 const sortTiles = () => $$('#accounts-grid a.picto-box[data-drag-kind="account"]');
 function placeSortClone(d, x, y) { sortClone.style.transform = "translate3d(" + (x - d.ox) + "px," + (y - d.oy) + "px,0) scale(1.06)"; }
 function liftSortTile(d, e) {
  const r = d.el.getBoundingClientRect();
  d.ox = d.x - r.left; d.oy = d.y - r.top;
  sortClone = d.el.cloneNode(true);
  sortClone.classList.add("sort-float");
  sortClone.removeAttribute("href");
  sortClone.style.width = r.width + "px"; sortClone.style.height = r.height + "px";
  sortClone.style.transition = "none";
  document.body.appendChild(sortClone);
  placeSortClone(d, e.clientX, e.clientY);
  requestAnimationFrame(() => { if (sortClone) sortClone.style.transition = ""; });
  d.el.classList.add("sort-placeholder");
 }
 function flipSortMove(grid, el, over) {
  const tiles = sortTiles(), first = tiles.map(t => t.getBoundingClientRect());
  const from = tiles.indexOf(el), to = tiles.indexOf(over);
  grid.insertBefore(el, from < to ? over.nextSibling : over);
  tiles.forEach((t, i) => { if (t === el) return; const last = t.getBoundingClientRect(), dx = first[i].left - last.left, dy = first[i].top - last.top; if (!dx && !dy) return; t.style.transition = "none"; t.style.transform = "translate3d(" + dx + "px," + dy + "px,0)"; });
  grid.offsetHeight;
  requestAnimationFrame(() => tiles.forEach(t => { if (!t.style.transform) return; t.style.transition = "transform 240ms cubic-bezier(0.22, 1, 0.36, 1)"; t.style.transform = "translate3d(0,0,0)"; }));
  setTimeout(() => tiles.forEach(t => { t.style.transition = ""; t.style.transform = ""; }), 280);
 }
 function settleSortTile(d) {
  const el = d.el, clone = sortClone;
  commitAccountOrder();
  updateAccountSizes();
  if (!clone) { el.classList.remove("sort-placeholder"); return; }
  const r = el.getBoundingClientRect();
  clone.style.transform = "translate3d(" + r.left + "px," + r.top + "px,0) scale(1)";
  clone.style.boxShadow = "0 0 0 rgba(0,0,0,0)";
  sortSettleTimer = setTimeout(() => { sortSettleTimer = 0; if (sortClone === clone) { clone.remove(); sortClone = null; } el.classList.remove("sort-placeholder"); }, 210);
 }
 let acctResizeObserved = false;
 function updateAccountSizes() {
  const grid = $("#accounts-grid");
  if (!grid) return;
  const cs = getComputedStyle(grid);
  const min = parseFloat(cs.getPropertyValue("--acct-min")) || 88;
  const gap = parseFloat(cs.getPropertyValue("--acct-gap")) || 5;
  const inner = Math.max(0, grid.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0));
  const kids = Array.from(grid.children), n = kids.length;
  const colsFor = w => Math.max(1, Math.floor((inner + gap) / (w + gap)));
  // Give the accounts about 30% of the window, always enough for at least two full rows.
  const budget = Math.max(120, Math.min(240, Math.round(window.innerHeight * 0.3)));
  const levels = [
   { w: min, h: 44 },
   { w: Math.min(min, inner < 600 ? 58 : 72), h: 40 },
   { w: Math.min(min, 52), h: 36 }
  ];
  const candidates = levels.map((l, i) => {
   const cols = colsFor(l.w);
   const maxRows = Math.max(2, Math.floor((budget - 4 + gap) / (l.h + gap)));
   return { cols, h: l.h, rows: Math.max(2, Math.min(maxRows, Math.ceil(n / cols))), dense: i > 0, capacity: cols * maxRows };
  });
  // Prefer two rows, then three, while the envelopes stay readable. Beyond that, shrink further and cap.
  const chosen = candidates.find(c => n <= c.cols * 2)
   || candidates.find(c => n <= c.cols * 3)
   || candidates.find(c => n <= c.capacity)
   || candidates[candidates.length - 1];
  // Spread fewer tiles across the width so their labels have more room, keeping the same number of rows.
  const actualRows = Math.ceil(n / chosen.cols);
  if (n <= chosen.capacity && actualRows >= 2) chosen.cols = Math.ceil(n / actualRows);
  grid.style.setProperty("--acct-cols", chosen.cols);
  grid.style.setProperty("--acct-h", chosen.h + "px");
  const height = (chosen.rows * chosen.h + (chosen.rows - 1) * gap + 4) + "px";
  grid.style.height = height;
  grid.style.minHeight = height;
  kids.forEach((el, i) => {
   el.classList.remove("picto-sm");
   el.classList.toggle("acct-dense", chosen.dense);
   const hide = n > chosen.capacity && i >= chosen.capacity - 1 && !el.classList.contains("picto-add");
   el.classList.toggle("acct-overflow", hide);
  });
  const add = kids.find(el => el.classList.contains("picto-add"));
  if (add) {
   const hidden = Math.max(0, n - chosen.capacity);
   const label = hidden ? "Create account (a) · " + hidden + " more accounts not shown" : "Create account (a)";
   add.title = label;
   add.setAttribute("aria-label", label);
  }
  if (!acctResizeObserved) {
   acctResizeObserved = true;
   if (window.ResizeObserver) new ResizeObserver(updateAccountSizes).observe(grid);
   window.addEventListener("resize", updateAccountSizes);
  }
 }
 function renderAccounts() {
  const grid = $("#accounts-grid");
  if (!grid) return;
  const slipCounts = (state.index && state.index.slipCounts) || new Map();
  const envelopeMoney = (amount, currency) => { const raw = String(currency || "USD").trim(), c = raw.toUpperCase(), n = Number(amount) || 0; return (isFiat(raw) || isFiat(c)) ? usdCompact.format(n) : formatMoney(Math.round(n), currency).replace(/\.\d+/, "").replace(/,/g, ""); };
  const shownAccts = displayAccounts();
  const boxes = shownAccts.map(a => {
   const addr = accountAddr(a), ico = accountIcon(a);
   const tip = addr + " · " + a.currency;
   const count = slipCounts.get(addr.toLowerCase()) || 0;
   return '<a class="picto-box" href="#account/' + addr + '" title="' + esc(tip) + '" data-icon="' + ico + '" draggable="false" data-drag-kind="account" data-drag-id="' + esc(addr) + '" data-drag-label="' + esc(a.id) + '">' +
    '<span class="picto-id">' + esc(a.id) + '</span>' +
    '<span class="picto-bal-row"><span class="picto-ico">' + svgIcon(ico) + '</span><span class="picto-bal">' + esc(envelopeMoney(a.balance, a.currency)) + '</span><span class="picto-count" title="' + count + ' slips">' + count + '</span></span>' +
    "</a>";
  });
  boxes.push('<a class="picto-box picto-add" href="#new-account" title="Create account (a)" aria-label="Create account"><span class="picto-ico">' + svgIcon("plus") + '</span></a>');
  grid.innerHTML = boxes.join("");
  grid.classList.toggle("sorting", sortMode);
  updateAccountSizes();
  const done = $("#sort-done"); if (done) done.hidden = !sortMode;
  syncLiftedTile();
 }
 function renderSecondary() {
  const el = $("#sec-strip");
  if (!el) return;
  const items = [
   { href: "#reports", icon: "report", label: "Summary" }
  ];
  el.innerHTML = items.map(it =>
   '<a class="picto-mini" href="' + it.href + '" title="' + it.label + '" aria-label="' + it.label + '">' +
   '<span class="mini-ico">' + svgIcon(it.icon) + '</span>' +
   '<span class="mini-lbl">' + it.label + "</span>" +
   (it.badge ? '<span class="mini-badge' + (it.alert ? " alert" : "") + '">' + it.badge + "</span>" : "") + "</a>"
  ).join("");
 }
 const txCurrency = t => { const a = getAccount(t.kind === "transfer" ? t.from : t.to) || getAccount(t.from); return a ? a.currency : "USD"; };
 function txMeta(t) {
  if (t.kind === "send") return { icon: "↗", desc: t.to ? "Sent to " + t.to + (t.note ? " · " + t.note : "") : (t.note || "Removed"), sign: -1 };
  if (t.kind === "transfer") return { icon: "⇄", desc: "Move" + (t.note ? " · " + t.note : ""), sign: 0 };
  if (t.kind === "deposit") return { icon: "↓", desc: t.note || ("Deposit · " + accountName(t.to)), sign: 1 };
  if (t.kind === "borrow") return { icon: "↘", desc: "Borrowed" + (t.to ? " · " + t.to : "") + (t.note ? " · " + t.note : ""), sign: 0 };
  if (t.kind === "lend") return { icon: "↗", desc: "Lent" + (t.to ? " · " + t.to : "") + (t.note ? " · " + t.note : ""), sign: 0 };
  if (t.kind === "bill") return { icon: "◷", desc: "Bill due" + (t.to ? " · " + t.to : "") + (t.note ? " · " + t.note : ""), sign: -1 };
  if (t.kind === "income") return { icon: "◷", desc: "Expected income" + (t.note ? " · " + t.note : " · " + accountName(t.to)), sign: 1 };
  if (t.kind === "request") return { icon: "!", desc: t.note || "Money request", sign: t.received ? 1 : (t.amount ? -1 : 0) };
  if (t.kind === "appraise") return { icon: "•", desc: t.note || ("Appraised · " + accountName(t.to)), sign: 0 };
  return { icon: "•", desc: t.note || t.kind, sign: 1 };
 }
 function timeAgo(ts) {
  const s = (Date.now() - ts) / 1000;
  if (s < -60) {
   const f = -s;
   if (f < 3600) return "in " + Math.ceil(f / 60) + "m";
   if (f < 86400) return "in " + Math.floor(f / 3600) + "h";
   if (f < 7 * 86400) return "in " + Math.max(1, Math.round(f / 86400)) + "d";
   return new Date(ts).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  }
  if (s < 60) return "just now";
  if (s < 3600) return Math.floor(s / 60) + "m ago";
  if (s < 86400) return Math.floor(s / 3600) + "h ago";
  if (s < 604800) return Math.floor(s / 86400) + "d ago";
  return new Date(ts).toLocaleDateString("en-US", { month: "short", day: "numeric" });
 }
 function agoLong(ts) {
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return m + " min ago";
  const h = Math.floor(s / 3600);
  if (h < 24) return h + (h === 1 ? " hour ago" : " hours ago");
  const d = Math.floor(s / 86400);
  if (d < 7) return d + (d === 1 ? " day ago" : " days ago");
  if (d < 30) { const w = Math.floor(d / 7); return w + (w === 1 ? " week ago" : " weeks ago"); }
  if (d < 365) { const mo = Math.floor(d / 30); return mo + " mo ago"; }
  const y = Math.floor(d / 365);
  return y + (y === 1 ? " yr ago" : " yrs ago");
 }
 function dayKey(ts) {
  const d = new Date(ts);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
 }
 // ===== 3D calendar of paper stacks: one tiny paper per slip over the previous 30 days =====
 const SHADE_IN = ["#bbf7d0", "#4ade80", "#16a34a", "#14532d"], SHADE_OUT = ["#fecaca", "#f87171", "#dc2626", "#7f1d1d"];
 const shadeIdx = amt => amt < 50 ? 0 : amt < 250 ? 1 : amt < 1000 ? 2 : 3;
 const txShade = (sign, amt) => sign > 0 ? SHADE_IN[shadeIdx(amt)] : sign < 0 ? SHADE_OUT[shadeIdx(amt)] : "";
 let calPapers = [];
 const CAL_RANGES = ["1mo", "3mo", "12mo"];
 const _nowInit = new Date();
 let calRange = "1mo", calBoardMode = "bowl", calYear = _nowInit.getFullYear(), calMonth = _nowInit.getMonth(), calZoomAnim = "", calSlideDir = 0, calQuery = "";
 const calFilter = { in: true, out: true, neu: true };
 const calFilterNames = { in: "Inslips", out: "Outslips", neu: "Neutral slips" };
 const calFilterLabel = cat => (calFilter[cat] ? "Hide " : "Show ") + calFilterNames[cat];
 function calMonthIdx(y, m) { return y * 12 + m; }
 function calBounds() {
  const now = new Date();
  const maxIdx = calMonthIdx(now.getFullYear(), now.getMonth() + 12);
  let firstIdx = null, firstYear = null;
  if (state && ((state.slips && state.slips.length) || (state.streams && state.streams.length))) {
   let firstTs = state.index && state.index.minTs != null ? state.index.minTs : state.slips[0].ts;
   if (!(state.index && state.index.minTs != null)) { for (let i = 1; i < state.slips.length; i++) if (state.slips[i].ts < firstTs) firstTs = state.slips[i].ts; }
   const d = new Date(firstTs);
   firstIdx = calMonthIdx(d.getFullYear(), d.getMonth());
   firstYear = d.getFullYear();
  }
  return { firstIdx, firstYear, maxIdx, maxYear: Math.floor((maxIdx - 11) / 12) };
 }
 let importView = null, keptImportCal = "", keptImportMap = null, renderedMap = null;
 const calViewKey = () => calRange + "|" + calYear + "|" + calMonth;
 const mapViewKey = () => [calBoardMode, calRange, calYear, calMonth, mapZoom, calQuery, calFilter.in, calFilter.out, calFilter.neu].join("|");
 function clampCal() {
  if (importView) return false;
  if (keptImportCal) {
   if (keptImportCal === calViewKey()) return false;
   keptImportCal = "";
  }
  const b = calBounds();
  let y = calYear, m = calMonth;
  if (calRange === "12mo") {
   if (b.firstYear != null) y = Math.max(b.firstYear, y);
   const hi = b.firstYear != null ? Math.max(b.maxYear, b.firstYear) : b.maxYear;
   y = Math.min(hi, y);
  } else if (calRange === "3mo") {
   let idx = calMonthIdx(y, m);
   if (b.firstIdx != null) idx = Math.max(b.firstIdx + 1, idx);
   const hi = b.firstIdx != null ? Math.max(b.maxIdx - 1, b.firstIdx + 1) : b.maxIdx - 1;
   idx = Math.min(hi, idx);
   y = Math.floor(idx / 12); m = idx % 12;
  } else {
   let idx = calMonthIdx(y, m);
   if (b.firstIdx != null) idx = Math.max(b.firstIdx, idx);
   const hi = b.firstIdx != null ? Math.max(b.maxIdx, b.firstIdx) : b.maxIdx;
   idx = Math.min(hi, idx);
   y = Math.floor(idx / 12); m = idx % 12;
  }
  const changed = y !== calYear || (calRange !== "12mo" && m !== calMonth);
  calYear = y; calMonth = m;
  return changed;
 }
 function setCalRange(next) {
  if (!CAL_RANGES.includes(next) || calRange === next) return;
  keptImportCal = "";
  const prevIdx = CAL_RANGES.indexOf(calRange), nextIdx = CAL_RANGES.indexOf(next);
  calRange = next;
  clampCal();
  calZoomAnim = calBoardMode === "map" ? "" : (nextIdx > prevIdx ? "zoom-out" : "zoom-in");
  calSlideDir = 0;
  renderChart();
 }
 const BOARD_MODES = ["bowl", "calendar", "map"];
 function setCalBoardMode(next) {
  if (!BOARD_MODES.includes(next) || calBoardMode === next) return;
  const prevIdx = BOARD_MODES.indexOf(calBoardMode), nextIdx = BOARD_MODES.indexOf(next);
  if (calBoardMode === "bowl" && next !== "bowl") stopBowlLoop();
  calBoardMode = next;
  calZoomAnim = "";
  calSlideDir = nextIdx > prevIdx ? 1 : -1;
  renderChart();
 }
 function cycleCalRange() {
  setCalRange(CAL_RANGES[(CAL_RANGES.indexOf(calRange) + 1) % CAL_RANGES.length]);
 }
 function stepCal(delta) {
  keptImportCal = "";
  const oldY = calYear, oldM = calMonth;
  if (calRange === "12mo") calYear += delta;
  else {
   const d = new Date(calYear, calMonth + delta, 1);
   calYear = d.getFullYear();
   calMonth = d.getMonth();
  }
  clampCal();
  if (calYear === oldY && calMonth === oldM) return;
  calZoomAnim = "";
  calSlideDir = delta;
  renderChart();
 }
 function toggleCalFilter(cat) {
  if (!(cat in calFilter)) return;
  calFilter[cat] = !calFilter[cat];
  calZoomAnim = "";
  calSlideDir = 0;
  renderChart();
 }
 function setCalQuery(q) {
  calQuery = String(q || "");
  calZoomAnim = "";
  calSlideDir = 0;
  renderChart();
 }
 // "See slips" on an account: close the account modal, filter the current board to that account, and zoom to fit all its slips.
 function showAccountSlips(addr) {
  const q = String(addr || "").trim();
  if (!q) return;
  closeAndClear();
  keptImportCal = "";
  keptImportMap = null;
  calQuery = q;
  const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = state.slips.filter(t => { const m = txMeta(t); return calFilter[slipCategory(m.sign)] && slipMatchesQuery(t, m, tokens); });
  if (hits.length) {
   let lo = hits[0].ts, hi = hits[0].ts;
   hits.forEach(t => { if (t.ts < lo) lo = t.ts; if (t.ts > hi) hi = t.ts; });
   const a = new Date(lo), b = new Date(hi);
   const span = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
   if (span <= 0) { calRange = "1mo"; calYear = a.getFullYear(); calMonth = a.getMonth(); }
   else if (span <= 2) { const c = new Date(a.getFullYear(), a.getMonth() + 1, 1); calRange = "3mo"; calYear = c.getFullYear(); calMonth = c.getMonth(); }
   else {
    calRange = "12mo";
    const perYear = {};
    hits.forEach(t => { const y = new Date(t.ts).getFullYear(); perYear[y] = (perYear[y] || 0) + 1; });
    let best = b.getFullYear();
    Object.keys(perYear).forEach(y => { if (perYear[y] > (perYear[best] || 0)) best = Number(y); });
    calYear = best;
   }
  } else calRange = "1mo";
  calZoomAnim = "";
  calSlideDir = 0;
  const inp = $("#cal-search");
  if (inp) inp.value = calQuery;
  renderChart();
 }
 function slipCategory(sign) { return sign > 0 ? "in" : sign < 0 ? "out" : "neu"; }
 function slipMatchesQuery(t, m, tokens) {
  if (!tokens.length) return true;
  const cur = txCurrency(t), amt = Math.abs(Number(t.amount) || 0);
  const hay = [m.desc, t.note, t.from, t.to, t.account, t.kind, t.tags ? slipTagList(t.tags).join(" ") : "", amt ? String(amt) : "", amt ? formatMoney(amt, cur) : "", formatHumanTime(t.ts), new Date(t.ts).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })].join(" ").toLowerCase();
  return tokens.every(tok => hay.includes(tok));
 }
 function ensureCalShell(wrap) {
  let bar = $("#cal-bar-slot", wrap), scene = $("#cal-scene-slot", wrap);
  if (!bar || !scene) {
   const pills = CAL_RANGES.map(r => '<button type="button" class="' + (calRange === r ? "on" : "") + '" data-action="cal-range" data-range="' + r + '" aria-pressed="' + (calRange === r) + '">' + r + "</button>").join("");
   const viewBtn = (mode, icon, label) => '<button type="button" class="' + (calBoardMode === mode ? "on" : "") + '" data-action="cal-board-mode" data-mode="' + mode + '" aria-pressed="' + (calBoardMode === mode) + '" title="' + label + '" aria-label="' + label + '">' + svgIcon(icon) + "</button>";
   const boardToggle = '<div class="range-pills cal-view-pills" role="group" aria-label="Board view">' + viewBtn("bowl", "bowl", "Glass bowl") + viewBtn("calendar", "calendar", "Calendar board") + viewBtn("map", "map", "Map board") + "</div>";
   const fltBtn = (cat, cls) => { const label = calFilterLabel(cat); return '<button type="button" class="cal-flt ' + cls + (calFilter[cat] ? " on" : " off") + '" data-action="cal-filter" data-filter="' + cat + '" aria-pressed="' + calFilter[cat] + '" title="' + label + '" aria-label="' + label + '"><span class="flt-slip"></span></button>'; };
   const searchHtml = '<div class="cal-search-wrap"><svg class="cal-search-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="7" cy="7" r="4.8"/><path d="M10.8 10.8L14 14"/></svg><input id="cal-search" type="search" placeholder="Search…" autocomplete="off" spellcheck="false" aria-label="Search slips" value="' + esc(calQuery) + '"><button type="button" id="cal-search-clear" class="cal-search-clear' + (calQuery ? " show" : "") + '" data-action="cal-search-clear" aria-label="Clear search" title="Clear">×</button></div>';
   wrap.innerHTML = '<div id="cal-bar-slot"><div class="cal-bar"><div class="cal-bar-right">' + searchHtml + '<div class="cal-filters" role="group" aria-label="Filter slips">' + fltBtn("in", "flt-in") + fltBtn("out", "flt-out") + fltBtn("neu", "flt-neu") + '</div><div class="range-pills" role="group" aria-label="Calendar range">' + pills + '</div>' + boardToggle + '</div></div></div><div id="cal-scene-slot"></div>';
   const inp = $("#cal-search", wrap);
   if (inp) inp.addEventListener("input", () => setCalQuery(inp.value));
   bar = $("#cal-bar-slot", wrap);
   scene = $("#cal-scene-slot", wrap);
  }
  return { bar, scene };
 }
 function updateCalBar(wrap) {
  $$('[data-action="cal-range"]', wrap).forEach(b => { const on = b.getAttribute("data-range") === calRange; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
  $$('[data-action="cal-board-mode"]', wrap).forEach(b => { const on = b.getAttribute("data-mode") === calBoardMode; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
  $$('[data-action="cal-filter"]', wrap).forEach(b => { const cat = b.getAttribute("data-filter"), on = !!calFilter[cat], label = calFilterLabel(cat); b.classList.toggle("on", on); b.classList.toggle("off", !on); b.setAttribute("aria-pressed", String(on)); b.setAttribute("title", label); b.setAttribute("aria-label", label); });
  const clr = $("#cal-search-clear", wrap);
  if (clr) clr.classList.toggle("show", calQuery.length > 0);
  const inp = $("#cal-search", wrap);
  if (inp && document.activeElement !== inp && inp.value !== calQuery) inp.value = calQuery;
 }
 function mountCalScene(scene, html) {
  const dir = calSlideDir;
  calSlideDir = 0;
  calZoomAnim = "";
  if (!dir) { scene.innerHTML = html; return; }
  const prev = scene.querySelector(".cal-scene:not(.cal-ghost)");
  let ghost = null;
  if (prev) {
   ghost = prev.cloneNode(true);
   ghost.classList.remove("zoom-in", "zoom-out", "cal-in-left", "cal-in-right");
   ghost.classList.add("cal-ghost", dir < 0 ? "cal-out-right" : "cal-out-left");
   ghost.setAttribute("aria-hidden", "true");
  }
  scene.innerHTML = html;
  const next = scene.querySelector(".cal-scene");
  if (next) next.classList.add(dir < 0 ? "cal-in-left" : "cal-in-right");
  if (ghost) {
   scene.appendChild(ghost);
   setTimeout(() => { if (ghost.parentNode) ghost.remove(); }, 410);
  }
 }
 // Choose how many slips each pile draws. Piles arrive largest-slip first; slips within each pile are largest first.
 // Over maxSlips, scale every pile by one factor so the total fits, keeping at least one slip per pile when possible.
 function trimPiles(piles, total) {
  const want = piles.map(p => maxSlipsPerDay != null ? Math.min(p.length, maxSlipsPerDay) : p.length);
  let sum = 0;
  for (let i = 0; i < want.length; i++) sum += want[i];
  let alloc = want;
  if (sum > maxSlips) {
   if (piles.length >= maxSlips) alloc = piles.map((p, i) => i < maxSlips ? 1 : 0);
   else {
    const scaled = (n, f) => Math.min(n, Math.max(1, n * f));
    let lo = 0, hi = 1;
    for (let k = 0; k < 40; k++) {
     const mid = (lo + hi) / 2;
     let drawn = 0;
     for (let i = 0; i < want.length; i++) drawn += scaled(want[i], mid);
     if (drawn <= maxSlips) lo = mid; else hi = mid;
    }
    let used = 0;
    const frac = [];
    alloc = want.map((n, i) => {
     const exact = scaled(n, lo), whole = Math.floor(exact);
     used += whole;
     frac.push({ i, f: exact - whole });
     return whole;
    });
    frac.sort((a, b) => b.f - a.f || a.i - b.i);
    for (let j = 0; used < maxSlips && j < frac.length; j++) {
     const i = frac[j].i;
     if (alloc[i] < want[i]) { alloc[i]++; used++; }
    }
   }
  }
  piles.forEach((p, i) => { if (p.length > alloc[i]) p.length = alloc[i]; });
 }
 function collectCalSlips(winStart, winEnd) {
  const byDay = {};
  const tokens = calQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const startMs = new Date(winStart.getFullYear(), winStart.getMonth(), winStart.getDate(), 0, 0, 0, 0).getTime();
  const endMs = new Date(winEnd.getFullYear(), winEnd.getMonth(), winEnd.getDate(), 23, 59, 59, 999).getTime();
  const indexed = (state.index && state.index.slipsBySize) || state.slips.map((t, idx) => ({ t, idx, amt: Math.abs(Number(t.amount) || 0) }));
  const kept = [];
  const dayTotals = {}; // real matching slips per day (after filters/search, before caps), shown on the white badge
  const piles = new Map();
  let inTotal = 0, outTotal = 0, count = 0;
  for (let i = 0; i < indexed.length; i++) {
   const o = indexed[i];
   if (o.t.ts < startMs || o.t.ts > endMs) continue;
   const m = txMeta(o.t), amt = o.amt, cat = slipCategory(m.sign);
   if (!calFilter[cat]) continue;
   if (tokens.length && !slipMatchesQuery(o.t, m, tokens)) continue;
   if (cat === "in") inTotal = round2(inTotal + amt);
   else if (cat === "out") outTotal = round2(outTotal + amt);
   count++;
   const dk = dayKey(o.t.ts);
   dayTotals[dk] = (dayTotals[dk] || 0) + 1;
   if (!piles.has(dk)) piles.set(dk, []);
   piles.get(dk).push({ t: o.t, idx: o.idx, sign: m.sign, amt, desc: m.desc });
  }
  if (state.streams && state.streams.length) {
   const spanDays = Math.max(1, Math.round((endMs - startMs) / 86400000));
   const perDaySample = spanDays > 120 ? 3 : spanDays > 45 ? 5 : 8;
   for (let si = 0; si < state.streams.length; si++) {
    const st = state.streams[si];
    const ovA = Math.max(startMs, st.startMs), ovB = Math.min(endMs, st.endMs);
    if (ovB < ovA) continue;
    const d0 = new Date(ovA); d0.setHours(0, 0, 0, 0);
    for (let dMs = d0.getTime(); dMs <= ovB; dMs += 86400000) {
     const dc = st.dayCount(dMs);
     if (dc <= 0) continue;
     const dk = dayKey(dMs);
     const tot = st.totalsInRange(dMs, Math.min(ovB, dMs + 86399999), calFilter);
     if (tot.count <= 0) continue;
     const samples = [];
     const tries = Math.min(dc, tokens.length ? perDaySample * 6 : perDaySample * 2);
     for (let k = 0; k < tries && samples.length < perDaySample; k++) {
      const ord = Math.floor((k / Math.max(1, tries)) * dc);
      const sl = st.slipAt(dMs, ord);
      const m = txMeta(sl), cat = slipCategory(m.sign);
      if (!calFilter[cat]) continue;
      if (tokens.length && !slipMatchesQuery(sl, m, tokens)) continue;
      samples.push({ t: sl, idx: sl.id, sign: m.sign, amt: Math.abs(Number(sl.amount) || 0), desc: m.desc });
     }
     if (tokens.length && !samples.length) continue;
     const addCount = tokens.length ? Math.max(samples.length, Math.round(tot.count * (samples.length / Math.max(1, tries)))) : tot.count;
     dayTotals[dk] = (dayTotals[dk] || 0) + addCount;
     count += addCount;
     inTotal = round2(inTotal + tot.inTotal);
     outTotal = round2(outTotal + tot.outTotal);
     if (!piles.has(dk)) piles.set(dk, []);
     const arr = piles.get(dk);
     samples.forEach(x => arr.push(x));
    }
   }
  }
  const pileList = Array.from(piles.values());
  trimPiles(pileList, count);
  pileList.forEach(p => { for (let i = 0; i < p.length; i++) kept.push(p[i]); });
  kept.sort((a, b) => (a.t.ts - b.t.ts) || (b.idx - a.idx));
  for (let i = 0; i < kept.length; i++) {
   const e = kept[i];
   const k = dayKey(e.t.ts);
   (byDay[k] = byDay[k] || []).push(e);
  }
  return { byDay, dayTotals, inTotal, outTotal, count, shown: kept.length };
 }
 // Real handwritten info printed on the top slip of each calendar stack.
 const acctShort = a => { const acc = getAccount(a); return acc ? acc.id : String(a || ""); };
 function paperWho(t) {
  if (t.kind === "transfer") return acctShort(t.from) + " → " + acctShort(t.to);
  if (t.note) return String(t.note);
  if (t.kind === "request") return t.name || "Money request";
  if (t.kind === "deposit" || t.kind === "income") return t.account ? String(t.account) : "";
  return t.to || t.from || "";
 }
 function paperAmtText(e, short) {
  if (!e.amt) return "";
  const sign = e.sign > 0 ? "+" : e.sign < 0 ? "−" : "";
  const cur = txCurrency(e.t);
  if (short && isFiat(cur) && e.amt >= 1000) return sign + "$" + (e.amt >= 10000 ? Math.round(e.amt / 1000) : (Math.round(e.amt / 100) / 10)) + "k";
  if (short && isFiat(cur)) return sign + "$" + Math.round(e.amt).toLocaleString("en-US");
  return sign + formatMoney(e.amt, cur);
 }
 function paperInkHtml(e) {
  return '<span class="paper-ink" aria-hidden="true"><span class="paper-amt"><span class="amt-full">' + esc(paperAmtText(e, false)) + '</span><span class="amt-short">' + esc(paperAmtText(e, true)) + '</span></span><span class="paper-who">' + esc(paperWho(e.t)) + "</span></span>";
 }
 // Same white count label as the map markers; like the map, it is shown for single-slip stacks too, and counts the slips drawn in the stack.
 const stackCountHtml = (shown, total) => '<span class="map-count" aria-hidden="true" style="--top:' + (shown - 1) + '">' + formatBadgeCount(total) + "</span>";
 function slipFileBtnHtml(idx) {
  return '<button type="button" class="slip-file-btn" data-file-slip="' + idx + '" title="Open slip in slips file" aria-label="Open slip in slips file">' + svgIcon("pencil") + "</button>";
 }
 // Stack order per day: white transfer slips on the bottom, red outflow slips in the middle, green inflow slips on top.
 const stackRank = e => e.sign > 0 ? 2 : e.sign < 0 ? 1 : 0;
 function renderPaperButtons(dayList) {
  const list = dayList.slice().sort((a, b) => stackRank(a) - stackRank(b));
  return list.map((e, i) => {
   const pi = calPapers.push(e) - 1, rot = ((hashStr(e.t.id + "|" + e.idx) % 61) / 10 - 3).toFixed(1);
   const shade = txShade(e.sign, e.amt);
   const top = i === list.length - 1;
   return '<button type="button" class="paper' + (top ? " paper-top" : "") + (e.sign === 0 ? " neutral" : "") + (e.sign !== 0 && shadeIdx(e.amt) === 3 ? " dark-paper" : "") + (e.t.kind === "bill" || e.t.kind === "income" ? " expected" : "") + '" data-paper="' + pi + '" style="--i:' + i + ";--n:" + list.length + ";--r:" + rot + "deg" + (shade ? ";background:" + shade : "") + '" aria-label="' + esc(e.desc) + '">' + paperInkHtml(e) + "</button>";
  }).join("");
 }
 const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
 // Wooden "Today" peg: sits in today's socket; drag it to any day (session only), double-click snaps it back.
 let todayPegKey = null, pegSnapAnim = false, pegDrag = null, pegSuppressClick = false;
 function realTodayKey() { const t = new Date(); t.setHours(0, 0, 0, 0); return dayKey(t.getTime()); }
 function pegKey() { return todayPegKey || realTodayKey(); }
 function pegMoved() { return !!todayPegKey && todayPegKey !== realTodayKey(); }
 function pegHtml(k, mini) {
  if (k !== pegKey()) return "";
  const moved = pegMoved();
  const tip = mini ? "Today" : moved ? "Today clover (moved) — double-click to snap back to today" : "Today — drag the clover to another day";
  return '<span class="today-socket" aria-hidden="true"></span><span class="today-peg' + (mini ? " mini" : "") + (moved ? " moved" : "") + '"' + (mini ? "" : ' tabindex="0" role="button"') + ' title="' + tip + '" aria-label="' + tip + '"><span class="peg-body"><svg class="peg-clover" viewBox="-15 -15.5 30 31" aria-hidden="true"><defs><radialGradient id="clvGrad" cx="38%" cy="30%" r="75%"><stop offset="0" stop-color="#6ee7a0"/><stop offset=".45" stop-color="#22c55e"/><stop offset="1" stop-color="#0f7a37"/></radialGradient></defs><g transform="translate(.6 1.4)" fill="#053d1a" stroke="#042f14" stroke-width=".8" stroke-linejoin="round"><path d="M0 0 C-1.5 -3.2 -8.6 -4.4 -8.4 -9.4 C-8.2 -13.2 -2.9 -14.4 0 -10.2 C2.9 -14.4 8.2 -13.2 8.4 -9.4 C8.6 -4.4 1.5 -3.2 0 0 Z" transform="rotate(0)"/><path d="M0 0 C-1.5 -3.2 -8.6 -4.4 -8.4 -9.4 C-8.2 -13.2 -2.9 -14.4 0 -10.2 C2.9 -14.4 8.2 -13.2 8.4 -9.4 C8.6 -4.4 1.5 -3.2 0 0 Z" transform="rotate(90)"/><path d="M0 0 C-1.5 -3.2 -8.6 -4.4 -8.4 -9.4 C-8.2 -13.2 -2.9 -14.4 0 -10.2 C2.9 -14.4 8.2 -13.2 8.4 -9.4 C8.6 -4.4 1.5 -3.2 0 0 Z" transform="rotate(180)"/><path d="M0 0 C-1.5 -3.2 -8.6 -4.4 -8.4 -9.4 C-8.2 -13.2 -2.9 -14.4 0 -10.2 C2.9 -14.4 8.2 -13.2 8.4 -9.4 C8.6 -4.4 1.5 -3.2 0 0 Z" transform="rotate(270)"/></g><g fill="url(#clvGrad)" stroke="#064e23" stroke-width=".9" stroke-linejoin="round"><path d="M0 0 C-1.5 -3.2 -8.6 -4.4 -8.4 -9.4 C-8.2 -13.2 -2.9 -14.4 0 -10.2 C2.9 -14.4 8.2 -13.2 8.4 -9.4 C8.6 -4.4 1.5 -3.2 0 0 Z" transform="rotate(0)"/><path d="M0 0 C-1.5 -3.2 -8.6 -4.4 -8.4 -9.4 C-8.2 -13.2 -2.9 -14.4 0 -10.2 C2.9 -14.4 8.2 -13.2 8.4 -9.4 C8.6 -4.4 1.5 -3.2 0 0 Z" transform="rotate(90)"/><path d="M0 0 C-1.5 -3.2 -8.6 -4.4 -8.4 -9.4 C-8.2 -13.2 -2.9 -14.4 0 -10.2 C2.9 -14.4 8.2 -13.2 8.4 -9.4 C8.6 -4.4 1.5 -3.2 0 0 Z" transform="rotate(180)"/><path d="M0 0 C-1.5 -3.2 -8.6 -4.4 -8.4 -9.4 C-8.2 -13.2 -2.9 -14.4 0 -10.2 C2.9 -14.4 8.2 -13.2 8.4 -9.4 C8.6 -4.4 1.5 -3.2 0 0 Z" transform="rotate(270)"/></g><g fill="none" stroke="rgba(240,253,244,.6)" stroke-width=".9" stroke-linecap="round"><path class="clv-vein" d="M0 -2.6 L0 -8.6" transform="rotate(0)"/><path class="clv-vein" d="M0 -2.6 L0 -8.6" transform="rotate(90)"/><path class="clv-vein" d="M0 -2.6 L0 -8.6" transform="rotate(180)"/><path class="clv-vein" d="M0 -2.6 L0 -8.6" transform="rotate(270)"/></g><circle r="1.7" fill="#fde047" stroke="#a16207" stroke-width=".5"/></svg></span><span class="peg-pin" aria-hidden="true"></span></span>';
 }
 function pegCellClass(k) { return k === pegKey() ? " peg-at" + (pegSnapAnim ? " peg-snap" : "") : ""; }
 function pegCellAt(x, y) {
  const el = document.elementFromPoint(x, y);
  const day = el && el.closest && el.closest(".cal-day[data-day]");
  return day && !day.closest(".cal-ghost") ? day : null;
 }
 function clearPegDrop() { $$(".cal-day.peg-drop").forEach(n => n.classList.remove("peg-drop")); }
 function rerenderPeg(snap) {
  pegSnapAnim = !!snap;
  calZoomAnim = "";
  calSlideDir = 0;
  renderChart();
  pegSnapAnim = false;
 }
 document.addEventListener("pointerdown", e => {
  pegSuppressClick = false;
  if (e.button && e.button !== 0) return;
  const peg = e.target.closest && e.target.closest(".today-peg:not(.mini):not(.dragging)");
  if (!peg || peg.closest(".cal-ghost") || calRange === "12mo") return;
  pegDrag = { peg, x0: e.clientX, y0: e.clientY, pid: e.pointerId, active: false, clone: null };
  try { peg.setPointerCapture(e.pointerId); } catch (err) {}
  e.preventDefault();
 });
 document.addEventListener("pointermove", e => {
  const d = pegDrag;
  if (!d || e.pointerId !== d.pid) return;
  if (!d.active) {
   if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 4) return;
   d.active = true;
   pegSuppressClick = true;
   const r = d.peg.getBoundingClientRect();
   d.dx = d.x0 - r.left; d.dy = d.y0 - r.top;
   d.clone = d.peg.cloneNode(true);
   d.clone.classList.add("dragging");
   d.clone.removeAttribute("tabindex");
   d.clone.style.width = r.width + "px";
   d.clone.style.height = r.height + "px";
   document.body.appendChild(d.clone);
   d.peg.classList.add("peg-lifted");
  }
  d.clone.style.left = (e.clientX - d.dx) + "px";
  d.clone.style.top = (e.clientY - d.dy) + "px";
  clearPegDrop();
  const day = pegCellAt(e.clientX, e.clientY);
  if (day) day.classList.add("peg-drop");
  e.preventDefault();
 });
 function endPegDrag(e, cancel) {
  const d = pegDrag;
  if (!d || (e && e.pointerId !== undefined && e.pointerId !== d.pid)) return;
  pegDrag = null;
  clearPegDrop();
  if (d.clone && d.clone.parentNode) d.clone.remove();
  d.peg.classList.remove("peg-lifted");
  if (!d.active) return;
  setTimeout(() => { pegSuppressClick = false; }, 0);
  if (cancel || !e) return;
  const day = pegCellAt(e.clientX, e.clientY);
  if (day && day.dataset.day && day.dataset.day !== pegKey()) { todayPegKey = day.dataset.day; rerenderPeg(false); }
 }
 document.addEventListener("pointerup", e => endPegDrag(e, false));
 document.addEventListener("pointercancel", e => endPegDrag(e, true));
 document.addEventListener("click", e => {
  if (pegSuppressClick && e.target.closest && e.target.closest(".today-peg, .cal-day")) { e.preventDefault(); e.stopPropagation(); }
 }, true);
 document.addEventListener("dblclick", e => {
  const peg = e.target.closest && e.target.closest(".today-peg");
  if (!peg) return;
  e.preventDefault();
  if (!pegMoved()) return;
  todayPegKey = null;
  rerenderPeg(true);
 });
 // ===== paper world map board: offline geography from geo.scroll, slips stacked by place =====
 const MAP_ZOOM_LEVELS = ["world", "country", "state", "city"];
 const MAP_ASPECT = 360 / 145;
 let geoCache = null;
 let mapZoom = "world"; // restored from the URL on load (see view URL state)
 function setMapZoom(next) {
  if (!MAP_ZOOM_LEVELS.includes(next) || mapZoom === next) return;
  mapZoom = next;
  renderChart();
 }
 const normGeoKey = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
 function loadGeo() {
  if (geoCache) return geoCache;
  const out = { land: "", borders: "", places: [], states: {}, countries: {}, fallback: null };
  const el = $("#geo");
  let cur = null, curKind = "";
  const flush = () => {
   if (!cur) return;
   if (curKind === "place") {
    if (Number.isFinite(cur.lat) && Number.isFinite(cur.lon)) {
     cur.keys = cur.keys.filter(Boolean);
     const own = normGeoKey(cur.name);
     if (own && !cur.keys.includes(own)) cur.keys.unshift(own);
     if (cur.keys.length) out.places.push(cur);
    }
   } else if (curKind === "state" || curKind === "country") {
    if ([cur.west, cur.south, cur.east, cur.north].every(Number.isFinite)) {
     if (curKind === "state") out.states[cur.code] = cur;
     else out.countries[cur.code] = cur;
    }
   }
   cur = null; curKind = "";
  };
  String((el && el.textContent) || "").split(/\r?\n/).forEach(raw => {
   const line = raw.trim();
   if (!line || line.startsWith("//")) return;
   const sp = line.indexOf(" ");
   const key = sp < 0 ? line : line.slice(0, sp);
   const val = sp < 0 ? "" : line.slice(sp + 1).trim();
   if (key === "landPath") out.land = val;
   else if (key === "borderPath") out.borders = val;
   else if (key === "place") { flush(); cur = { name: val, lat: NaN, lon: NaN, keys: [] }; curKind = "place"; }
   else if (key === "state" || key === "country") { flush(); cur = { code: val.toUpperCase(), name: "", west: NaN, south: NaN, east: NaN, north: NaN }; curKind = key; }
   else if (cur && curKind === "place") {
    if (key === "lat") cur.lat = Number(val);
    else if (key === "lon") cur.lon = Number(val);
    else if (key === "keys") cur.keys = val.split(",").map(normGeoKey).filter(Boolean);
   } else if (cur) {
    if (key === "name") cur.name = val;
    else if (key === "west" || key === "south" || key === "east" || key === "north") cur[key] = Number(val);
   }
  });
  flush();
  out.fallback = out.places.find(p => p.name === "Honolulu") || out.places[0] || { name: "Unknown", lat: 0, lon: 0, keys: [] };
  geoCache = out;
  return out;
 }
 function mapFitView(west, east, south, north) {
  const cx = (west + east) / 2 + 180, cy = 92 - (south + north) / 2;
  let w = Math.max(0.2, east - west) * 1.12, h = Math.max(0.2, north - south) * 1.12;
  if (w / h < MAP_ASPECT) w = h * MAP_ASPECT; else h = w / MAP_ASPECT;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
 }
 function mapView(geo, cityPlace) {
  const country = geo.countries.US;
  if (mapZoom === "city" && cityPlace) {
   const w = 1.5, h = w / MAP_ASPECT;
   return { x: cityPlace.lon + 180 - w / 2, y: 92 - cityPlace.lat - h / 2, w, h };
  }
  if (mapZoom === "state" || mapZoom === "city") {
   const code = String((state.settings && state.settings.state) || "HI").toUpperCase();
   const s = geo.states[code];
   if (s) return mapFitView(s.west, s.east, s.south, s.north);
  }
  if ((mapZoom === "country" || mapZoom === "state" || mapZoom === "city") && country) return mapFitView(country.west, country.east, country.south, country.north);
  return { x: 0, y: 12, w: 360, h: 145 };
 }
 function mapGraticule(view) {
  const lonStep = view.w <= 2 ? 0.25 : view.w <= 6 ? 0.5 : view.w <= 20 ? 1 : view.w <= 50 ? 2 : view.w <= 90 ? 5 : view.w <= 180 ? 10 : view.w <= 260 ? 20 : 30;
  const latStep = view.h <= 1 ? 0.1 : view.h <= 3 ? 0.25 : view.h <= 8 ? 0.5 : view.h <= 16 ? 2 : view.h <= 32 ? 5 : view.h <= 70 ? 10 : view.h <= 110 ? 15 : 20;
  const x0 = view.x, x1 = view.x + view.w, y0 = view.y, y1 = view.y + view.h;
  let html = "";
  for (let lon = Math.ceil((x0 - 180) / lonStep) * lonStep; lon <= x1 - 180; lon += lonStep) {
   const x = lon + 180;
   html += '<path d="M' + x.toFixed(2) + " " + y0.toFixed(2) + "V" + y1.toFixed(2) + '"/>';
  }
  for (let lat = Math.ceil((92 - y1) / latStep) * latStep; lat <= 92 - y0; lat += latStep) {
   const y = 92 - lat;
   html += '<path d="M' + x0.toFixed(2) + " " + y.toFixed(2) + "H" + x1.toFixed(2) + '"' + (lat === 0 ? ' class="map-equator"' : "") + "/>";
  }
  return html;
 }
 function findSlipPlace(t, geo) {
  const hay = " " + normGeoKey([t.to, t.note, t.from, t.account, t.kind].join(" ")) + " ";
  let best = null, bestScore = -1;
  geo.places.forEach(p => {
   p.keys.forEach(k => {
    if (!k) return;
    const idx = hay.indexOf(" " + k + " ");
    if (idx < 0) return;
    const score = k.length * 10000 + idx;
    if (score > bestScore) { bestScore = score; best = p; }
   });
  });
  return best || geo.fallback;
 }
 function mapMarkerLayout(groups, mapW, view) {
  const mapH = mapW * view.h / view.w;
  const gapX = 26 / mapW * 100, gapY = 32 / mapH * 100;
  const padX = 2.2, padTop = Math.min(22, 42 / mapH * 100 + 1), padBottom = 12;
  const offsets = [];
  for (let dx = -7; dx <= 7; dx++) for (let dy = -9; dy <= 9; dy++) if (dx || dy) offsets.push({ dx, dy, d: dx * dx + dy * dy + Math.abs(dx) * .15 });
  offsets.sort((a, b) => a.d - b.d);
  const markers = groups.map(g => {
   const tx = ((g.place.lon + 180) - view.x) / view.w * 100;
   const ty = ((92 - g.place.lat) - view.y) / view.h * 100;
   return { place: g.place, items: g.items, total: g.total, tx, ty, x: tx, y: ty };
  }).sort((a, b) => b.items.length - a.items.length || a.place.name.localeCompare(b.place.name));
  const placed = [];
  const occupied = (x, y) => placed.some(o => Math.abs(o.x - x) < gapX * .96 && Math.abs(o.y - y) < gapY * .96);
  const fits = (x, y) => {
   if (x < padX || x > 100 - padX || y < padTop || y > 100 - padBottom) return false;
   return !occupied(x, y);
  };
  markers.forEach(m => {
   const baseX = Math.max(padX, Math.min(100 - padX, m.tx));
   const baseY = Math.max(padTop, Math.min(100 - padBottom, m.ty));
   let chosen = null;
   if (!occupied(baseX, baseY)) chosen = { x: baseX, y: baseY };
   if (!chosen) {
    for (const o of offsets) {
     const x = baseX + o.dx * gapX, y = baseY + o.dy * gapY;
     if (fits(x, y)) { chosen = { x, y }; break; }
    }
   }
   if (!chosen) chosen = { x: baseX, y: baseY };
   m.x = chosen.x; m.y = chosen.y;
   placed.push(m);
  });
  return markers;
 }
 function renderMapChart(wrap, scene) {
  const geo = loadGeo();
  const tokens = calQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const win = calVisibleWindow(), winStart = win[0], winEnd = win[1];
  const groups = new Map();
  const startMs = winStart.getTime(), endMs = winEnd.getTime();
  const indexed = (state.index && state.index.slipsBySize) || state.slips.map((t, idx) => ({ t, idx, amt: Math.abs(Number(t.amount) || 0) }));
  for (let i = 0; i < indexed.length; i++) {
   const o = indexed[i], t = o.t, idx = o.idx;
   if (t.ts < startMs || t.ts > endMs) continue;
   const m = txMeta(t), amt = o.amt, cat = slipCategory(m.sign);
   if (!calFilter[cat] || (tokens.length && !slipMatchesQuery(t, m, tokens))) continue;
   const place = findSlipPlace(t, geo);
   const key = place.name;
   if (!groups.has(key)) groups.set(key, { place, items: [], total: 0 });
   const g = groups.get(key);
   g.total++; // real matching slips at this place, shown on the badge
   g.items.push({ t, idx, sign: m.sign, amt, desc: m.desc });
  }
  if (state.streams && state.streams.length) {
   const totalHubW = STREAM_HUBS.reduce((n, h) => n + h.weight, 0);
   for (let si = 0; si < state.streams.length; si++) {
    const st = state.streams[si];
    const tot = st.totalsInRange(startMs, endMs, calFilter);
    if (tot.count <= 0) continue;
    const refDay = new Date(Math.min(endMs, Math.max(startMs, st.startMs))); refDay.setHours(0, 0, 0, 0);
    const refMs = refDay.getTime();
    STREAM_HUBS.forEach((hub, hi) => {
     const hubCount = Math.max(1, Math.round(tot.count * (hub.weight / totalHubW)));
     const place = findSlipPlace({ note: hub.name }, geo);
     const key = place.name;
     if (!groups.has(key)) groups.set(key, { place, items: [], total: 0 });
     const g = groups.get(key);
     let added = 0;
     for (let k = 0; k < 12 && added < 5; k++) {
      const sl = st.slipAt(refMs, hi * 97 + k * 13);
      const m = txMeta(sl), cat = slipCategory(m.sign);
      if (!calFilter[cat]) continue;
      if (tokens.length && !slipMatchesQuery(sl, m, tokens)) continue;
      g.items.push({ t: sl, idx: sl.id, sign: m.sign, amt: Math.abs(Number(sl.amount) || 0), desc: m.desc });
      added++;
     }
     if (!tokens.length || added > 0) g.total += tokens.length ? added : hubCount;
    });
   }
  }
  const mapGroups = Array.from(groups.values());
  trimPiles(mapGroups.map(g => g.items), mapGroups.reduce((n, g) => n + g.total, 0)); // same scaling per place as calendar days
  const list = mapGroups.filter(g => g.items.length);
  list.forEach(g => g.items.sort((a, b) => (a.t.ts - b.t.ts) || (a.idx - b.idx)));
  const cityGroup = list.reduce((best, g) => !best || g.items.length > best.items.length ? g : best, null);
  let view = mapView(geo, cityGroup && cityGroup.place);
  const mapKey = mapViewKey();
  if (keptImportMap) {
   if (keptImportMap.key === mapKey) view = keptImportMap.view;
   else keptImportMap = null;
  }
  renderedMap = { key: mapKey, view: view };
  const visibleList = mapZoom === "world" ? list : list.filter(g => {
   const px = g.place.lon + 180, py = 92 - g.place.lat;
   return px >= view.x && px <= view.x + view.w && py >= view.y && py <= view.y + view.h;
  });
  const mapW = Math.max(720, (wrap.clientWidth || scene.clientWidth || 1000) - 34);
  const markers = mapMarkerLayout(visibleList, mapW, view);
  calPapers = [];
  const markerHtml = markers.map(({ place, items, x, y, total }) => {
   const shown = items.slice(-5).sort((a, b) => stackRank(a) - stackRank(b));
   const papers = shown.map((e, i) => {
    const pi = calPapers.push(e) - 1, rot = ((hashStr(e.t.id + "|" + e.idx) % 61) / 10 - 3).toFixed(1);
    const shade = txShade(e.sign, e.amt), top = i === shown.length - 1;
    const label = place.name + " · " + paperAmtText(e, false) + " · " + paperWho(e.t);
    return '<button type="button" class="paper' + (top ? " paper-top" : "") + (e.sign === 0 ? " neutral" : "") + (e.sign !== 0 && shadeIdx(e.amt) === 3 ? " dark-paper" : "") + (e.t.kind === "bill" || e.t.kind === "income" ? " expected" : "") + '" data-paper="' + pi + '" style="--i:' + i + ";--n:" + shown.length + ";--r:" + rot + "deg" + (shade ? ";background:" + shade : "") + '" aria-label="' + esc(label) + '">' + paperInkHtml(e) + "</button>";
   }).join("");
   const realCount = total != null ? total : items.length;
   const placeLabel = place.name + " · " + realCount + " slip" + (realCount === 1 ? "" : "s");
   return '<div class="map-marker" style="left:' + x.toFixed(2) + "%;top:" + y.toFixed(2) + '%" data-place="' + esc(place.name) + '" title="' + esc(placeLabel) + '"><div class="map-stack">' + papers + '</div><span class="map-count">' + formatBadgeCount(realCount) + '</span><span class="map-place-label">' + esc(placeLabel) + '</span><span class="map-anchor" aria-hidden="true"></span></div>';
  }).join("");
  const graticule = mapGraticule(view);
  const viewBox = [view.x, view.y, view.w, view.h].map(n => n.toFixed(2)).join(" ");
  const mapSvg = '<svg class="world-map" viewBox="' + viewBox + '" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><g class="map-graticule">' + graticule + '</g><path class="map-land" d="' + geo.land + '" fill-rule="evenodd"/><path class="map-borders" d="' + geo.borders + '"/></svg>';
  const zoomBtn = level => '<button type="button" class="' + (mapZoom === level ? "on" : "") + '" data-action="map-zoom" data-zoom="' + level + '" aria-pressed="' + (mapZoom === level) + '">' + level + "</button>";
  const zoomHtml = '<div class="range-pills map-zoom" role="group" aria-label="Map zoom">' + MAP_ZOOM_LEVELS.map(zoomBtn).join("") + "</div>";
  updateCalBar(wrap);
  mountCalScene(scene, '<div class="cal-scene map-scene" data-view="map"><div class="cal-board map-board"><div class="map-scroll"><div class="map-paper">' + mapSvg + '<div class="map-marker-layer">' + markerHtml + "</div></div></div>" + zoomHtml + "</div></div>");
 }
 // ===== Glass Bowl view: 6 ft cube (216 ft^3 = 6.12 m^3) open-top spherical fishbowl =====
 // ===== Minimal glass bowl view (fishbowl + clickable auto-sized slips) =====
 // Physical framing: open-top spherical glass fishbowl with flat base whose internal volume equals
 // a 6 ft cube (216 ft^3 = 6.1164 m^3 = 6.1164e9 mm^3; 7.81 ft wide x 5.35 ft tall).
 // Packing factor BOWL_PACKING = 0.95 (settled flat slips, 0.1 mm sheet thickness):
 //   ~10.0M standard 3-in Post-its (76.2 mm); ~1.0B slips at 7.62 mm; ~22.7B at 1.6 mm microfiche (<= 1 px).
 // Slip size is chosen automatically from the count to render: small personal files (~100-1,000 slips)
 // render as crisp readable individual slips; Visa-scale streams (~771M-1B/day) scale down to ~1 px or less.
 const BOWL_VOLUME_M3 = Math.pow(6 * 0.3048, 3);
 const BOWL_VOLUME_MM3 = BOWL_VOLUME_M3 * 1e9;
 const BOWL_B = 0.72;
 const BOWL_T = 0.65;
 const BOWL_ZONE_BASE = BOWL_B - Math.pow(BOWL_B, 3) / 3;
 const BOWL_ZONE_TOP = BOWL_T - Math.pow(BOWL_T, 3) / 3;
 const BOWL_ZONE_SUM = BOWL_ZONE_BASE + BOWL_ZONE_TOP;
 const BOWL_RADIUS_M = Math.cbrt(BOWL_VOLUME_M3 / (Math.PI * BOWL_ZONE_SUM));
 const BOWL_HEIGHT_M = (BOWL_B + BOWL_T) * BOWL_RADIUS_M;
 const BOWL_PACKING = 0.95;
 const BOWL_THICKNESS_MM = 0.1;
 const BOWL_MAX_PARTICLES = 360;
 const BOWL_MAX_INTERACTIVE = 1600;
 const bowlSlipEffVolMm3 = mm => (mm * mm * BOWL_THICKNESS_MM) / BOWL_PACKING;
 const bowlFillFraction = (count, mm) => (count * bowlSlipEffVolMm3(mm)) / BOWL_VOLUME_MM3;
 function bowlFillNormY(frac) {
  const f = Math.max(0, Math.min(1, frac));
  if (f <= 0) return -BOWL_B;
  if (f >= 1) return BOWL_T;
  const target = f * BOWL_ZONE_SUM - BOWL_ZONE_BASE;
  let lo = -BOWL_B, hi = BOWL_T;
  for (let i = 0; i < 24; i++) {
   const mid = (lo + hi) * 0.5;
   if (mid - (mid * mid * mid) / 3 < target) lo = mid; else hi = mid;
  }
  return (lo + hi) * 0.5;
 }
 const bowlSim = {
  raf: 0, ro: null, lastTs: 0, geom: null, viewKey: "",
  mode: "static", // "static" | "stream"
  slipMm: 7.6, slipW: 12, slipH: 8.6, totalCount: 0, liveCount: 0,
  streamRate: 0, activeStreams: [], streamBaseDayMs: 0, streamEmitAcc: 0,
  settled: [], hitItems: [], dropElapsed: 0, dropDone: false,
  particles: [], pHead: 0, pCount: 0,
  palette: ["#d7f0db", "#f6d4d6", "#f7f6f1"],
  texCanvas: null, texKey: "", texPat: null
 };
 function bowlColorFor(sign, amt) {
  return txShade(sign, amt) || (sign > 0 ? "#d7f0db" : sign < 0 ? "#f6d4d6" : "#f7f6f1");
 }
 function bowlInkFor(sign, amt) {
  if (sign === 0) return "rgba(44,54,60,0.45)";
  return shadeIdx(amt) === 3 ? "rgba(255,255,255,0.72)" : (sign > 0 ? "rgba(22,82,42,0.55)" : "rgba(128,28,36,0.55)");
 }
 function bowlActiveStreamsForWindow(startMs, endMs) {
  if (!state || !state.streams || !state.streams.length) return [];
  return state.streams.filter(st => st.endMs >= startMs && st.startMs <= endMs);
 }
 function bowlComputeGeometry(W, H) {
  const padTop = Math.max(24, H * 0.10);
  const padBot = Math.max(20, H * 0.06);
  const availH = Math.max(120, H - padTop - padBot);
  const availW = Math.max(180, W - 32);
  const R = Math.min(availH / (BOWL_B + BOWL_T), availW * 0.46);
  const cx = W * 0.5;
  const cy = H - padBot - BOWL_B * R;
  const baseY = cy + BOWL_B * R;
  const topY = cy - BOWL_T * R;
  const baseRx = R * Math.sqrt(1 - BOWL_B * BOWL_B);
  const topRx = R * Math.sqrt(1 - BOWL_T * BOWL_T);
  const pxPerMm = (R / BOWL_RADIUS_M) / 1000;
  return { W, H, R, cx, cy, baseY, topY, baseRx, topRx, pxPerMm };
 }
 function bowlHalfWidthAtY(g, y) {
  const ny = (g.cy - y) / g.R;
  if (ny <= -BOWL_B) return g.baseRx;
  if (ny >= BOWL_T) return g.topRx;
  return g.R * Math.sqrt(Math.max(0.02, 1 - ny * ny));
 }
 function ensureBowlTexture(ctx, mm, pxPerMm, palette) {
  const px = Math.max(0.7, mm * (pxPerMm || 0.22));
  const key = Math.round(px * 10) + "|" + palette.slice(0, 6).join(",");
  if (bowlSim.texKey === key && bowlSim.texPat) return bowlSim.texPat;
  const sz = 128;
  const oc = bowlSim.texCanvas || document.createElement("canvas");
  oc.width = sz; oc.height = sz;
  const o = oc.getContext("2d");
  o.fillStyle = palette[0] || "#d7f0db";
  o.fillRect(0, 0, sz, sz);
  const r = rng(hashStr(key) ^ 0x51a7);
  const w = Math.max(1.0, Math.min(18, px * 1.1));
  const h = Math.max(0.8, Math.min(13, w * 0.72));
  const n = Math.min(1800, Math.max(120, Math.round((sz * sz) / Math.max(1.2, w * h * 0.55))));
  for (let i = 0; i < n; i++) {
   const x = r() * sz, y = r() * sz;
   o.save();
   o.translate(x, y);
   o.rotate((r() - 0.5) * 0.9);
   o.fillStyle = palette[Math.floor(r() * palette.length) % palette.length];
   o.fillRect(-w * 0.5, -h * 0.5, w, h);
   if (w >= 2.2) { o.strokeStyle = "rgba(30,40,36,0.16)"; o.lineWidth = 0.5; o.strokeRect(-w * 0.5, -h * 0.5, w, h); }
   o.restore();
  }
  bowlSim.texCanvas = oc;
  bowlSim.texKey = key;
  bowlSim.texPat = ctx.createPattern(oc, "repeat");
  return bowlSim.texPat;
 }
 function initBowlParticles() {
  if (bowlSim.particles.length === BOWL_MAX_PARTICLES) return;
  bowlSim.particles = [];
  for (let i = 0; i < BOWL_MAX_PARTICLES; i++) {
   bowlSim.particles.push({ active: false, x: 0, y: 0, vx: 0, vy: 0, rot: 0, vr: 0, color: "#d7f0db", slipKey: "" });
  }
 }
 function spawnBowlStreamParticle(g, st, dayMs, ord) {
  initBowlParticles();
  const p = bowlSim.particles[bowlSim.pHead];
  bowlSim.pHead = (bowlSim.pHead + 1) % BOWL_MAX_PARTICLES;
  const r = rng((hashStr(st.id) ^ Math.imul(ord, 2654435761)) >>> 0);
  const spread = g.topRx * 0.78;
  p.active = true;
  p.x = g.cx + (r() * 2 - 1) * spread;
  p.y = Math.max(4, g.topY - 22 - r() * 44);
  p.vx = (r() - 0.5) * 18;
  p.vy = 110 + r() * 140;
  p.rot = (r() - 0.5) * 2.2;
  p.vr = (r() - 0.5) * 5;
  const u = r();
  const sign = u < st.inflowShare ? 1 : u < st.inflowShare + st.neutralShare ? 0 : -1;
  p.color = bowlColorFor(sign, st.avgAmount);
  p.slipKey = "s:" + st.id + ":" + dayKey(dayMs) + ":" + ord;
 }
 function buildBowlView(g) {
  const win = calVisibleWindow(), startMs = win[0].getTime(), endMs = win[1].getTime();
  const streams = bowlActiveStreamsForWindow(startMs, endMs);
  const vis = visibleSlipOrdered();
  bowlSim.activeStreams = streams;
  bowlSim.hitItems = [];
  bowlSim.settled = [];
  bowlSim.dropElapsed = 0;
  bowlSim.dropDone = false;
  bowlSim.pHead = 0;
  bowlSim.streamEmitAcc = 0;
  initBowlParticles();
  for (let i = 0; i < BOWL_MAX_PARTICLES; i++) bowlSim.particles[i].active = false;
  if (streams.length) {
   bowlSim.mode = "stream";
   const totalRate = streams.reduce((n, st) => n + st.ratePerSecond, 0);
   const dayTarget = Math.max(1, streams.reduce((n, st) => n + st.ratePerDay, 0));
   bowlSim.streamRate = totalRate;
   bowlSim.totalCount = dayTarget;
   // Auto-size slip physically from the 6 ft cube volume so 1 day of the stream fills ~58% of the bowl
   const autoMm = Math.sqrt((BOWL_VOLUME_MM3 * 0.58 * BOWL_PACKING) / (dayTarget * BOWL_THICKNESS_MM));
   bowlSim.slipMm = Math.max(0.8, Math.min(76.2, autoMm));
   const physPx = bowlSim.slipMm * g.pxPerMm;
   bowlSim.slipW = Math.max(1.0, Math.min(18, physPx));
   bowlSim.slipH = Math.max(0.8, bowlSim.slipW * 0.72);
   const now = Date.now();
   const primary = streams[0];
   const inNow = now >= primary.startMs && now <= primary.endMs;
   const dRef = new Date(inNow ? now : Math.min(endMs, Math.max(startMs, primary.startMs)));
   dRef.setHours(0, 0, 0, 0);
   bowlSim.streamBaseDayMs = dRef.getTime();
   const elapsedTodaySec = inNow ? Math.max(3600, (now - dRef.getTime()) / 1000) : 43200;
   bowlSim.liveCount = Math.min(dayTarget * 0.85, elapsedTodaySec * totalRate);
   const pal = [];
   for (let i = 0; i < 48; i++) {
    const sl = primary.slipAt(bowlSim.streamBaseDayMs, i * 17);
    const m = txMeta(sl);
    pal.push(bowlColorFor(m.sign, Math.abs(Number(sl.amount) || 0)));
   }
   bowlSim.palette = pal.length ? pal : ["#f6d4d6", "#d7f0db", "#f7f6f1"];
   // Pre-seed falling particles so the stream is immediately visible
   const seedN = Math.min(140, BOWL_MAX_PARTICLES);
   for (let i = 0; i < seedN; i++) {
    spawnBowlStreamParticle(g, primary, bowlSim.streamBaseDayMs, Math.floor(bowlSim.liveCount) + i);
    const p = bowlSim.particles[(bowlSim.pHead - 1 + BOWL_MAX_PARTICLES) % BOWL_MAX_PARTICLES];
    p.y = g.topY - 20 + (i / seedN) * (g.baseY - g.topY) * 0.65;
   }
   return;
  }
  bowlSim.mode = "static";
  bowlSim.streamRate = 0;
  const N = vis.length;
  bowlSim.totalCount = N;
  bowlSim.liveCount = N;
  if (N === 0) { bowlSim.dropDone = true; return; }
  // Auto-size slips from the count to render so the bowl fills nicely
  const bowlAreaPx = Math.PI * g.R * g.R * 0.78;
  const slipW = Math.max(2.2, Math.min(34, Math.sqrt((bowlAreaPx * 0.65) / N) * 1.15));
  const slipH = slipW * 0.72;
  bowlSim.slipW = slipW;
  bowlSim.slipH = slipH;
  bowlSim.slipMm = slipW / Math.max(0.05, g.pxPerMm);
  const pal = [];
  const stepPal = Math.max(1, Math.floor(N / 60));
  for (let i = 0; i < N; i += stepPal) {
   const m = txMeta(vis[i].t);
   pal.push(bowlColorFor(m.sign, Math.abs(Number(vis[i].t.amount) || 0)));
  }
  bowlSim.palette = pal.length ? pal : ["#d7f0db", "#f6d4d6", "#f7f6f1"];
  // Choose up to BOWL_MAX_INTERACTIVE slips to render individually (all slips for typical personal files)
  const drawList = N <= BOWL_MAX_INTERACTIVE ? vis : vis.slice(N - BOWL_MAX_INTERACTIVE);
  const fillFrac = N <= 25 ? Math.max(0.10, N / 60) : Math.min(0.76, 0.24 + 0.52 * Math.min(1, Math.log10(N) / 3.5));
  const surfNormY = bowlFillNormY(fillFrac);
  const surfY = g.cy - surfNormY * g.R;
  const r = rng(hashStr("bowl|" + N + "|" + (vis[0] ? vis[0].t.id : "")));
  const settled = [];
  for (let i = 0; i < drawList.length; i++) {
   const o = drawList[i], m = txMeta(o.t), amt = Math.abs(Number(o.t.amount) || 0);
   const fracLayer = drawList.length > 1 ? i / (drawList.length - 1) : 0.5;
   // Distribute bottom-up inside the bowl's curved walls
   const yRange = Math.max(slipH, g.baseY - surfY - slipH * 0.55);
   const y = g.baseY - slipH * 0.52 - Math.pow(fracLayer, 0.88) * yRange + (r() - 0.5) * Math.min(10, slipH * 0.5);
   const clampedY = Math.max(surfY + slipH * 0.35, Math.min(g.baseY - slipH * 0.45, y));
   const hw = Math.max(slipW * 0.6, bowlHalfWidthAtY(g, clampedY) - slipW * 0.62 - 3);
   const x = g.cx + (r() * 2 - 1) * hw;
   const rot = (r() - 0.5) * 0.56;
   const delay = (i / Math.max(1, drawList.length)) * 0.55;
   settled.push({
    idx: o.idx, key: String(o.idx), x, y: clampedY, rot,
    startX: g.cx + (r() * 2 - 1) * Math.min(hw, g.topRx * 0.72),
    startY: g.topY - 26 - r() * 40,
    delay, dur: 0.36 + r() * 0.22,
    color: bowlColorFor(m.sign, amt), ink: bowlInkFor(m.sign, amt), sign: m.sign
   });
  }
  bowlSim.settled = settled;
  bowlSim.surfY = surfY;
  bowlSim.fillFrac = fillFrac;
 }
 function clipBowlInterior(ctx, g) {
  ctx.beginPath();
  ctx.arc(g.cx, g.cy, g.R - 1.5, Math.PI * 0.5 - Math.acos(BOWL_B), Math.PI * 0.5 + Math.acos(BOWL_B), true);
  ctx.closePath();
  ctx.save();
  ctx.beginPath();
  const aBotR = Math.asin(BOWL_B), aTopR = -Math.asin(BOWL_T);
  const aTopL = Math.PI + Math.asin(BOWL_T), aBotL = Math.PI - Math.asin(BOWL_B);
  ctx.moveTo(g.cx - g.baseRx + 1.5, g.baseY - 1);
  ctx.arc(g.cx, g.cy, g.R - 1.5, aBotL, aTopL, false);
  ctx.lineTo(g.cx + g.topRx - 1.5, g.topY);
  ctx.arc(g.cx, g.cy, g.R - 1.5, aTopR, aBotR, false);
  ctx.closePath();
  ctx.restore();
 }
 function drawGlassBowlBack(ctx, g) {
  const aBotR = Math.asin(BOWL_B), aTopR = -Math.asin(BOWL_T);
  const aTopL = Math.PI + Math.asin(BOWL_T), aBotL = Math.PI - Math.asin(BOWL_B);
  // Soft shadow under the flat glass base
  ctx.save();
  const sh = ctx.createRadialGradient(g.cx, g.baseY + 4, g.baseRx * 0.15, g.cx, g.baseY + 6, g.baseRx * 1.32);
  sh.addColorStop(0, "rgba(24,36,34,0.20)");
  sh.addColorStop(0.65, "rgba(24,36,34,0.08)");
  sh.addColorStop(1, "rgba(24,36,34,0)");
  ctx.fillStyle = sh;
  ctx.beginPath();
  ctx.ellipse(g.cx, g.baseY + 5, g.baseRx * 1.32, Math.max(8, g.R * 0.09), 0, 0, Math.PI * 2);
  ctx.fill();
  // Subtle glass interior tint
  ctx.beginPath();
  ctx.moveTo(g.cx - g.baseRx, g.baseY);
  ctx.arc(g.cx, g.cy, g.R, aBotL, aTopL, false);
  ctx.lineTo(g.cx + g.topRx, g.topY);
  ctx.arc(g.cx, g.cy, g.R, aTopR, aBotR, false);
  ctx.closePath();
  const bg = ctx.createRadialGradient(g.cx - g.R * 0.25, g.cy - g.R * 0.22, g.R * 0.08, g.cx, g.cy, g.R * 1.05);
  bg.addColorStop(0, "rgba(255,255,255,0.42)");
  bg.addColorStop(0.65, "rgba(220,238,242,0.16)");
  bg.addColorStop(1, "rgba(155,192,202,0.24)");
  ctx.fillStyle = bg;
  ctx.fill();
  // Back rim of the open top
  const rimRy = Math.max(6, g.topRx * 0.13);
  ctx.beginPath();
  ctx.ellipse(g.cx, g.topY, g.topRx, rimRy, 0, Math.PI, Math.PI * 2);
  ctx.strokeStyle = "rgba(96,134,144,0.34)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
 }
 function drawGlassBowlFront(ctx, g) {
  const aBotR = Math.asin(BOWL_B), aTopR = -Math.asin(BOWL_T);
  const aTopL = Math.PI + Math.asin(BOWL_T), aBotL = Math.PI - Math.asin(BOWL_B);
  const rimRy = Math.max(6, g.topRx * 0.13);
  ctx.save();
  // Glass wall stroke
  ctx.beginPath();
  ctx.arc(g.cx, g.cy, g.R, aBotL, aTopL, false);
  ctx.strokeStyle = "rgba(76,118,128,0.48)";
  ctx.lineWidth = 2.4;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(g.cx, g.cy, g.R, aTopR, aBotR, false);
  ctx.stroke();
  // Flat base line
  ctx.beginPath();
  ctx.ellipse(g.cx, g.baseY, g.baseRx, Math.max(4, g.baseRx * 0.08), 0, 0, Math.PI);
  ctx.strokeStyle = "rgba(76,118,128,0.46)";
  ctx.lineWidth = 2.2;
  ctx.stroke();
  // Front rim ellipse
  ctx.beginPath();
  ctx.ellipse(g.cx, g.topY, g.topRx, rimRy, 0, 0, Math.PI);
  ctx.strokeStyle = "rgba(84,126,136,0.62)";
  ctx.lineWidth = 2.6;
  ctx.stroke();
  // Specular glass highlight arc on left
  ctx.beginPath();
  ctx.arc(g.cx, g.cy, g.R * 0.90, Math.PI * 0.72, Math.PI * 1.12, false);
  ctx.strokeStyle = "rgba(255,255,255,0.55)";
  ctx.lineWidth = Math.max(3, g.R * 0.032);
  ctx.lineCap = "round";
  ctx.stroke();
  // Secondary crisp reflection on right
  ctx.beginPath();
  ctx.arc(g.cx, g.cy, g.R * 0.91, -Math.PI * 0.14, Math.PI * 0.16, false);
  ctx.strokeStyle = "rgba(255,255,255,0.30)";
  ctx.lineWidth = Math.max(2, g.R * 0.016);
  ctx.stroke();
  ctx.restore();
 }
 function drawBowlSlipRect(ctx, x, y, w, h, rot, color, ink) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.fillStyle = color;
  ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
  if (w >= 4.5) {
   ctx.strokeStyle = "rgba(28,38,34,0.22)";
   ctx.lineWidth = 0.7;
   ctx.strokeRect(-w * 0.5, -h * 0.5, w, h);
  }
  if (w >= 11 && ink) {
   ctx.fillStyle = ink;
   ctx.fillRect(-w * 0.34, -h * 0.22, w * 0.52, Math.max(1, h * 0.10));
   ctx.fillRect(-w * 0.34, h * 0.04, w * 0.36, Math.max(1, h * 0.09));
  }
  ctx.restore();
 }
 function drawBowlScene(ctx, g, dt) {
  ctx.clearRect(0, 0, g.W, g.H);
  drawGlassBowlBack(ctx, g);
  const hitItems = [];
  if (bowlSim.mode === "stream") {
   const primary = bowlSim.activeStreams[0];
   if (dt > 0 && primary) {
    bowlSim.liveCount += bowlSim.streamRate * dt;
    bowlSim.streamEmitAcc += Math.min(260, Math.max(18, Math.log10(Math.max(10, bowlSim.streamRate)) * 42)) * dt;
    const spawnN = Math.min(18, Math.floor(bowlSim.streamEmitAcc));
    bowlSim.streamEmitAcc -= spawnN;
    const baseOrd = Math.floor(bowlSim.liveCount);
    for (let i = 0; i < spawnN; i++) spawnBowlStreamParticle(g, primary, bowlSim.streamBaseDayMs, baseOrd + i);
   }
   const frac = Math.min(0.98, bowlFillFraction(bowlSim.liveCount, bowlSim.slipMm));
   const surfNormY = bowlFillNormY(frac);
   const surfY = g.cy - surfNormY * g.R;
   bowlSim.surfY = surfY;
   bowlSim.fillFrac = frac;
   // Draw settled microfiche mass inside bowl
   if (frac > 0.002) {
    ctx.save();
    const aBotR = Math.asin(BOWL_B), aTopR = -Math.asin(BOWL_T);
    const aTopL = Math.PI + Math.asin(BOWL_T), aBotL = Math.PI - Math.asin(BOWL_B);
    ctx.beginPath();
    ctx.moveTo(g.cx - g.baseRx + 1.5, g.baseY - 1);
    ctx.arc(g.cx, g.cy, g.R - 1.5, aBotL, aTopL, false);
    ctx.lineTo(g.cx + g.topRx - 1.5, g.topY);
    ctx.arc(g.cx, g.cy, g.R - 1.5, aTopR, aBotR, false);
    ctx.closePath();
    ctx.clip();
    const surfRx = bowlHalfWidthAtY(g, surfY);
    const surfRy = Math.max(4, surfRx * 0.11);
    const pat = ensureBowlTexture(ctx, bowlSim.slipMm, g.pxPerMm, bowlSim.palette);
    ctx.beginPath();
    ctx.rect(g.cx - g.R - 4, surfY, g.R * 2 + 8, g.baseY - surfY + 6);
    ctx.fillStyle = pat || "#f2dada";
    ctx.fill();
    const shade = ctx.createLinearGradient(g.cx - g.R, 0, g.cx + g.R, 0);
    shade.addColorStop(0, "rgba(18,32,28,0.24)");
    shade.addColorStop(0.24, "rgba(255,255,255,0.06)");
    shade.addColorStop(0.58, "rgba(255,255,255,0)");
    shade.addColorStop(1, "rgba(18,32,28,0.24)");
    ctx.fillStyle = shade;
    ctx.fillRect(g.cx - g.R - 4, surfY, g.R * 2 + 8, g.baseY - surfY + 6);
    ctx.beginPath();
    ctx.ellipse(g.cx, surfY, surfRx, surfRy, 0, 0, Math.PI * 2);
    ctx.fillStyle = pat || "#f2dada";
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    ctx.fill();
    ctx.restore();
   }
   // Advance & draw falling stream particles
   const pw = Math.max(1.0, bowlSim.slipW), ph = Math.max(0.8, bowlSim.slipH);
   for (let i = 0; i < BOWL_MAX_PARTICLES; i++) {
    const p = bowlSim.particles[i];
    if (!p.active) continue;
    if (dt > 0) {
     p.vy += 420 * dt;
     p.x += p.vx * dt;
     p.y += p.vy * dt;
     p.rot += p.vr * dt;
     if (p.y >= surfY) { p.active = false; continue; }
    }
    drawBowlSlipRect(ctx, p.x, p.y, pw, ph, p.rot, p.color, null);
    hitItems.push({ x: p.x, y: p.y, w: Math.max(8, pw), h: Math.max(8, ph), rot: p.rot, key: p.slipKey });
   }
  } else if (bowlSim.totalCount > 0) {
   if (dt > 0 && !bowlSim.dropDone) bowlSim.dropElapsed += dt;
   // For very large static files (> BOWL_MAX_INTERACTIVE, e.g. Bitcoin 2009), draw the settled bulk layer behind individual slips
   if (bowlSim.totalCount > BOWL_MAX_INTERACTIVE && bowlSim.surfY != null) {
    const bulkProgress = Math.min(1, bowlSim.dropElapsed / 0.85);
    const surfY = g.baseY - (g.baseY - bowlSim.surfY) * bulkProgress;
    ctx.save();
    const aBotR = Math.asin(BOWL_B), aTopR = -Math.asin(BOWL_T);
    const aTopL = Math.PI + Math.asin(BOWL_T), aBotL = Math.PI - Math.asin(BOWL_B);
    ctx.beginPath();
    ctx.moveTo(g.cx - g.baseRx + 1.5, g.baseY - 1);
    ctx.arc(g.cx, g.cy, g.R - 1.5, aBotL, aTopL, false);
    ctx.lineTo(g.cx + g.topRx - 1.5, g.topY);
    ctx.arc(g.cx, g.cy, g.R - 1.5, aTopR, aBotR, false);
    ctx.closePath();
    ctx.clip();
    const pat = ensureBowlTexture(ctx, bowlSim.slipMm, g.pxPerMm, bowlSim.palette);
    ctx.fillStyle = pat || "#d7f0db";
    ctx.fillRect(g.cx - g.R - 4, surfY, g.R * 2 + 8, g.baseY - surfY + 6);
    ctx.restore();
   }
   let allSettled = true;
   const w = bowlSim.slipW, h = bowlSim.slipH;
   for (let i = 0; i < bowlSim.settled.length; i++) {
    const s = bowlSim.settled[i];
    const t = Math.max(0, Math.min(1, (bowlSim.dropElapsed - s.delay) / s.dur));
    if (t < 1) allSettled = false;
    const ease = 1 - Math.pow(1 - t, 3);
    const x = s.startX + (s.x - s.startX) * ease;
    const y = s.startY + (s.y - s.startY) * ease;
    const rot = s.rot * ease + (1 - ease) * 0.4;
    drawBowlSlipRect(ctx, x, y, w, h, rot, s.color, s.ink);
    hitItems.push({ x, y, w: Math.max(8, w), h: Math.max(8, h), rot, key: s.key });
   }
   if (allSettled) bowlSim.dropDone = true;
  }
  bowlSim.hitItems = hitItems;
  drawGlassBowlFront(ctx, g);
 }
 function bowlHitTest(clientX, clientY) {
  const canvas = $("#bowl-canvas");
  const g = bowlSim.geom;
  if (!canvas || !g) return null;
  const rect = canvas.getBoundingClientRect();
  const mx = clientX - rect.left, my = clientY - rect.top;
  // Reverse order so topmost drawn slip wins
  const items = bowlSim.hitItems;
  let best = null, bestDist = 14;
  for (let i = items.length - 1; i >= 0; i--) {
   const it = items[i];
   const dx = mx - it.x, dy = my - it.y;
   const c = Math.cos(-it.rot), s = Math.sin(-it.rot);
   const lx = dx * c - dy * s, ly = dx * s + dy * c;
   if (Math.abs(lx) <= it.w * 0.55 && Math.abs(ly) <= it.h * 0.55) return it.key;
   const dist = Math.hypot(dx, dy);
   if (dist < bestDist) { bestDist = dist; best = it.key; }
  }
  if (best) return best;
  // For stream mode (sub-pixel microfiche slips), clicking inside the filled glass pile picks a deterministic slip there
  if (bowlSim.mode === "stream" && bowlSim.activeStreams.length && bowlSim.surfY != null) {
   if (my >= bowlSim.surfY - 4 && my <= g.baseY) {
    const hw = bowlHalfWidthAtY(g, my);
    if (Math.abs(mx - g.cx) <= hw) {
     const st = bowlSim.activeStreams[0];
     const relX = Math.max(0, Math.min(1, (mx - (g.cx - hw)) / Math.max(1, hw * 2)));
     const relY = Math.max(0, Math.min(1, (g.baseY - my) / Math.max(1, g.baseY - bowlSim.surfY)));
     const ord = Math.max(0, Math.floor((relY * 0.7 + relX * 0.3) * Math.max(1, Math.floor(bowlSim.liveCount))));
     const sl = st.slipAt(bowlSim.streamBaseDayMs, ord);
     return sl.id;
    }
   }
  }
  return null;
 }
 function drawBowl(dt) {
  const canvas = $("#bowl-canvas");
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const W = Math.max(240, Math.round(rect.width)), H = Math.max(260, Math.round(rect.height));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
   canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  }
  const g = bowlComputeGeometry(W, H);
  const prevG = bowlSim.geom;
  bowlSim.geom = g;
  if (!prevG || Math.abs(prevG.W - W) > 4 || Math.abs(prevG.H - H) > 4) {
   if (bowlSim.mode === "static" && bowlSim.totalCount > 0 && bowlSim.settled.length) buildBowlView(g);
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.save();
  ctx.scale(dpr, dpr);
  drawBowlScene(ctx, g, dt || 0);
  ctx.restore();
 }
 function stopBowlLoop() {
  if (bowlSim.raf) { cancelAnimationFrame(bowlSim.raf); bowlSim.raf = 0; }
  if (bowlSim.ro) { bowlSim.ro.disconnect(); bowlSim.ro = null; }
  bowlSim.lastTs = 0;
 }
 function startBowlLoop() {
  stopBowlLoop();
  const canvas = $("#bowl-canvas");
  if (!canvas) return;
  if (typeof ResizeObserver !== "undefined") {
   bowlSim.ro = new ResizeObserver(() => drawBowl(0));
   bowlSim.ro.observe(canvas.parentElement || canvas);
  }
  const tick = ts => {
   if (calBoardMode !== "bowl" || !$("#bowl-canvas")) { stopBowlLoop(); return; }
   const dt = bowlSim.lastTs ? Math.min(0.05, Math.max(0, (ts - bowlSim.lastTs) / 1000)) : 0;
   bowlSim.lastTs = ts;
   if (!document.hidden) drawBowl(dt);
   if (bowlSim.mode === "stream" || !bowlSim.dropDone) bowlSim.raf = requestAnimationFrame(tick);
   else bowlSim.raf = 0;
  };
  bowlSim.lastTs = 0;
  drawBowl(0);
  if (bowlSim.mode === "stream" || !bowlSim.dropDone) bowlSim.raf = requestAnimationFrame(tick);
 }
 function renderBowlChart(wrap, scene) {
  updateCalBar(wrap);
  const key = [calRange, calYear, calMonth, calQuery, calFilter.in, calFilter.out, calFilter.neu, state.slips.length, state.streams.length, demoId].join("|");
  const existing = $(".bowl-scene", scene);
  if (!existing) {
   mountCalScene(scene, '<div class="cal-scene bowl-scene" data-view="bowl"><div class="bowl-stage"><canvas id="bowl-canvas" class="bowl-canvas" aria-label="Glass bowl of slips"></canvas></div></div>');
   const canvas = $("#bowl-canvas", scene);
   if (canvas) {
    canvas.addEventListener("click", e => {
     const hit = bowlHitTest(e.clientX, e.clientY);
     if (hit != null) { slipDayScope = ""; goHash("#slip/" + encodeURIComponent(hit)); }
    });
    canvas.addEventListener("mousemove", e => {
     canvas.style.cursor = bowlHitTest(e.clientX, e.clientY) != null ? "pointer" : "default";
    });
   }
  }
  const canvas = $("#bowl-canvas", scene);
  const rect = canvas ? canvas.getBoundingClientRect() : { width: 800, height: 480 };
  const g = bowlComputeGeometry(Math.max(240, Math.round(rect.width || 800)), Math.max(260, Math.round(rect.height || 480)));
  bowlSim.geom = g;
  if (!existing || bowlSim.viewKey !== key) {
   bowlSim.viewKey = key;
   buildBowlView(g);
  }
  startBowlLoop();
 }
 function renderChart() {
  const wrap = $("#chart-wrap");
  if (!wrap) return;
  clampCal();
  syncViewUrl();
  if (calBoardMode !== "map") { keptImportMap = null; renderedMap = null; }
  if (calBoardMode !== "bowl") stopBowlLoop();
  const { scene } = ensureCalShell(wrap);
  if (calBoardMode === "map") return renderMapChart(wrap, scene);
  if (calBoardMode === "bowl") return renderBowlChart(wrap, scene);
  if (calRange === "3mo") return renderQuarterChart(wrap, scene);
  if (calRange === "12mo") return renderYearChart(wrap, scene);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const firstOfMonth = new Date(calYear, calMonth, 1);
  const lastOfMonth = new Date(calYear, calMonth + 1, 0);
  const gridStart = new Date(firstOfMonth); gridStart.setDate(gridStart.getDate() - firstOfMonth.getDay());
  const gridEnd = new Date(lastOfMonth); gridEnd.setDate(gridEnd.getDate() + (6 - lastOfMonth.getDay()));
  const totalDays = Math.round((gridEnd - gridStart) / 86400000) + 1;
  if (totalDays < 35) gridEnd.setDate(gridEnd.getDate() + (35 - totalDays));
  const rows = Math.round((Math.round((gridEnd - gridStart) / 86400000) + 1) / 7);
  const monthTitle = MONTHS[calMonth] + " " + calYear;
  calPapers = [];
  const { byDay, dayTotals, inTotal, outTotal, count } = collectCalSlips(gridStart, gridEnd);
  const GLYPH = {
   S: "M11.5 3.2 C9.5 1.6, 4.6 1.8, 4.2 4.8 C3.9 7.4, 10.8 7.2, 11.2 10.4 C11.6 13.6, 5.4 14.6, 3.4 12.4",
   u: "M4.2 5.6 C4 8.6, 3.8 11.2, 4.6 12.8 C5.6 14.6, 9.2 14.2, 10.4 11.6 L11 5.8 C10.8 8.8, 10.8 11.8, 11.8 13.4 C12.3 14.2, 13.2 14, 14.4 12.4",
   n: "M4.2 5.8 C4 8.8, 4.1 11.6, 3.9 13.8 M4.4 8.4 C5.4 5.8, 9.6 5, 10.8 7.6 C11.4 9.4, 11 11.8, 11.3 13.9",
   M: "M2.6 13.8 C2.8 9.8, 3.2 5.6, 3.6 2.6 C5 5.8, 6.6 9.2, 7.8 11.4 C9.2 8.6, 10.6 5.4, 12.2 2.4 C12.4 6.2, 12.8 10.2, 13.2 13.9",
   o: "M7.6 5.6 C4.6 5.4, 3.4 8.4, 4.2 11.2 C5 13.9, 9.4 14.4, 10.8 11.6 C12 9, 10.8 5.8, 7.6 5.6",
   T: "M2.6 3.2 C6 2.6, 10.2 2.8, 13.6 3 M8.2 3 C8 6.6, 7.8 10.4, 8 13.9",
   e: "M4.2 10.2 C6.8 10.4, 9.4 9.8, 10.8 8.8 C11.4 6.6, 8.6 5, 6.2 6.2 C3.8 7.4, 3.6 11.6, 5.6 13.2 C7.4 14.6, 10.2 13.8, 11.4 12.6",
   W: "M2.2 2.8 C2.8 6.6, 3.6 10.6, 4.6 13.8 C5.8 10.8, 6.8 7.8, 7.8 5.6 C8.6 8.2, 9.4 11.2, 10.4 13.8 C11.6 10.4, 12.6 6.4, 13.4 2.6",
   h: "M4.4 2.2 C4.2 6.2, 4 10.2, 4.1 13.9 M4.3 8.6 C5.4 5.8, 9.8 5.2, 10.8 7.8 C11.3 9.6, 10.9 11.8, 11.2 13.9",
   F: "M4.2 13.9 C4.2 10, 4.4 6, 4.6 2.8 C7.4 2.4, 10.4 2.6, 12.8 2.9 M4.5 8 C6.6 7.8, 9 7.8, 11 8",
   r: "M4.4 5.8 C4.2 8.6, 4.1 11.4, 4.2 13.9 M4.5 8.6 C5.4 6.2, 8.2 5.2, 10.6 6.2",
   d: "M11.2 2.2 C11 6.2, 10.8 10.2, 10.9 13.8 M10.8 7.2 C9.6 5.2, 5.6 5.4, 4.4 8.4 C3.4 11.2, 5.4 14.4, 8.2 13.8 C9.8 13.4, 10.6 12.2, 10.9 11",
   i: "M7.4 6 C7.2 8.6, 7.1 11.4, 7.4 13.9 M7.6 2.8 L7.7 3",
   t: "M7.8 2.6 C7.6 6.2, 7.4 10.4, 7.8 12.8 C8 14, 9.4 14.2, 10.8 13.4 M4.2 6.2 C6.4 5.9, 9 5.9, 11.4 6",
   a: "M10.6 6.2 C8.6 4.8, 4.8 5.8, 4.2 8.8 C3.6 11.8, 6 14.4, 8.6 13.6 C10.2 13, 10.8 11.4, 10.8 9.8 L11 6 C10.9 8.8, 10.8 11.6, 11.6 13.8"
  };
  const DOW_TILT = [-1.6, 1.2, -0.6, 1.8, -1.1, 0.7, -1.9];
  const cells = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d, di) => {
   let x = 0;
   const paths = d.split("").map(ch => { const g = '<path d="' + GLYPH[ch] + '" transform="translate(' + x + ' 0)"/>'; x += ch === "M" || ch === "W" ? 15 : 13.5; return g; }).join("");
   return '<div class="cal-dow" role="img" aria-label="' + d + '"><svg viewBox="-1 -1 ' + (x + 2) + ' 19" style="rotate:' + DOW_TILT[di] + 'deg" aria-hidden="true">' + paths + "</svg></div>";
  });
  const MARKERS = [
   "M4 6 C 30 3, 66 5, 96 4 C 98 30, 97 64, 98 95 C 66 98, 32 96, 3 97 C 2 66, 4 34, 2 7 C 14 6, 26 5, 38 5",
   "M3 4 C 34 6, 64 3, 97 6 C 96 36, 98 66, 96 94 C 70 96, 36 98, 5 95 C 3 70, 2 38, 4 9 C 6 6, 12 5, 20 5",
   "M6 7 C 28 4, 70 6, 95 5 C 97 28, 95 68, 97 96 C 64 94, 30 97, 4 94 C 5 62, 3 32, 5 5 C 10 4, 16 5, 22 4",
   "M2 5 C 36 3, 62 6, 98 3 C 99 34, 96 62, 98 96 C 68 97, 34 95, 3 98 C 2 68, 5 36, 3 6",
   "M5 3 C 32 6, 68 4, 94 6 C 96 32, 98 64, 95 97 C 66 95, 30 98, 6 96 C 4 64, 6 36, 4 8 C 8 5, 14 4, 18 4",
   "M3 7 C 30 5, 64 7, 97 5 C 95 34, 97 66, 96 93 C 70 96, 34 94, 4 96 C 6 66, 3 34, 5 4 C 12 5, 20 4, 28 5"
  ];
  let dayIdx = 0;
  for (const d = new Date(gridStart); d <= gridEnd; d.setDate(d.getDate() + 1)) {
   const isAdj = d.getMonth() !== calMonth, k = dayKey(d.getTime()), list = byDay[k] || [];
   const label = (d.getTime() === gridStart.getTime() || d.getDate() === 1) ? MONTHS[d.getMonth()] + " " + d.getDate() : String(d.getDate());
   const marker = '<svg class="marker" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="' + MARKERS[dayIdx++ % MARKERS.length] + '"/></svg>';
   const papers = renderPaperButtons(list);
   cells.push('<div class="cal-day' + (isAdj ? " adj" : "") + (d.getTime() === today.getTime() ? " today" : "") + (list.length ? " has" : "") + pegCellClass(k) + '" data-day="' + k + '">' + marker + '<span class="cal-num">' + esc(label) + "</span>" + (papers ? '<div class="cal-stack">' + papers + stackCountHtml(list.length, dayTotals[dayKey(d.getTime())] != null ? dayTotals[dayKey(d.getTime())] : list.length) + "</div>" : "") + pegHtml(k, false) + "</div>");
  }
  updateCalBar(wrap);
  mountCalScene(scene, '<div class="cal-scene' + (calZoomAnim ? " " + calZoomAnim : "") + '" data-range="1mo" data-month="' + esc(monthTitle) + '"><div class="cal-board"><div class="cal-board-title">' + esc(monthTitle) + '</div><div class="cal-grid' + (rows >= 6 ? " rows-6" : "") + '">' + cells.join("") + "</div></div></div>");
 }
 // 3-month view: previous month, anchored month, and month ahead on the same glass table.
 function renderQuarterChart(wrap, scene) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const winStart = new Date(calYear, calMonth - 1, 1);
  const winEnd = new Date(calYear, calMonth + 2, 0);
  calPapers = [];
  const { byDay, dayTotals, inTotal, outTotal, count } = collectCalSlips(winStart, winEnd);
  const dowRow = '<div class="cal-dow-mini">' + ["S", "M", "T", "W", "T", "F", "S"].map(c => "<span>" + c + "</span>").join("") + "</div>";
  const months = [-1, 0, 1].map(offset => {
   const first = new Date(calYear, calMonth + offset, 1);
   const yr = first.getFullYear(), mo = first.getMonth(), name = MONTHS[mo] + " " + yr;
   const days = new Date(yr, mo + 1, 0).getDate();
   const cells = [];
   for (let b = 0; b < first.getDay(); b++) cells.push('<div class="cal-day blank"></div>');
   for (let dd = 1; dd <= days; dd++) {
    const d = new Date(yr, mo, dd), list = byDay[dayKey(d.getTime())] || [];
    const papers = renderPaperButtons(list);
    cells.push('<div class="cal-day' + (d.getTime() === today.getTime() ? " today" : "") + (list.length ? " has" : "") + pegCellClass(dayKey(d.getTime())) + '" data-day="' + dayKey(d.getTime()) + '" title="' + name + " " + dd + '"><span class="cal-num">' + dd + "</span>" + (papers ? '<div class="cal-stack">' + papers + stackCountHtml(list.length, dayTotals[dayKey(d.getTime())] != null ? dayTotals[dayKey(d.getTime())] : list.length) + "</div>" : "") + pegHtml(dayKey(d.getTime()), false) + "</div>");
   }
   return '<div class="cal-month" data-month="' + name + '"><div class="cal-month-name" role="button" tabindex="0" data-goto-month="' + yr + "-" + mo + '">' + name + "</div>" + dowRow + '<div class="cal-month-grid">' + cells.join("") + "</div></div>";
  });
  updateCalBar(wrap);
  mountCalScene(scene, '<div class="cal-scene' + (calZoomAnim ? " " + calZoomAnim : "") + '" data-range="3mo"><div class="cal-board"><div class="cal-quarter">' + months.join("") + "</div></div></div>");
 }
 // Full-year zoom-out: 12 mini-months (Jan-Dec) of calYear on the same glass table.
 function renderYearChart(wrap, scene) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const year = calYear;
  const winStart = new Date(year, 0, 1), winEnd = new Date(year, 11, 31);
  calPapers = [];
  const { byDay, dayTotals, inTotal, outTotal, count } = collectCalSlips(winStart, winEnd);
  const months = MONTHS.map((nm, mo) => {
   const first = new Date(year, mo, 1), days = new Date(year, mo + 1, 0).getDate();
   const name = nm + " " + first.getFullYear();
   const cells = [];
   for (let b = 0; b < first.getDay(); b++) cells.push('<div class="cal-day blank"></div>');
   for (let dd = 1; dd <= days; dd++) {
    const d = new Date(year, mo, dd), list = byDay[dayKey(d.getTime())] || [];
    const papers = renderPaperButtons(list);
    cells.push('<div class="cal-day' + (d.getTime() === today.getTime() ? " today" : "") + (list.length ? " has" : "") + pegCellClass(dayKey(d.getTime())) + '" data-day="' + dayKey(d.getTime()) + '" title="' + name + " " + dd + '"><span class="cal-num">' + dd + "</span>" + (papers ? '<div class="cal-stack">' + papers + stackCountHtml(list.length, dayTotals[dayKey(d.getTime())] != null ? dayTotals[dayKey(d.getTime())] : list.length) + "</div>" : "") + pegHtml(dayKey(d.getTime()), true) + "</div>");
   }
   return '<div class="cal-month" data-month="' + name + '"><div class="cal-month-name" role="button" tabindex="0" data-goto-month="' + first.getFullYear() + "-" + mo + '">' + name + '</div><div class="cal-month-grid">' + cells.join("") + "</div></div>";
  });
  updateCalBar(wrap);
  mountCalScene(scene, '<div class="cal-scene' + (calZoomAnim ? " " + calZoomAnim : "") + '" data-range="12mo" data-year="' + year + '"><div class="cal-board"><div class="cal-year">' + months.join("") + "</div></div></div>");
 }
 // ===== Slip detail: click a paper slip =====
 let slipFlipDir = 0, slipNoAnim = false;
 const slipOrdered = () => state.slips.map((t, idx) => ({ t, idx })).sort((a, b) => a.t.ts - b.t.ts || b.idx - a.idx);
 // Day window currently drawn on the calendar (1mo includes the leading/trailing adjacent-month days of its grid).
 function calVisibleWindow() {
  if (calRange === "3mo") return [new Date(calYear, calMonth - 1, 1), new Date(calYear, calMonth + 2, 0, 23, 59, 59, 999)];
  if (calRange === "12mo") return [new Date(calYear, 0, 1), new Date(calYear, 11, 31, 23, 59, 59, 999)];
  const firstOfMonth = new Date(calYear, calMonth, 1);
  const lastOfMonth = new Date(calYear, calMonth + 1, 0);
  const gridStart = new Date(firstOfMonth); gridStart.setDate(gridStart.getDate() - firstOfMonth.getDay());
  const gridEnd = new Date(lastOfMonth); gridEnd.setDate(gridEnd.getDate() + (6 - lastOfMonth.getDay()));
  const totalDays = Math.round((gridEnd - gridStart) / 86400000) + 1;
  if (totalDays < 35) gridEnd.setDate(gridEnd.getDate() + (35 - totalDays));
  gridEnd.setHours(23, 59, 59, 999);
  return [gridStart, gridEnd];
 }
 // Slips currently visible on the calendar: inside the view's date window, passing the type toggles and the search query.
 function visibleSlipOrdered() {
  const win = calVisibleWindow(), startMs = win[0].getTime(), endMs = win[1].getTime();
  const tokens = calQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const indexed = (state.index && state.index.slipsBySize) || state.slips.map((t, idx) => ({ t, idx, amt: Math.abs(Number(t.amount) || 0) }));
  const kept = [];
  for (let i = 0; i < indexed.length; i++) { // uncapped: the zoomed stack renders lazily, so it can flip through every matching slip
   const o = indexed[i];
   if (o.t.ts < startMs || o.t.ts > endMs) continue;
   const m = txMeta(o.t);
   if (!calFilter[slipCategory(m.sign)]) continue;
   if (tokens.length && !slipMatchesQuery(o.t, m, tokens)) continue;
   kept.push({ t: o.t, idx: o.idx });
  }
  return kept.sort((a, b) => a.t.ts - b.t.ts || b.idx - a.idx);
 }
 // Front-slip stack order: only the visible slips. A direct #slip/<idx> link to a hidden slip falls back to all slips.
 // Day-only scope: clicking a day (or one of its slips) with no query filters zooms a stack of just that day's slips.
 let slipDayScope = "";
 const calFiltersActive = () => !!calQuery.trim() || !calFilter.in || !calFilter.out || !calFilter.neu;
 // Same order as the board stacks: per day, top green inflow first, then red outflows, then white transfers at the bottom (stable within a colour).
 function boardStackOrder(list) {
  const days = [], byDay = {};
  list.forEach(o => { const k = dayKey(o.t.ts); if (!byDay[k]) { byDay[k] = []; days.push(k); } byDay[k].push(o); });
  const rank = o => { const sg = txMeta(o.t).sign; return sg > 0 ? 2 : sg < 0 ? 1 : 0; };
  const out = []; // linear append (concat per day was quadratic on 30K-slip stacks)
  days.forEach(k => { byDay[k].map((o, i) => ({ o, i })).sort((a, b) => rank(b.o) - rank(a.o) || a.i - b.i).forEach(x => out.push(x.o)); });
  return out;
 }
 // Lifted slips: while a zoomed slip stack is open, its slips are hidden on the calendar board (layout preserved).
 let liftedSlipIdxs = null;
 function syncLiftedSlips() {
  document.querySelectorAll(".paper[data-paper]").forEach(p => {
   const e = calPapers[Number(p.dataset.paper)];
   const on = !!(liftedSlipIdxs && e && liftedSlipIdxs.has(e.idx));
   if (on) { if (p.style.visibility !== "hidden") p.style.visibility = "hidden"; }
   else if (p.style.visibility === "hidden") p.style.visibility = "";
  });
  document.querySelectorAll(".cal-stack > .map-count").forEach(b => {
   const top = b.parentElement.querySelector(".paper-top");
   b.style.visibility = top && top.style.visibility === "hidden" ? "hidden" : "";
  });
 }
 function resolveSlipRef(arg) {
  const raw = decodeURIComponent(String(arg == null ? "" : arg));
  if (raw.startsWith("s:")) {
   const parts = raw.split(":");
   const st = state && state.streamMap && state.streamMap.get(parts[1]);
   if (!st) return null;
   const dk = parts[2] || "", ord = parseInt(parts[3], 10) || 0;
   const dp = dk.split("-").map(Number);
   const dayMs = dp.length === 3 ? new Date(dp[0], dp[1] - 1, dp[2], 0, 0, 0, 0).getTime() : st.startMs;
   return { t: st.slipAt(dayMs, ord), idx: raw, stream: st, dayMs, ord };
  }
  const n = parseInt(raw, 10);
  if (isNaN(n) || !state.slips[n]) return null;
  return { t: state.slips[n], idx: n, stream: null };
 }
 function slipStackOrdered(idx) {
  if (typeof idx === "string" && idx.startsWith("s:")) {
   const ref = resolveSlipRef(idx);
   if (!ref || !ref.stream) return [];
   const st = ref.stream, total = Math.max(1, st.dayCount(ref.dayMs));
   const win = [];
   const startOrd = Math.max(0, ref.ord - 25);
   const endOrd = Math.min(total - 1, startOrd + 49);
   for (let o = startOrd; o <= endOrd; o++) { const sl = st.slipAt(ref.dayMs, o); win.push({ t: sl, idx: sl.id }); }
   win.virtualTotal = total;
   win.virtualOffset = startOrd;
   return win;
  }
  const vis = visibleSlipOrdered();
  const base = vis.some(o => o.idx === idx) ? vis : slipOrdered();
  if (!slipDayScope || calFiltersActive()) return boardStackOrder(base);
  const day = base.filter(o => dayKey(o.t.ts) === slipDayScope);
  return boardStackOrder(day.some(o => o.idx === idx) ? day : base);
 }
 function openDaySlip(dayEl, idx) {
  slipDayScope = dayEl && !calFiltersActive() ? (dayEl.getAttribute("data-day") || "") : "";
  goHash("#slip/" + idx);
 }
 function dayTopSlip(dayEl) {
  const papers = Array.from(dayEl.querySelectorAll(".paper[data-paper]"));
  if (!papers.length) return null;
  const top = papers.find(pp => pp.classList.contains("paper-top")) || papers[papers.length - 1];
  return calPapers[Number(top.dataset.paper)] || null;
 }
 function updateSlipNav(pos, len, idx) {
  const dis = len <= 1;
  const prev = $("#detail-body .hw-prev"), next = $("#detail-body .hw-next");
  if (prev) { prev.disabled = dis; prev.setAttribute("aria-disabled", String(dis)); }
  if (next) { next.disabled = dis; next.setAttribute("aria-disabled", String(dis)); }
  const cnt = $("#detail-body .hw-stack-count");
  if (cnt) cnt.textContent = (pos + 1).toLocaleString("en-US") + " of " + len.toLocaleString("en-US");
  const fb = $("#detail-body .slip-file-btn");
  if (fb && idx != null) fb.setAttribute("data-file-slip", String(idx));
 }
 function slipStock(t) {
  const m = txMeta(t), expected = t.kind === "bill" || t.kind === "income";
  return (m.sign > 0 ? "hw-in" : m.sign < 0 ? "hw-out" : "hw-neu") + (expected ? " hw-exp" : "");
 }
 function slipLinesHtml(t) {
  const tags = slipTagList(t.tags);
  const tagRow = '<div class="hw-row hw-tags-row"><span class="hw-k">tags</span><span class="tag-list hw-tag-list">' + tags.map(tg => '<span class="tag-pill hw-tag-pill">' + esc(tg) + '</span>').join("") + '</span></div>';
  let tagsShown = false;
  const src = t._streamTx || t._rawTx || fullLog()[Number(String(t.id || "").slice(1)) - 1];
  const raw = src ? serializeTx(src) : "";
  const html = raw ? raw.split("\n").filter(Boolean).map((line, i) => {
   const sp = line.indexOf(" ");
   const k = sp > 0 ? line.slice(0, sp) : line;
   const v = sp > 0 ? line.slice(sp + 1) : "";
   if (tags.length && !tagsShown && line.startsWith("tags ") && slipTagList(line.slice(5)).join(" ") === tags.join(" ")) { tagsShown = true; return tagRow; }
   return '<div class="hw-row' + (i === 0 ? " hw-first" : "") + '"><span class="hw-k">' + esc(k) + '</span>' + (v ? '<span class="hw-v">' + esc(v) + "</span>" : "") + "</div>";
  }).join("") : "";
  return tags.length && !tagsShown ? html + tagRow : html;
 }
 // Handwritten settle line at the bottom of an unsettled billDue / incomeExpected slip: "paid [ ]" / "received [ ]".
 function slipCheckHtml(t, idx) {
  const word = t.kind === "bill" ? "paid" : "received";
  return '<div class="hw-row hw-check-row" role="button" tabindex="0" data-action="settle-slip" data-slip="' + idx + '" aria-label="' + word + '"><span class="hw-k">' + word + '</span><span class="hw-v hw-box">[<span class="hw-mark" aria-hidden="true">x</span>]</span></div>';
 }
 const HW_FAN = [[6, 5, 1.3], [11, 9, -1.7], [16, 13, 2.4], [-4, 17, -2.6], [20, 20, 1.1], [-7, 23, 3.1], [24, 26, -2.1]];
 const HW_SLOTS = HW_FAN.length + 1;
 function slipTone(t) {
  const m = txMeta(t);
  if (t.kind === "bill" || t.kind === "income") return "hw-pending";
  return m.sign > 0 ? "hw-inflow" : m.sign < 0 ? "hw-outflow" : "hw-transfer";
 }
 function hwSlotTransform(slot, idx) {
  if (slot <= 0) return "translate(0px,0px) rotate(-0.65deg)";
  const f = HW_FAN[Math.min(slot, HW_FAN.length) - 1], j = ((idx * 7) % 3) - 1;
  return "translate(" + (f[0] + j) + "px," + f[1] + "px) rotate(" + (f[2] + j * 0.3).toFixed(2) + "deg)";
 }
 const HW_OFF = "translate(calc(50vw + 260px),-24px) rotate(16deg)";
 // Paper color of a slip in the board piles: amount-shaded green (in) / red (out), white for transfers.
 function slipPaperColor(t) {
  const m = txMeta(t), amt = Math.abs(Number(t.amount) || 0);
  return txShade(m.sign, amt) || "#fffefb";
 }
 // Paint a zoomed viewer slip with its pile color, and pick that slip's single readable ink color.
 // Single ink color for a slip: dark ink on light shades / white, near-white ink on dark shades, whichever has more contrast.
 const SLIP_INK_DARK = "#14261b", SLIP_INK_LIGHT = "#fffdf7";
 function slipRelLum(hex) {
  const h = String(hex || "").replace("#", "");
  const c = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
 }
 function slipContrast(a, b) { const x = slipRelLum(a), y = slipRelLum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
 function slipInkColor(bg) { return slipContrast(bg, SLIP_INK_DARK) >= slipContrast(bg, SLIP_INK_LIGHT) ? SLIP_INK_DARK : SLIP_INK_LIGHT; }
 function applySlipPaper(el, t) {
  el.classList.add("hw-matched");
  el.style.setProperty("--slip-paper", slipPaperColor(t));
  el.style.setProperty("--slip-ink", slipInkColor(slipPaperColor(t)));
 }
 function makeHwSlip(o) {
  const el = document.createElement("div");
  const expected = o.t.kind === "bill" || o.t.kind === "income";
  el.className = "hw-slip " + slipStock(o.t) + " " + slipTone(o.t);
  applySlipPaper(el, o.t);
  el.dataset.idx = String(o.idx);
  el.innerHTML = '<div class="hw-scroll-lines">' + slipLinesHtml(o.t) + (expected ? slipCheckHtml(o.t, o.idx) : "") + "</div>";
  return el;
 }
 function hwPlace(el, slot, idx) {
  el.dataset.slot = String(slot);
  el.style.transform = hwSlotTransform(slot, idx);
  el.style.opacity = "1";
  el.style.zIndex = String(30 - slot);
  el.classList.toggle("hw-top", slot === 0);
  if (slot === 0) { el.removeAttribute("aria-hidden"); el.querySelectorAll(".hw-check-row").forEach(r => r.setAttribute("tabindex", "0")); }
  else { el.setAttribute("aria-hidden", "true"); el.querySelectorAll(".hw-check-row").forEach(r => r.setAttribute("tabindex", "-1")); }
 }
 let hwStackEls = [], hwBusy = null, hwThrownEls = [], slipClosing = null;
 function hwFinishPending() { if (hwBusy) { const f = hwBusy; hwBusy = null; f(); } }
 function openSlipDetail(arg) {
  const ref = resolveSlipRef(arg);
  if (!ref) return closeModals();
  const idx = ref.idx, t = ref.t;
  slipFlipDir = 0;
  const quiet = slipNoAnim; slipNoAnim = false;
  const modal = $("#modal-detail");
  hwBusy = null;
  hwThrownEls.forEach(n => n.remove()); hwThrownEls = [];
  const ordered = slipStackOrdered(idx), pos = ordered.findIndex(o => o.idx === idx);
  const navDis = ordered.length <= 1 ? ' disabled aria-disabled="true"' : "";
  $("#detail-title").textContent = "Slip";
  const dispPos = (ordered.virtualOffset || 0) + pos + 1, dispLen = ordered.virtualTotal || ordered.length;
  const editBtn = typeof idx === "number" && !(t && t.importedFrom) ? slipFileBtnHtml(idx) : "";
  $("#detail-body").innerHTML = '<div class="hw-viewer"><button type="button" class="hw-nav-btn hw-prev" data-action="slip-prev" title="Previous slip (←)" aria-label="Previous slip"' + navDis + '>←</button><div class="hw-stack" data-slip="' + esc(String(idx)) + '"><div class="hw-stack-head"><span class="hw-stack-count" aria-live="polite">' + dispPos.toLocaleString("en-US") + " of " + dispLen.toLocaleString("en-US") + '</span>' + editBtn + '</div></div><div class="hw-nav-side"><button type="button" class="hw-nav-btn hw-next" data-action="slip-next" title="Next slip (→)" aria-label="Next slip"' + navDis + '>→</button></div></div>';
  const stack = $("#detail-body .hw-stack");
  hwStackEls = [];
  const shown = Math.min(ordered.length, Math.max(HW_SLOTS, SLIP_VIEW_WINDOW));
  for (let k = 0; k < shown; k++) {
   const o = ordered[(pos + k) % ordered.length];
   const el = makeHwSlip(o);
   hwPlace(el, k, o.idx);
   hwStackEls.push(el);
  }
  hwStackEls.slice().reverse().forEach(el => stack.appendChild(el));
  openModal("detail", null, { path: "slip", arg: String(idx), key: "slip" });
  liftedSlipIdxs = new Set(ordered.map(o => o.idx));
  syncLiftedSlips();
  modal.classList.add("slip-mode");
  if (!quiet) runFlipOpen("slip");
 }
 // Clicking a slip peeking out behind the top of the zoomed stack walks to it with the existing arrow flip animation,
 // firing the arrow steps in rapid succession (like fast arrow-key presses) rather than waiting for each flip to finish,
 // in whichever direction (next / prev) is shorter.
 let stackWalk = 0, stackWalkInternal = false;
 function cancelStackWalk() { stackWalk++; }
 function openStackSlip(targetEl) {
  if (slipClosing || !slipModalOpen() || !targetEl || targetEl.classList.contains("hw-thrown-real")) return;
  cancelStackWalk();
  const token = stackWalk;
  hwFinishPending();
  const slot = hwStackEls.indexOf(targetEl);
  if (slot <= 0) return;
  const curIdx = String(view.arg).startsWith("s:") ? view.arg : parseInt(view.arg, 10);
  const ordered = slipStackOrdered(curIdx);
  const n = ordered.length;
  const pos = ordered.findIndex(o => o.idx === curIdx);
  const targetIdx = String(targetEl.dataset.idx || "").startsWith("s:") ? targetEl.dataset.idx : parseInt(targetEl.dataset.idx, 10);
  const tpos = ordered.findIndex(o => o.idx === targetIdx);
  if (pos < 0 || tpos < 0 || n < 2) return;
  const forward = (tpos - pos + n) % n, backward = (pos - tpos + n) % n;
  const dir = backward < forward ? -1 : 1;
  let remaining = Math.min(forward, backward);
  const step = () => {
   if (token !== stackWalk || remaining <= 0 || slipClosing || !slipModalOpen()) return;
   if (parseInt(view.arg, 10) === targetIdx) return;
   remaining--;
   stackWalkInternal = true;
   try { stepSlip(dir); } finally { stackWalkInternal = false; }
   if (remaining > 0) setTimeout(step, STACK_WALK_STEP_MS);
  };
  step();
 }
 const STACK_WALK_STEP_MS = 75; // cadence between rapid arrow steps when walking to a clicked slip
 function stepSlip(delta) {
  if (slipClosing || !view || view.key !== "slip" || (!state.slips.length && !(state.streams && state.streams.length))) return;
  if (!stackWalkInternal) cancelStackWalk();
  hwFinishPending();
  const stack = $("#detail-body .hw-stack");
  if (!stack || !hwStackEls.length) return;
  const curIdx = String(view.arg).startsWith("s:") ? view.arg : parseInt(view.arg, 10);
  const ordered = slipStackOrdered(curIdx);
  const n = ordered.length;
  const pos = ordered.findIndex(o => o.idx === curIdx);
  if (pos < 0 || n < 2) return;
  const nextPos = (pos + delta + n) % n;
  const nextIdx = ordered[nextPos].idx;
  view = { path: "slip", arg: String(nextIdx), key: "slip" };
  updateSlipNav((ordered.virtualOffset || 0) + nextPos, ordered.virtualTotal || n, nextIdx);
  syncUrl();
  stack.dataset.slip = String(nextIdx);
  const reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const m = hwStackEls.length, viewSlots = Math.max(HW_SLOTS, SLIP_VIEW_WINDOW), keepAll = n <= viewSlots;
  const stackW = stack.clientWidth || 340, cardH = (hwStackEls[0] && hwStackEls[0].offsetHeight) || 420;
  const fanRight = 28, midRot = 4;
  const rotOverhang = (stackW * Math.cos(midRot * Math.PI / 180) + cardH * Math.sin(midRot * Math.PI / 180) - stackW) / 2;
  const rightX = Math.round(stackW + fanRight + rotOverhang + 10);
  const midT = "translate(" + rightX + "px, 8px) rotate(" + midRot + "deg) scale(1)";
  const midBackT = "translate(" + rightX + "px, 28px) rotate(2deg) scale(.96)";
  const dur = reduce ? 0 : 480;
  if (delta > 0) {
   const oldTop = hwStackEls.shift();
   const topIdx = parseInt(oldTop.dataset.idx, 10);
   oldTop.classList.remove("hw-top");
   oldTop.style.pointerEvents = "none";
   hwStackEls.forEach((el, k) => hwPlace(el, k, parseInt(el.dataset.idx, 10)));
   const backSlot = keepAll ? m - 1 : viewSlots - 1;
   let added = null;
   if (keepAll) hwStackEls.push(oldTop);
   else {
    const o = ordered[(pos + viewSlots) % n];
    added = makeHwSlip(o);
    added.classList.add("hw-notrans");
    hwPlace(added, viewSlots - 1, o.idx);
    added.style.opacity = "0";
    stack.insertBefore(added, stack.firstChild);
    hwStackEls.push(added);
   }
   let anim = null, zTimer = 0, endTimer = 0, done = false;
   const finish = () => {
    if (done) return;
    done = true;
    clearTimeout(zTimer); clearTimeout(endTimer);
    oldTop.style.pointerEvents = "";
    if (keepAll) hwPlace(oldTop, backSlot, topIdx);
    else {
     oldTop.remove();
     if (added) { added.classList.remove("hw-notrans"); added.style.transition = ""; added.style.opacity = "1"; }
    }
    if (anim) { try { anim.cancel(); } catch (e) {} }
    oldTop.classList.remove("hw-notrans");
    if (hwBusy === finish) hwBusy = null;
   };
   hwBusy = finish;
   if (reduce) { finish(); return; }
   oldTop.classList.add("hw-notrans");
   oldTop.style.zIndex = "46";
   anim = oldTop.animate([
    { transform: hwSlotTransform(0, topIdx) + " scale(1)", opacity: 1, easing: "cubic-bezier(0.3, 0.1, 0.2, 1)" },
    { transform: midT, opacity: 1, offset: 0.42, easing: "cubic-bezier(0.4, 0, 0.2, 1)" },
    { transform: midBackT, opacity: 1, offset: 0.56, easing: "cubic-bezier(0.3, 0.1, 0.2, 1)" },
    { transform: hwSlotTransform(backSlot, topIdx) + " scale(1)", opacity: 1 }
   ], { duration: dur, fill: "forwards" });
   anim.finished.then(finish, () => {});
   zTimer = setTimeout(() => { oldTop.style.zIndex = keepAll ? String(30 - backSlot) : "1"; }, Math.round(dur * 0.42));
   if (added) requestAnimationFrame(() => requestAnimationFrame(() => {
    if (done || !added.isConnected) return;
    added.classList.remove("hw-notrans");
    void added.offsetWidth;
    added.style.transition = "opacity 220ms ease-out";
    added.style.opacity = "1";
   }));
   endTimer = setTimeout(finish, dur + 120);
  } else {
   const keep = keepAll;
   let prev, extra = null;
   if (keep) prev = hwStackEls.pop();
   else {
    extra = hwStackEls.pop();
    prev = makeHwSlip(ordered[nextPos]);
    prev.classList.add("hw-notrans");
    hwPlace(prev, viewSlots - 1, nextIdx);
    stack.appendChild(prev);
    if (extra) { extra.remove(); extra = null; }
   }
   hwStackEls.forEach((el, k) => hwPlace(el, k + 1, parseInt(el.dataset.idx, 10)));
   hwStackEls.unshift(prev);
   prev.classList.remove("hw-top");
   prev.style.pointerEvents = "none";
   let anim = null, zTimer = 0, endTimer = 0, done = false;
   const finish = () => {
    if (done) return;
    done = true;
    clearTimeout(zTimer); clearTimeout(endTimer);
    prev.style.pointerEvents = "";
    hwPlace(prev, 0, nextIdx);
    if (anim) { try { anim.cancel(); } catch (e) {} }
    prev.classList.remove("hw-notrans");
    if (extra) extra.remove();
    if (hwBusy === finish) hwBusy = null;
   };
   hwBusy = finish;
   if (reduce) { finish(); return; }
   prev.classList.add("hw-notrans");
   const startSlot = keep ? m - 1 : viewSlots - 1;
   anim = prev.animate([
    { transform: hwSlotTransform(startSlot, nextIdx) + " scale(1)", opacity: 1, easing: "cubic-bezier(0.8, 0, 0.7, 0.9)" },
    { transform: midBackT, opacity: 1, offset: 0.44, easing: "cubic-bezier(0.8, 0, 0.6, 1)" },
    { transform: midT, opacity: 1, offset: 0.58, easing: "cubic-bezier(0.8, 0, 0.7, 0.9)" },
    { transform: hwSlotTransform(0, nextIdx) + " scale(1)", opacity: 1 }
   ], { duration: dur, fill: "forwards" });
   anim.finished.then(finish, () => {});
   zTimer = setTimeout(() => { prev.style.zIndex = "46"; }, Math.round(dur * 0.58));
   endTimer = setTimeout(finish, dur + 120);
  }
 }
 const slipModalOpen = () => { const md = $("#modal-detail"); return !!(view && view.key === "slip" && md && md.classList.contains("open") && md.classList.contains("slip-mode")); };
 function paperForSlip(idx) {
  return [...document.querySelectorAll(".paper[data-paper]")].find(p => { const e = calPapers[Number(p.dataset.paper)]; return e && e.idx === idx; }) || null;
 }
 function finishSlipClose() {
  if (!slipClosing) return;
  const f = slipClosing; slipClosing = null;
  clearTimeout(f.timer);
  if (f.face) f.face.remove();
  f.el.style.transition = "none";
  f.el.style.transform = "";
  f.el.style.pointerEvents = "";
  f.el.classList.remove("flip-live");
  f.extras.forEach(n => { n.style.transition = ""; n.style.opacity = ""; n.style.pointerEvents = ""; });
  $("#modal-detail").classList.remove("slip-closing");
  slipDayScope = "";
  closeModals();
  clearHash();
 }
 function closeSlipAnimated() {
  if (slipClosing || !slipModalOpen()) return false;
  if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  hwFinishPending();
  const modal = $("#modal-detail");
  const el = modal.querySelector(".hw-stack .hw-slip.hw-top");
  if (!el) return false;
  const idx = parseInt(view.arg, 10);
  const paper = paperForSlip(idx);
  if (!paper) return false;
  if (flipLive) clearFlipStage();
  el.style.transition = "none";
  el.style.transform = "rotate(-0.65deg)";
  const from = paper.getBoundingClientRect(), to = el.getBoundingClientRect();
  if (!to.width || !to.height || !from.width || !from.height) { el.style.transform = ""; el.style.transition = ""; return false; }
  const face = document.createElement("div");
  face.className = "flip-back-face flip-back-slip";
  face.setAttribute("aria-hidden", "true");
  const fc = paper.cloneNode(true);
  fc.removeAttribute("id"); fc.removeAttribute("tabindex");
  fc.style.removeProperty("visibility");
  fc.style.setProperty("width", from.width + "px", "important");
  fc.style.setProperty("height", from.height + "px", "important");
  fc.style.setProperty("transform", "scale(" + (to.width / from.width) + "," + (to.height / from.height) + ")", "important");
  face.appendChild(fc);
  el.appendChild(face);
  el.classList.add("flip-live");
  el.style.pointerEvents = "none";
  const extras = [...modal.querySelectorAll(".hw-stack .hw-slip:not(.hw-top), .hw-nav-btn")];
  extras.forEach(n => { n.style.transition = "opacity 220ms ease-in"; n.style.opacity = "0"; n.style.pointerEvents = "none"; });
  paper.style.visibility = "hidden";
  modal.classList.add("slip-closing");
  const dx = (from.left + from.width / 2) - (to.left + to.width / 2), dy = (from.top + from.height / 2) - (to.top + to.height / 2);
  const sx = from.width / to.width, sy = from.height / to.height;
  const start = "translate(0px,0px) scale(1,1) rotateY(0deg) rotate(-0.65deg)";
  const end = "translate(" + dx + "px," + dy + "px) scale(" + sx + "," + sy + ") rotateY(180deg)";
  el.style.transform = start;
  void el.offsetWidth;
  void face.offsetWidth;
  slipClosing = { el, face, extras, timer: 0 };
  requestAnimationFrame(() => requestAnimationFrame(() => {
   if (!slipClosing || slipClosing.el !== el) return;
   el.style.transition = "transform 560ms cubic-bezier(0.3, 0.1, 0.2, 1)";
   el.style.transform = end;
  }));
  el.addEventListener("transitionend", ev => { if (ev.target === el && ev.propertyName === "transform") finishSlipClose(); });
  slipClosing.timer = setTimeout(finishSlipClose, 1100);
  return true;
 }
 // Tick the handwritten checkbox (brief [x]), then settle.
 let settleTicking = false;
 function tickSettle(el) {
  if (settleTicking) return;
  const idx = parseInt(el.getAttribute("data-slip"), 10);
  el.classList.add("hw-ticked");
  settleTicking = true;
  setTimeout(() => { settleTicking = false; settleSlip(idx); }, 170);
 }
 document.addEventListener("keydown", e => {
  if (e.key !== "Enter" && e.key !== " " && e.key !== "Spacebar") return;
  const row = e.target && e.target.closest && e.target.closest(".hw-check-row");
  if (!row) return;
  e.preventDefault();
  e.stopPropagation();
  tickSettle(row);
 });
 // Settle an expected slip: turn its billDue into a pay (or incomeExpected into a deposit) dated now.
 function settleSlip(idx) {
  const t = state.slips[idx];
  if (!t || (t.kind !== "bill" && t.kind !== "income")) return;
  if (t.kind === "bill") {
   const fromAcct = getAccount(t.from);
   if (!fromAcct || fromAcct.balance < Math.abs(Number(t.amount) || 0)) return;
  }
  const li = Number(String(t.id || "").slice(1)) - 1, all = fullLog(), src = all[li];
  if (!src || (src.command !== "billDue" && src.command !== "incomeExpected")) return;
  const settled = Object.assign({}, src, { command: src.command === "billDue" ? "pay" : "deposit", time: formatHumanTime(nowSec()) });
  if (overrideSeed || li >= seedLog(seedNow).length) txLog[overrideSeed ? li : li - seedLog(seedNow).length] = settled;
  else { overrideSeed = true; txLog = all; txLog[li] = settled; }
  refresh();
  const sid = t.id, modal = $("#modal-detail");
  const ni = modal && modal.classList.contains("slip-mode") ? state.slips.findIndex(x => x.id === sid) : -1;
  if (ni >= 0) { slipFlipDir = 0; slipNoAnim = true; openSlipDetail(String(ni)); } else closeAndClear();
 }
 function renderGreeting() {
  const name = (state.holder || "").trim();
  document.title = !name ? "Slips" : (/^slips\b/i.test(name) ? name : name + "'s Slips");
 }
 function renderTopIcons() {
  const ph = $("#btn-new-slip"), fh = $("#btn-history"), hh = $("#btn-help");
  if (ph && !ph.innerHTML) ph.innerHTML = svgIcon("plus");
  if (fh && !fh.innerHTML) fh.innerHTML = svgIcon("file");
  if (hh && !hh.innerHTML) hh.innerHTML = svgIcon("help");
 }
 function render() { renderTopIcons(); renderGreeting(); renderAccounts(); renderChart(); renderSecondary(); syncLiftedSlips(); }
 // ===== Selects + prefill =====
 const setVal = (id, v) => { const el = document.getElementById(id); if (el && v != null && v !== "") el.value = v; };
 const NEW_SLIP_COMMANDS = ["pay", "deposit", "transfer", "request", "borrow", "lend"];
 const NEW_SLIP_FIELDS = {
  pay: ["actor", "verb", "receiver", "amount", "from", "note"],
  transfer: ["actor", "verb", "receiver", "amount", "from", "note"],
  lend: ["actor", "verb", "receiver", "amount", "note"],
  borrow: ["actor", "verb", "receiver", "amount", "note"],
  deposit: ["actor", "verb", "receiver", "amount", "note"],
  request: ["actor", "verb", "receiver", "amount", "note"]
 };
 function syncNewSlipFields(cmd) {
  if (!NEW_SLIP_FIELDS[cmd]) cmd = "pay";
  const cmdInput = $("#slip-command"); if (cmdInput) cmdInput.value = cmd;
  $$("#modal-new-slip [data-slip-command]").forEach(b => b.classList.toggle("on", b.getAttribute("data-slip-command") === cmd));
  const allowed = NEW_SLIP_FIELDS[cmd];
  $$("#modal-new-slip [data-slip-field]").forEach(el => { el.hidden = !allowed.includes(el.getAttribute("data-slip-field")); });
  const submit = $("#slip-submit"); if (submit) submit.innerHTML = svgIcon("check");
  if (cmd !== "pay" && cmd !== "transfer") { const box = $("#slip-route"); if (box) { box.hidden = true; box.innerHTML = ""; } }
 }
 function updateNewSlipRoute() {
  const box = $("#slip-route");
  if (!box) return;
  const cmd = val("slip-command") || "pay";
  if (cmd !== "pay" && cmd !== "transfer") { box.hidden = true; box.innerHTML = ""; return; }
  const fromRef = val("slip-from"), toRef = val("slip-receiver").trim();
  const from = getAccount(fromRef), to = getAccount(toRef);
  box.classList.remove("unlinked");
  if (!from || !to || from === to) { box.hidden = true; box.innerHTML = ""; return; }
  if (from.currency !== to.currency) { box.hidden = true; box.innerHTML = ""; return; }
  const hops = findRoute(accountAddr(from), accountAddr(to));
  if (hops && hops.length === 1) { box.hidden = true; box.innerHTML = ""; return; }
  if (hops && hops.length > 1) {
   box.hidden = false;
   box.innerHTML = '<div class="route-head"><span>Proposed route</span><span class="muted">' + hops.length + ' steps</span></div>' +
    '<div class="route-steps">' + hops.map((h, i) => '<div class="route-step"><span>' + (i + 1) + '. ' + esc(h.from.id) + ' → ' + esc(h.to.id) + '</span><span class="step-kind">Move</span></div>').join("") + '</div>';
   return;
  }
  box.hidden = false;
  box.classList.add("unlinked");
  box.innerHTML = '<div class="route-head"><span>No link between these accounts</span><button type="button" class="btn small" data-action="quick-link" data-from="' + esc(accountAddr(from)) + '" data-to="' + esc(accountAddr(to)) + '">Link accounts</button></div>';
 }
 function populate(name, opts) {
  opts = opts || {};
  const my = state.accounts;
  if (name === "new-slip") {
   const cmd = NEW_SLIP_COMMANDS.includes(opts.command) ? opts.command : "pay";
   let dl = $("#slip-who-list");
   if (!dl) {
    dl = document.createElement("datalist");
    dl.id = "slip-who-list";
    const form = $("#modal-new-slip form");
    if (form) form.appendChild(dl);
   }
   ["slip-actor", "slip-receiver", "slip-from"].forEach(id => { const el = document.getElementById(id); if (el) el.setAttribute("list", "slip-who-list"); });
   dl.innerHTML = my.map(a => '<option value="' + esc(accountAddr(a)) + '"></option>').join("");
   setVal("slip-actor", opts.actor || opts.party || "I");
   setVal("slip-from", opts.from);
   setVal("slip-receiver", opts.receiver || opts.to || opts.account);
   setVal("slip-amount", opts.amount); setVal("slip-note", opts.note);
   syncNewSlipFields(cmd);
   updateNewSlipRoute();
  }
 }
 // ===== Modals =====
 // ===== Zoom + 3D flip: the clicked calendar slip / account tile (front = summary) zooms up and flips to its detail (back) =====
 let flipSource = null, flipStage = null, iconPickerEl = null;
 document.addEventListener("click", e => {
  if (suppressClick) return;
  const t = e.target;
  const paper = t.closest && t.closest(".paper[data-paper]");
  const tile = !paper && t.closest && t.closest('#accounts-grid a.picto-box[data-drag-kind="account"]');
  if (paper && !paper.closest(".cal-ghost")) flipSource = { kind: "slip", el: paper, rect: paper.getBoundingClientRect(), clone: paper.cloneNode(true), at: Date.now() };
  else if (tile && !sortMode && !accountModalOpen()) { flipSource = { kind: "account", el: tile, rect: tile.getBoundingClientRect(), clone: tile.cloneNode(true), at: Date.now() }; liftTile(tile.getAttribute("data-drag-id")); }
 }, true);
 let flipLive = null;
 function clearFlipStage() {
  if (flipStage) { flipStage.remove(); flipStage = null; }
  if (flipLive) {
   const f = flipLive; flipLive = null;
   if (f.face) f.face.remove();
   f.el.style.transition = ""; f.el.style.transform = "";
   f.el.classList.remove("flip-live");
   f.extras.forEach(n => { n.style.transition = ""; n.style.opacity = ""; });
  }
  $$(".modal.flip-away").forEach(m => { m.classList.remove("flip-away"); m.classList.add("flip-done"); });
 }
 function runFlipOpen(kind) {
  const src = flipSource; flipSource = null;
  if (!src || src.kind !== kind || Date.now() - src.at > 1500) return;
  if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const modal = $("#modal-detail");
  if (!modal.classList.contains("open")) return;
  const el = kind === "slip" ? modal.querySelector(".hw-slip.hw-top") : modal.querySelector(".modal-card");
  if (!el) return;
  const keepBlur = !!(flipClose && flipClose.cycle && flipCycleOpening);
  clearFlipStage();
  if (!keepBlur) modal.classList.remove("flip-done");
  const rest = kind === "slip" ? " rotate(-0.65deg)" : "";
  el.style.transition = "none";
  el.style.transform = kind === "slip" ? "rotate(-0.65deg)" : "none";
  const from = src.rect, to = el.getBoundingClientRect();
  if (!to.width || !to.height || !from.width || !from.height) { el.style.transform = ""; el.style.transition = ""; return; }
  const face = document.createElement("div");
  face.className = "flip-back-face flip-back-" + kind;
  face.setAttribute("aria-hidden", "true");
  const fc = src.clone;
  fc.removeAttribute("id"); fc.removeAttribute("tabindex");
  fc.style.setProperty("width", from.width + "px", "important"); fc.style.setProperty("height", from.height + "px", "important");
  fc.style.setProperty("transform", "scale(" + (to.width / from.width) + "," + (to.height / from.height) + ")", "important");
  face.appendChild(fc);
  el.appendChild(face);
  el.classList.add("flip-live");
  const extras = kind === "slip" ? [...modal.querySelectorAll(".hw-stack .hw-slip:not(.hw-top)"), ...modal.querySelectorAll(".hw-nav-btn")] : [];
  extras.forEach(n => { n.style.transition = "none"; n.style.opacity = "0"; });
  if (!keepBlur) modal.classList.add("flip-blur");
  const dx = (from.left + from.width / 2) - (to.left + to.width / 2), dy = (from.top + from.height / 2) - (to.top + to.height / 2);
  const sx = from.width / to.width, sy = from.height / to.height;
  const start = "translate(" + dx + "px," + dy + "px) scale(" + sx + "," + sy + ") rotateY(180deg)";
  const end = "translate(0px,0px) scale(1,1) rotateY(0deg)" + rest;
  el.style.transform = start;
  void el.offsetWidth;
  void face.offsetWidth;
  flipLive = { el, face, extras, kind, started: false, end };
  let finished = false;
  const finish = () => {
   if (finished || !flipLive || flipLive.el !== el) return;
   finished = true;
   flipLive = null;
   face.remove();
   el.style.transition = "none";
   el.style.transform = "";
   el.classList.remove("flip-live");
   extras.forEach(n => { n.style.transition = ""; n.style.opacity = ""; });
   modal.classList.add("flip-done");
   setTimeout(() => { el.style.transition = ""; }, 60);
  };
  startFlipLive();
  el.addEventListener("transitionend", ev => { if (ev.target === el && ev.propertyName === "transform") finish(); });
  setTimeout(finish, 1100);
 }
 function startFlipLive() {
  if (!flipLive || flipLive.started) return;
  const f = flipLive; f.started = true;
  const el = f.el, extras = f.extras;
  const end = f.end;
  requestAnimationFrame(() => requestAnimationFrame(() => {
   if (!flipLive || flipLive.el !== el) return;
   el.style.transition = "transform 680ms cubic-bezier(0.22, 1, 0.36, 1)";
   el.style.transform = end;
   extras.forEach(n => { n.style.transition = "opacity 320ms ease-out 260ms"; n.style.opacity = "1"; });
  }));
 }
 function closeModals() {
  cancelStackWalk();
  closeIconPicker();
  if (liftedSlipIdxs) { liftedSlipIdxs = null; syncLiftedSlips(); }
  $("#modal-detail").classList.remove("slip-closing", "account-mode");
  const keepCycleClose = !!(flipClose && flipClose.cycle && flipCycleOpening);
  if (!keepCycleClose) {
   if (!flipClose) dropLiftedTile();
   if (flipClose) { const f = flipClose; flipClose = null; if (f.stage) f.stage.remove(); if (f.tile) f.tile.style.visibility = ""; liftedAddr = ""; syncLiftedTile(); $("#modal-detail").classList.remove("flip-closing", "flip-cycle"); }
   $$(".modal.flip-done").forEach(m => m.classList.remove("flip-done"));
  }
  if (!flipLive && !$("#modal-detail").classList.contains("flip-away")) clearFlipStage();
  view = null; $$(".modal.open").forEach(m => m.classList.remove("open", "slip-mode", "rank-mode"));
 }
 function clearHash() { routeHash = ""; }
 // The slips log is never written to the URL (it lives in localStorage) and modal routes live in memory (routeHash).
 // The query string only carries visual view settings (see view URL state).
 let routeHash = "";
 function cleanUrl() { syncViewUrl(true); }
 function goHash(h) { routeHash = h || ""; route(); }
 function stepAccount(dir) {
  const list = [...document.querySelectorAll('#accounts-grid a.picto-box[data-drag-kind="account"]')].map(t => t.getAttribute("data-drag-id")).filter(Boolean);
  if (list.length < 2 || !view) return;
  const cur = String(view.arg || "").toLowerCase();
  let i = list.findIndex(x => x.toLowerCase() === cur);
  if (i < 0) { const acc = getAccount(view.arg); if (acc) i = list.findIndex(x => x.toLowerCase() === accountAddr(acc).toLowerCase()); }
  const next = list[((i < 0 ? 0 : i + dir) + list.length) % list.length];
  if (flipClose) { flipClose.next = next; return; }
  if (flipLive && flipLive.kind === "account") clearFlipStage();
  if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return openAccountDetail(next);
  closeAccountAnimated(next);
 }
 // ===== Reverse 3D flip: closing an account modal flies the card back onto its tile (mirror of runFlipOpen) =====
 // The close flyer lives inside #modal-detail so its cloned card keeps the modal styling.
 let flipClose = null, forceAccountFlip = false, liftedAddr = "", flipCycleOpening = false;
 function syncLiftedTile() {
  $$('#accounts-grid a.picto-box[data-drag-kind="account"]').forEach(t => {
   const on = !!liftedAddr && String(t.getAttribute("data-drag-id") || "").toLowerCase() === liftedAddr;
   if (on) { if (t.style.visibility !== "hidden") t.style.visibility = "hidden"; }
   else if (t.style.visibility === "hidden" && !(flipClose && flipClose.tile === t)) t.style.visibility = "";
  });
 }
 function liftTile(addr) { liftedAddr = String(addr || "").toLowerCase(); syncLiftedTile(); }
 function dropLiftedTile() { liftedAddr = ""; syncLiftedTile(); }
 const accountModalOpen = () => { const md = $("#modal-detail"); return !!(view && view.key === "account" && md && md.classList.contains("open")); };
 function tileForAccount(addr) {
  const want = String(addr || "").toLowerCase();
  return [...document.querySelectorAll('#accounts-grid a.picto-box[data-drag-kind="account"]')].find(t => String(t.getAttribute("data-drag-id") || "").toLowerCase() === want) || null;
 }
 function continueFlipCycle(next) {
  if (!next || !getAccount(next) || !accountModalOpen()) return;
  const cur = getAccount(view.arg);
  if (cur && accountAddr(cur).toLowerCase() === String(next).toLowerCase()) return;
  if (flipClose) { flipClose.next = next; return; }
  if (flipLive && flipLive.kind === "account") { setTimeout(() => continueFlipCycle(next), 40); return; }
  closeAccountAnimated(next);
 }
 function finishFlipClose() {
  if (!flipClose) return;
  const f = flipClose; flipClose = null;
  if (f.stage) f.stage.remove();
  const md = $("#modal-detail");
  if (f.cycle) {
   if (f.tile) f.tile.style.visibility = "";
   md.classList.remove("flip-cycle");
   syncLiftedTile();
   if (f.next) continueFlipCycle(f.next);
   return;
  }
  liftedAddr = "";
  if (f.tile) f.tile.style.visibility = "";
  syncLiftedTile();
  md.classList.remove("flip-closing", "flip-done", "flip-blur", "flip-cycle");
  if (f.next && getAccount(f.next)) {
   const nt = tileForAccount(f.next);
   view = null;
   if (nt) flipSource = { kind: "account", el: nt, rect: nt.getBoundingClientRect(), clone: nt.cloneNode(true), at: Date.now() };
   forceAccountFlip = true;
   openAccountDetail(f.next);
   forceAccountFlip = false;
   return;
  }
  closeAndClear();
 }
 function closeAccountAnimated(nextAddr) {
  if (flipClose) return;
  const md = $("#modal-detail");
  if (!accountModalOpen() || (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches)) return closeAndClear();
  if (flipLive) clearFlipStage();
  const card = md.querySelector(".modal-card");
  const tile = tileForAccount(view.arg);
  if (!card || !tile) return closeAndClear();
  const from = card.getBoundingClientRect(), to = tile.getBoundingClientRect();
  if (!from.width || !from.height || !to.width || !to.height) return closeAndClear();
  const stage = document.createElement("div");
  stage.className = "flip-stage flip-close-stage";
  stage.setAttribute("aria-hidden", "true");
  stage.style.left = from.left + "px"; stage.style.top = from.top + "px";
  stage.style.width = from.width + "px"; stage.style.height = from.height + "px";
  const inner = document.createElement("div");
  inner.className = "flip-inner";
  const front = document.createElement("div");
  front.className = "flip-face flip-front";
  const srcBody = card.querySelector(".modal-body"), srcCardScroll = card.scrollTop;
  const bodyScroll = srcBody ? srcBody.scrollTop : 0;
  const cardClone = card.cloneNode(true);
  cardClone.removeAttribute("id");
  cardClone.querySelectorAll("[id]").forEach(n => n.removeAttribute("id"));
  cardClone.style.setProperty("transform", "none", "important");
  front.appendChild(cardClone);
  const back = document.createElement("div");
  back.className = "flip-face flip-back";
  const tileClone = tile.cloneNode(true);
  tileClone.removeAttribute("id");
  tileClone.style.removeProperty("visibility");
  tileClone.style.setProperty("width", to.width + "px", "important"); tileClone.style.setProperty("height", to.height + "px", "important");
  tileClone.style.setProperty("transform", "scale(" + (from.width / to.width) + "," + (from.height / to.height) + ")", "important");
  back.appendChild(tileClone);
  inner.appendChild(front); inner.appendChild(back);
  const cloneBody = cardClone.querySelector(".modal-body");
  stage.appendChild(inner);
  md.appendChild(stage); // inside #modal-detail so every #modal-detail / .modal scoped style applies to the flyer
  cardClone.scrollTop = srcCardScroll; if (cloneBody) cloneBody.scrollTop = bodyScroll;
  const cycleNext = typeof nextAddr === "string" && !!nextAddr && !!getAccount(nextAddr) && !!tileForAccount(nextAddr) ? nextAddr : "";
  if (cycleNext) {
   // Keep the backdrop blurred while the old card flies home and the next card opens underneath it.
   md.classList.add("flip-done", "flip-cycle");
  } else {
   md.classList.remove("flip-blur");
   md.classList.add("flip-done", "flip-closing");
  }
  const tileVis = tile.style.visibility;
  tile.style.visibility = "hidden";
  flipClose = { stage, inner, tile, tileVis, next: "", cycle: !!cycleNext };
  const dx = (to.left + to.width / 2) - (from.left + from.width / 2), dy = (to.top + to.height / 2) - (from.top + from.height / 2);
  const end = "translate(" + dx + "px," + dy + "px) scale(" + (to.width / from.width) + "," + (to.height / from.height) + ") rotateY(180deg)";
  inner.style.transform = "translate(0px,0px) scale(1,1) rotateY(0deg)";
  void inner.offsetWidth;
  requestAnimationFrame(() => requestAnimationFrame(() => {
   if (!flipClose || flipClose.inner !== inner) return;
   inner.style.transition = "transform 560ms cubic-bezier(0.3, 0.1, 0.2, 1)";
   inner.style.transform = end;
  }));
  inner.addEventListener("transitionend", ev => { if (ev.target === inner && ev.propertyName === "transform") finishFlipClose(); });
  setTimeout(() => { if (flipClose && flipClose.inner === inner) finishFlipClose(); }, 1100);
  if (cycleNext) {
   const nt = tileForAccount(cycleNext);
   flipSource = { kind: "account", el: nt, rect: nt.getBoundingClientRect(), clone: nt.cloneNode(true), at: Date.now() };
   flipCycleOpening = true;
   forceAccountFlip = true;
   try { openAccountDetail(cycleNext); } finally { flipCycleOpening = false; forceAccountFlip = false; }
  }
 }
 function closeAndClear() { if (rawCapture || slipClosing) return; if (slipModalOpen() && closeSlipAnimated()) return; slipDayScope = ""; closeModals(); clearHash(); releaseDropQueue(); }
 // ===== URL state: every form field in an open view is mirrored into the hash =====
 // Param names per view. Values equal to the view's defaults are left out of the URL.
 const FIELDS = {
  "new-slip": { command: "slip-command", actor: "slip-actor", amount: "slip-amount", from: "slip-from", receiver: "slip-receiver", note: "slip-note" },
 };
 let view = null, viewDefaults = {};
 const snapshot = key => { const out = {}, f = FIELDS[key] || {}; Object.keys(f).forEach(k => { out[k] = val(f[k]); }); return out; };
 function applyFieldParams(key, params) {
  const f = FIELDS[key];
  if (!f || !params) return;
  Object.keys(f).forEach(k => {
   if (!Object.prototype.hasOwnProperty.call(params, k)) return;
   const el = document.getElementById(f[k]);
   if (!el) return;
   let v = params[k];
   if (el.tagName === "SELECT" && !Array.from(el.options).some(o => o.value === v)) {
    // Allow a bare account id (from=checking) when it matches exactly one account.
    const acc = getAccount(v);
    if (!acc) return;
    v = accountAddr(acc);
   }
   el.value = v;
  });
 }
 function syncUrl() {
  if (!view) return;
  const cur = snapshot(view.key), parts = [];
  Object.keys(cur).forEach(k => { if (cur[k] !== "" && cur[k] !== viewDefaults[k]) parts.push(encodeURIComponent(k) + "=" + encodeURIComponent(cur[k])); });
  const hash = "#" + view.path + (view.arg ? "/" + view.arg : "") + (parts.length ? "?" + parts.join("&") : "");
  routeHash = hash;
 }
 function openNewSlip(command, opts) {
  opts = opts || {};
  const cmd = NEW_SLIP_COMMANDS.includes(command) ? command : (NEW_SLIP_COMMANDS.includes(opts.command) ? opts.command : "pay");
  const o = Object.assign({}, opts, { command: cmd });
  openModal("new-slip", o, { path: "new-slip", arg: cmd, key: "new-slip" });
 }
 function openModal(name, opts, v) {
  closeModals();
  $("#modal-detail").classList.remove("wide", "slip-mode", "rank-mode", "account-mode");
  const el = document.getElementById("modal-" + name);
  if (!el) return;
  v = v || { path: name, arg: "", key: name };
  const form = el.querySelector("form");
  if (form) form.reset();
  populate(name, {});
  viewDefaults = snapshot(v.key);
  if (opts && Object.keys(opts).length) { populate(name, opts); applyFieldParams(v.key, opts); }
  view = v;
  syncUrl();
  if (name === "new-slip") { syncNewSlipFields(val("slip-command") || "pay"); updateNewSlipRoute(); }
  initRawForm(form);
  el.classList.add("open");
  const field = el.querySelector("input:not([type=hidden]), select");
  if (field && name !== "detail") setTimeout(() => field.focus(), 40);
 }
 function setActiveNav(name) { $$("[data-nav]").forEach(a => a.classList.toggle("active", a.dataset.nav === name)); }
 // ===== Instant create account =====
 function createAccountNow() {
  const taken = x => state.accounts.some(a => a.id.toLowerCase() === x.toLowerCase());
  let id = "untitled";
  for (let k = 2; taken(id); k++) id = "untitled" + k;
  const addr = accountAddr({ id });
  closeModals();
  clearHash();
  append({ command: "createAccount", id });
 }
 // ===== Account detail: click id or currency to edit inline =====
 function startInlineEdit(btn, mode) {
  const a = getAccount(btn.getAttribute("data-account"));
  if (!a) return;
  const addr = accountAddr(a), isCurrency = mode === "currency";
  const okRe = isCurrency ? /^[A-Za-z0-9]{2,12}$/ : ID_RE;
  const input = document.createElement("input");
  input.className = "acct-name-input" + (isCurrency ? " acct-cur-input" : "");
  input.value = isCurrency ? (a.currency || "USD") : a.id;
  input.setAttribute("aria-label", isCurrency ? "Account currency" : "Account id");
  input.spellcheck = false;
  input.autocomplete = "off";
  input.setAttribute("data-id-pattern", isCurrency ? "alnum" : "accountid");
  btn.replaceWith(input);
  let done = false;
  const restore = () => { done = true; openAccountDetail(accountAddr(a)); };
  const save = () => {
   if (done) return;
   let nv = input.value.trim();
   if (isCurrency) nv = nv ? nv.toUpperCase() : "USD";
   const curVal = isCurrency ? (a.currency || "USD") : a.id;
   if (nv === curVal) return restore();
   if (!okRe.test(nv)) { input.focus(); return; }
   if (isCurrency) {
    done = true;
    append({ command: "updateAccount", account: addr, currency: nv });
    return openAccountDetail(accountAddr(a));
   }
   const newAddr = nv;
   if (state.accounts.some(x => x !== a && accountAddr(x).toLowerCase() === newAddr.toLowerCase())) { input.focus(); return; }
   done = true;
   append({ command: "updateAccount", account: addr, id: nv });
   const fresh = getAccount(newAddr);
   if (!fresh) return restore();
   openAccountDetail(accountAddr(fresh));
  };
  input.addEventListener("keydown", e => {
   if (e.key === "Enter") { e.preventDefault(); save(); }
   else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); restore(); }
  });
  input.addEventListener("blur", save);
  input.focus();
  input.select();
 }
 // ===== Detail views =====
 function closeIconPicker() { if (iconPickerEl) { iconPickerEl.remove(); iconPickerEl = null; } }
 function openIconPicker(addr) {
  const a = getAccount(addr);
  if (!a) return;
  closeIconPicker();
  const cur = accountIcon(a);
  const wrap = document.createElement("div");
  wrap.className = "icon-pick-wrap";
  wrap.setAttribute("data-icon-picker", "");
  wrap.innerHTML = '<div class="icon-pick-pop" role="dialog" aria-label="Choose account icon"><div class="icon-pick-title">Choose icon</div><div class="icon-pick">' +
   Object.keys(ICONS).map(k => '<button type="button" class="icon-opt' + (k === cur ? " on" : "") + '" data-action="set-icon" data-account="' + esc(addr) + '" data-icon="' + esc(k) + '" title="' + esc(k) + '">' + svgIcon(k) + '<span>' + esc(k) + '</span></button>').join("") +
   "</div></div>";
  wrap.addEventListener("click", ev => { if (ev.target === wrap) { ev.preventDefault(); ev.stopPropagation(); closeIconPicker(); } });
  $("#modal-detail").appendChild(wrap);
  iconPickerEl = wrap;
  const curBtn = wrap.querySelector(".icon-opt.on") || wrap.querySelector(".icon-opt");
  if (curBtn) curBtn.focus();
 }
 function openAccountDetail(id) {
  const a = getAccount(id);
  if (!a) return;
  const addr = accountAddr(a), ico = accountIcon(a);
  const tags = a.tags || [];
  const tagsHtml = tags.length ? '<span class="tag-list">' + tags.map(tg => '<span class="tag-pill">' + esc(tg) + '</span>').join("") + '</span>' : '';
  $("#detail-title").innerHTML =
   '<button type="button" class="acct-ico-btn" data-action="pick-icon" data-account="' + esc(addr) + '" title="Choose icon" aria-label="Choose icon">' + svgIcon(ico) + '</button>' +
   '<span class="acct-addr"><button type="button" class="acct-name-btn" data-action="acct-rename" data-account="' + esc(addr) + '" title="Rename">' + esc(a.id) + '</button></span>' + homepageLinkHtml(a);
  const cur = a.currency || "USD";
  const last4 = String(a.number || "").replace(/\D/g, "").slice(-4);
  const heroBits = [];
  if (last4) heroBits.push("•• " + esc(last4));
  const heroHtml = '<div class="detail-hero"><div class="detail-big">' + formatMoney(a.balance, cur) + '</div>' + (heroBits.length ? '<div class="muted">' + heroBits.join(" · ") + "</div>" : "") + '</div>';
  const acctKey = addr.toLowerCase(), nowMs = Date.now();
  const recent = state.slips.filter(t => {
   const from = String(t.from || "").toLowerCase(), to = String(t.to || "").toLowerCase();
   return (from === acctKey || to === acctKey) && (Number(t.ts) || 0) <= nowMs;
  }).sort((x, y) => (Number(y.ts) || 0) - (Number(x.ts) || 0)).slice(0, 7);
  const recentHtml = recent.length ? '<div class="detail-sec"><div class="acct-tx-list">' +
   recent.map(t => {
    const m = txMeta(t), amt = Math.abs(Number(t.amount) || 0);
    const isFrom = String(t.from || "").toLowerCase() === acctKey, isTo = String(t.to || "").toLowerCase() === acctKey;
    let rel = m.sign;
    if (t.kind === "transfer") rel = isFrom ? -1 : isTo ? 1 : 0;
    else if (t.kind === "send") rel = isTo && !isFrom ? 1 : -1;
    else if (t.kind === "lend") rel = 1;
    else if (t.kind === "borrow") rel = -1;
    const sign = rel > 0 ? " pos" : rel < 0 ? " neg" : "";
    const amtTxt = (rel > 0 ? "+" : rel < 0 ? "−" : "") + formatMoney(amt, cur);
    return '<span class="acct-tx-amt' + sign + '">' + esc(amtTxt) + '</span><span class="acct-tx-what">' + esc(m.desc || t.note || t.kind || "Transaction") + '</span><span class="acct-tx-when">' + esc(agoLong(t.ts)) + "</span>";
   }).join("") + "</div></div>" : "";
  const actionsHtml = '<div class="detail-actions"><button type="button" class="btn ghost small" data-action="new-slip" data-account="' + esc(addr) + '" title="New slip" aria-label="New slip">' + svgIcon("plus") + '</button><button type="button" class="btn ghost small" data-action="view-account-slips" data-account="' + esc(addr) + '" title="See slips" aria-label="See slips"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="7" cy="7" r="4.8"/><path d="M10.8 10.8L14 14"/></svg></button><button type="button" class="btn ghost small" data-action="view-account-file" data-account="' + esc(addr) + '" title="See file" aria-label="See file">' + svgIcon("file") + '</button><button type="button" class="btn ghost small" data-action="edit-account" data-account="' + esc(addr) + '" title="Edit account" aria-label="Edit account">' + svgIcon("pencil") + '</button><button type="button" class="btn ghost small" data-action="close-account" data-account="' + esc(addr) + '" title="Close account" aria-label="Close account">' + svgIcon("trash") + '</button></div>';
  $("#detail-body").innerHTML = heroHtml + tagsHtml + recentHtml + actionsHtml +
   '<div class="slide-close" id="slide-close" data-account="' + esc(addr) + '" hidden><span class="slide-fill"></span><span class="slide-label">Slide to confirm</span><span class="slide-thumb">→</span></div>';
  const reopen = view && view.path === "account";
  openModal("detail", null, { path: "account", arg: addr, key: "account" });
  $("#modal-detail").classList.add("account-mode");
  if (reopen && flipLive && flipLive.kind === "account") { flipLive.el.appendChild(flipLive.face); if (!flipLive.started) startFlipLive(); }
  else if (!reopen || forceAccountFlip) runFlipOpen("account");
  liftTile(addr);
 }
 function openAccountEdit(addr) {
  const a = getAccount(addr);
  if (!a) return;
  const rows = [
   ["id", a.id],
   ["currency", a.currency || "USD"],
   ["number", a.number || ""],
   ["icon", a.icon || ""],
   ["url", a.url || ""],
   ["tags", (a.tags || []).join(", ")]
  ].map(([k, v]) => k + " " + v).join("\n");
  $("#detail-body").innerHTML = '<div class="account-edit"><textarea id="account-edit-text" class="raw-tx" spellcheck="false" style="min-height:160px" aria-label="Account fields">' + esc(rows) + '</textarea><p id="account-edit-error" class="raw-err"></p><div class="detail-actions"><button type="button" class="btn primary small" data-action="account-edit-save" data-account="' + esc(addr) + '">Save</button><button type="button" class="btn ghost small" data-action="account-edit-cancel" data-account="' + esc(addr) + '">Cancel</button></div></div>';
  const ta = $("#account-edit-text");
  if (ta) ta.focus();
 }
 function saveAccountEdit(addr) {
  const a = getAccount(addr), ta = $("#account-edit-text"), err = $("#account-edit-error");
  if (!a || !ta) return;
  if (err) err.textContent = "";
  const t = parseBlock(ta.value), changes = {};
  ["id", "currency", "number", "icon", "url", "tags"].forEach(k => { if (Object.prototype.hasOwnProperty.call(t, k)) changes[k] = String(t[k] == null ? "" : t[k]).trim(); });
  const nid = changes.id != null ? changes.id : a.id;
  if (!ID_RE.test(nid)) { if (err) err.textContent = "Account id can be a single name or dot-separated parts."; return; }
  if (state.accounts.some(x => x !== a && x.id.toLowerCase() === nid.toLowerCase())) { if (err) err.textContent = "That account id is already in use."; return; }
  const cur = (changes.currency != null ? changes.currency : (a.currency || "USD")).toUpperCase();
  if (!/^[A-Za-z0-9]{2,12}$/.test(cur)) { if (err) err.textContent = "Currency should be 2–12 letters or numbers."; return; }
  const upd = { command: "updateAccount", account: accountAddr(a), id: nid, currency: cur, number: changes.number != null ? changes.number : (a.number || ""), icon: changes.icon != null ? changes.icon : (a.icon || ""), url: changes.url != null ? changes.url : (a.url || "") };
  if (changes.tags != null) upd.tags = parseTagList(changes.tags).join(",");
  append(upd);
  const fresh = getAccount(nid) || getAccount(addr) || a;
  openAccountDetail(accountAddr(fresh));
 }
 // ===== Forms =====
 const val = id => { const el = document.getElementById(id); return el ? el.value : ""; };
 function handleForm(name, form, dry) {
  if (dry) rawCapture = [];
  if (name === "new-slip") {
   const cmd = val("slip-command") || "pay";
   const amount = round2(parseFloat(val("slip-amount"))), note = val("slip-note").trim();
   const actorRaw = val("slip-actor").trim();
   const withActor = tx => { if (actorRaw && actorRaw.toLowerCase() !== "i") tx.actor = actorRaw; return tx; };
   if (!(amount > 0)) return;
   if (cmd === "pay" || cmd === "transfer") {
    const from = getAccount(val("slip-from"));
    let toRaw = val("slip-receiver").trim();
    const dest = getAccount(toRaw);
    if (!from) return;
    if (cmd === "transfer" && toRaw && !dest) return;
    if (cmd === "pay" && !ADDR_RE.test(toRaw)) return;
    if (dest === from) return;
    if (dest && dest.currency !== from.currency) return;
    if (from.balance < amount) return;
    if (cmd === "transfer" && !toRaw) {
     append(withActor({ command: "transfer", from: accountAddr(from), amount, note }));
     return closeAndClear();
    }
    if (dest) {
     const hops = findRoute(accountAddr(from), accountAddr(dest));
     if (!hops) return;
     const txs = hops.map(h => withActor({ command: h.kind, from: accountAddr(h.from), to: accountAddr(h.to), amount, note }));
     append.apply(null, txs);
     return closeAndClear();
    }
    append(withActor({ command: "pay", from: accountAddr(from), to: toRaw, amount, note }));
    return closeAndClear();
   }
   if (cmd === "deposit") {
    const acc = getAccount(val("slip-receiver"));
    if (!acc) return;
    const tx = withActor({ command: "deposit", account: accountAddr(acc), amount });
    if (note) tx.note = note;
    append(tx);
    return closeAndClear();
   }
   if (cmd === "borrow" || cmd === "lend") {
    const acc = getAccount(val("slip-receiver"));
    if (!acc) return;
    const tx = withActor({ command: cmd, amount });
    if (cmd === "borrow") tx.from = accountAddr(acc); else tx.to = accountAddr(acc);
    if (note) tx.note = note;
    append(tx);
    return closeAndClear();
   }
   if (cmd === "request") {
    const me = state.holder || state.owner || "You";
    const toRaw = val("slip-receiver").trim();
    const actorKey = actorRaw.toLowerCase();
    const selfNames = ["i", "me", "self", "you", String(state.owner || "").toLowerCase(), String(state.holder || "").toLowerCase()].filter(Boolean);
    const fromParty = actorRaw && !selfNames.includes(actorKey) ? actorRaw : (toRaw ? me : "Requester");
    const toParty = toRaw || me;
    append({ command: "request", from: fromParty, to: toParty, amount, note });
    return closeAndClear();
   }
  }
 }
 // ===== Commands =====
 function closeAccount(id) {
  const a = getAccount(id);
  if (!a) return;
  if (a.balance > 0.01) return;
   append({ command: "closeAccount", account: accountAddr(a) });
  closeAndClear();
 }
 function approveRequest(id) {
  const r = getRequest(id);
  if (!r || r.status !== "pending") return;
  if (requestWeReceive(r, state)) {
   const acc = state.accounts[0];
   if (!acc) return;
   append({ command: "approveRequest", request: id, account: accountAddr(acc) });
  } else {
   const acc = state.accounts.find(a => a.balance >= r.amount);
   if (!acc) return;
   append({ command: "approveRequest", request: id, from: accountAddr(acc) });
  }
  if (view && view.key === "requests") openRequestsModal();
 }
 function declineRequest(id) {
  const r = getRequest(id);
  if (!r || r.status !== "pending") return;
  append({ command: "declineRequest", request: id });
  if (view && view.key === "requests") openRequestsModal();
 }
 function createNewFile() {
  if (!confirm("Create a new Slips file? This replaces the current file in your browser.")) return;
  demoLoadSeq++;
  txLog = [{ command: "createFile", time: formatHumanTime(nowSec()), id: "noname" }];
  overrideSeed = true;
  refresh();
  closeAndClear();
 }
 function normalizeName(v) { return String(v == null ? "" : v).toLowerCase().replace(/[^a-z0-9]/g, ""); }
 function promptSetName() {
  const raw = prompt("Name", normalizeName(state.holder));
  if (raw === null) return;
  const name = normalizeName(raw);
  if (!name) return;
  append({ command: "setName", name });
 }
 // "Create from Demo" opens the demo picker; picking one loads that demo.
 function createFromDemo() { openDemoPicker(); }
 function openDemoPicker() {
  $("#detail-title").textContent = "Create from Demo";
  $("#detail-body").innerHTML = '<div class="demo-list">' + DEMOS.map(d =>
   '<button type="button" class="help-row demo-row" data-action="pick-demo" data-demo="' + d.id + '"><span class="demo-label">' + esc(d.label) + '</span><span class="demo-desc">' + esc(d.desc) + "</span></button>"
  ).join("") + "</div>";
  openModal("detail", null, { path: "demos", arg: "", key: "demos" });
 }
 function applyDemo(id, jump) {
  demoId = id;
  txLog = [];
  overrideSeed = false;
  refresh();
  closeAndClear();
  if (jump && jumpViewToDataIfEmpty()) render();
 }
 function loadDemo(id) {
  if (!isDemoId(id)) return;
  const seq = ++demoLoadSeq;
  const lazy = lazyDemoOf(id);
  if (!lazy || lazyDemoTexts[id] != null) return applyDemo(id, true);
  closeAndClear();
  loadLazyDemo(lazy).then(() => {
   if (seq !== demoLoadSeq) return;
   applyDemo(id, true);
  }, err => {
   if (seq !== demoLoadSeq) return;
   showImportErrorModal("Couldn’t load the " + lazy.label + " demo.", err && err.message ? err.message : "", false);
  });
 }
 function openWelcome() {
  openModal("welcome");
  view = { path: "welcome", arg: "", key: "welcome" };
 }
 // ===== History file view =====
 const EDIT_KEY = "slips.historyEditable";
 const isHistoryEditable = () => { try { return localStorage.getItem(EDIT_KEY) === "1"; } catch (e) { return false; } };
 const setHistoryEditable = on => { try { if (on) localStorage.setItem(EDIT_KEY,"1"); else localStorage.removeItem(EDIT_KEY); } catch (e) {} };
 let historyNewestFirst = true;
 let historyQuery = "";
 let historyFocus = -1;
 let historyTimer = null;
 function showHistoryError(msg) {
  const el = $("#history-error");
  if (!el) return;
  el.textContent = msg || "";
  el.style.display = msg ? "block" : "none";
 }
 function applyHistoryEdit(text, reversed) {
  let txs;
  try { txs = normalizeSlips(parseLogStrict(text)); }
  catch (e) { const msg = e.message || "Could not parse this slips file"; showHistoryError(msg); return msg; }
  if (reversed) txs.reverse();
  demoLoadSeq++;
  const prevLog = txLog, prevOverride = overrideSeed, prevState = state;
  txLog = txs;
  overrideSeed = true;
  try {
   refresh();
   showHistoryError("");
   return "";
  } catch (e) {
   txLog = prevLog;
   overrideSeed = prevOverride;
   state = prevState;
   const msg = e.message || "Could not replay this slips file";
   showHistoryError(msg);
   return msg;
  }
 }
 const VALID_COMMANDS = new Set(["createFile", "setName", "setState", "createAccount", "changeAccountOrder", "updateAccount", "closeAccount", "addLink", "removeLink", "addTag", "removeTag", "importSlips", "importStream", "deposit", "transfer", "pay", "borrow", "lend", "billDue", "incomeExpected", "request", "receive", "approveRequest", "declineRequest", "appraise"]);
 const AMOUNT_COMMANDS = new Set(["deposit", "transfer", "pay", "borrow", "lend", "billDue", "incomeExpected", "request", "receive"]);
 const BINARY_EXT_RE = /\.(mp4|mov|m4v|mkv|avi|webm|wmv|flv|mp3|wav|m4a|flac|ogg|png|jpe?g|gif|webp|heic|svg|bmp|ico|pdf|zip|gz|tar|dmg|pkg|exe|app|docx?|xlsx?|pptx?)$/i;
 const MAX_TX_FILE_BYTES = 50 * 1024 * 1024;
 function showImportErrorModal(message, detail, showExample) {
  $("#detail-title").textContent = "Couldn’t load slips file";
  $("#detail-body").innerHTML =
   '<p style="margin:0 0 10px">' + esc(message) + "</p>" +
   (detail ? '<p class="muted" style="font-size:13px;margin:0 0 12px">' + esc(detail) + "</p>" : "") +
   (showExample
    ? '<p class="muted" style="font-size:12.5px;margin:0 0 6px">A slips file is plain text with blocks separated by blank lines, each starting with <code>command</code>:</p>' +
      '<pre style="font-size:12px;line-height:1.45;background:var(--surface-2);padding:10px 12px;border-radius:10px;margin:0 0 14px;font-family:var(--mono);overflow:auto">command createFile\ndate 12/20/26 5:27am Hawaii\nid breckyunits\n\ncommand createAccount\nid bankofhawaii.checking</pre>'
    : "") +
   '<div class="detail-actions"><button class="btn small" data-action="close">Close</button></div>';
  openModal("detail");
 }
 function validateSlipsText(text) {
  const str = String(text || "");
  if (!str.trim()) return { error: "Nothing to load — the content is empty.", showExample: true };
  if (str.indexOf("\0") !== -1) return { error: "This looks like a binary file, not a plain-text slips file.", showExample: true };
  const sample = str.slice(0, 4000);
  let ctrl = 0;
  for (let i = 0; i < sample.length; i++) {
   const c = sample.charCodeAt(i);
   if (c < 9 || (c > 13 && c < 32)) ctrl++;
  }
  if (sample.length && ctrl / sample.length > 0.05) return { error: "This looks like a binary file, not a plain-text slips file.", showExample: true };
  const blocks = str.replace(/\r\n?/g, "\n").split(/\n[ \t]*\n/).map(parseBlock).filter(o => Object.keys(o).length);
  if (!blocks.length) return { error: "This does not look like a slips file.", showExample: true };
  const hasAnyCommand = blocks.some(o => o.command);
  if (!hasAnyCommand) return { error: "This does not look like a slips file.", detail: "No slip blocks started with a \"command\" line.", showExample: true };
  const errors = [];
  blocks.forEach((o, i) => {
   const num = i + 1;
   if (!o.command) { errors.push("Slip " + num + " is missing a \"command\" line."); return; }
   if (!VALID_COMMANDS.has(o.command)) { errors.push("Slip " + num + " has unknown command \"" + o.command + "\"."); return; }
   if (AMOUNT_COMMANDS.has(o.command) && o.amount !== undefined && o.amount !== "") {
    const amt = Number(o.amount);
    if (!isFinite(amt) || amt <= 0) errors.push("Slip " + num + " (" + o.command + ") has an invalid amount \"" + o.amount + "\".");
   }
  });
  if (errors.length) {
   const summary = errors.slice(0, 3).join(" ") + (errors.length > 3 ? " (+" + (errors.length - 3) + " more)" : "");
   return { error: "Found " + (errors.length === 1 ? "an error" : errors.length + " errors") + " in the slips content.", detail: summary, showExample: false };
  }
  try { replay(blocks); }
  catch (e) { return { error: "Could not replay these slips.", detail: e.message || String(e), showExample: false }; }
  return { txs: blocks };
 }
 // ===== Merge imported slips files into the current bank: simple append (no dedupe), one createFile, chronological order =====
 const slipTs = t => { const ts = parseTime(t.time, NaN); return typeof ts === "number" && isFinite(ts) ? ts : 0; };
 // Stable chronological sort; createFile stays first; a setup slip never lands after a later-written slip that depends on it.
 function sortSlipsChrono(list) {
  const head = [];
  const rest = [];
  for (let i = 0; i < list.length; i++) {
   const t = list[i];
   if (t.command === "createFile") { if (!head.length) head.push(t); }
   else rest.push({ t, i, ts: slipTs(t) });
  }
  rest.sort((a, b) => (a.ts - b.ts) || (a.i - b.i));
  const fid = cleanOwner((state && state.owner) || "breckyunits").toLowerCase();
  const fidPrefix = fid ? fid + "." : "";
  const created = new Set();
  const firstRef = new Map();
  const insertBefore = new Map();
  const moved = new Set();
  const noteRef = (raw, q) => {
   const ref = String(raw || "").trim().toLowerCase();
   if (!ref) return;
   if (!created.has(ref) && !firstRef.has(ref)) firstRef.set(ref, q);
   if (fidPrefix && ref.startsWith(fidPrefix)) {
    const short = ref.slice(fidPrefix.length);
    if (short && !created.has(short) && !firstRef.has(short)) firstRef.set(short, q);
   }
  };
  // Pull a createAccount ahead of any earlier-sorted slip that uses that account (excluding links), unless already created earlier.
  for (let k = 0; k < rest.length; k++) {
   const t = rest[k].t;
   if (t.command === "createAccount") {
    const key = String(t.id || "").trim().toLowerCase();
    if (!key) continue;
    if (!created.has(key)) {
     const target = firstRef.get(key);
     if (target != null && target < k) {
      let bucket = insertBefore.get(target);
      if (!bucket) { bucket = []; insertBefore.set(target, bucket); }
      bucket.push(t);
      moved.add(k);
     }
     created.add(key);
    }
   } else if (t.command !== "addLink" && t.command !== "removeLink") {
    if (t.account) noteRef(t.account, k);
    if (t.from) noteRef(t.from, k);
    if (t.to) noteRef(t.to, k);
   }
  }
  if (!moved.size) return head.concat(rest.map(x => x.t));
  const out = head.slice();
  for (let k = 0; k < rest.length; k++) {
   const ins = insertBefore.get(k);
   if (ins) for (let j = 0; j < ins.length; j++) out.push(ins[j]);
   if (!moved.has(k)) out.push(rest[k].t);
  }
  return out;
 }
 function mergeSlips(incoming) {
  incoming = normalizeSlips(incoming);
  const base = fullLog();
  const hasCreateFile = base.some(t => t.command === "createFile");
  const added = [];
  let keptCreateFile = hasCreateFile;
  incoming.forEach(raw => {
   const t = Object.assign({}, raw);
   if (t.command === "createFile") {
    if (keptCreateFile) return;
    keptCreateFile = true;
   }
   added.push(t);
  });
  // Accounts referenced by appended slips that do not exist (and have no createAccount) would be dropped by replay: create them first.
  const ownIds = new Set(state.accounts.map(a => a.id.toLowerCase()));
  added.forEach(t => { if (t.command === "createAccount" && t.id) ownIds.add(String(t.id).trim().toLowerCase()); });
  const cf = added.find(t => t.command === "createFile" && t.id);
  const fid = cleanOwner(cf ? cf.id : ((state && state.owner) || "breckyunits")).toLowerCase();
  const synth = [];
  const refsOf = t => {
   if (/^(deposit|receive|incomeExpected|borrow|lend|addTag|removeTag|updateAccount|closeAccount|appraise)$/.test(t.command)) return [t.account];
   if (/^(pay|billDue|approveRequest)$/.test(t.command)) return [t.from];
   if (/^(transfer|addLink|removeLink)$/.test(t.command)) return [t.from, t.to];
   return [];
  };
  added.forEach(t => refsOf(t).forEach(ref => {
   ref = String(ref || "").trim();
   if (!ref) return;
   const idl = ref.toLowerCase();
   if (ownIds.has(idl)) return;
   let id = ref;
   if (fid && idl.startsWith(fid + ".")) {
    const restId = ref.slice(fid.length + 1);
    if (ownIds.has(restId.toLowerCase())) return;
    id = restId;
   }
   if (!ID_RE.test(id) || ownIds.has(id.toLowerCase())) return;
   ownIds.add(id.toLowerCase());
   const ts = slipTs(t);
   synth.push({ command: "createAccount", time: formatHumanTime((ts || Date.now()) - 60000), id });
  }));
  return { merged: sortSlipsChrono(base.concat(synth, added)), added: synth.length + added.length };
 }
 // Date jump: when data lands on a page that had no transaction slips (only setup slips, or the welcome screen),
 // and none of the transactions fall in the shown period, move to the most recent month that has transactions.
 // Board and range stay the same. Pages that already had transactions keep their view.
 function jumpViewToDataIfEmpty() {
  if (!state || !state.slips.length) return false;
  const win = calVisibleWindow(), a = win[0].getTime(), b = win[1].getTime();
  let latest = -Infinity;
  for (let i = 0; i < state.slips.length; i++) {
   const ts = state.slips[i].ts;
   if (ts >= a && ts <= b) return false;
   if (ts > latest) latest = ts;
  }
  const d = new Date(latest);
  calYear = d.getFullYear();
  calMonth = d.getMonth();
  keptImportCal = "";
  return true;
 }
 // Importing only changes the data. Keep the current board, period, map area, and scroll positions.
 function preservingImportView(fn) {
  if (importView) return fn();
  const selectors = ["#accounts-grid", "#chart-wrap .cal-scene:not(.cal-ghost) .map-scroll", "#modal-detail", "#modal-detail .modal-card", "#detail-body", "#history-log"];
  const scrolls = [];
  selectors.forEach(sel => {
   const el = $(sel);
   if (el) scrolls.push({ sel: sel, el: el, top: el.scrollTop, left: el.scrollLeft });
  });
  const winX = window.scrollX, winY = window.scrollY, bodyX = document.body.scrollLeft, bodyY = document.body.scrollTop;
  const before = { range: calRange, year: calYear, month: calMonth };
  const prevMap = calBoardMode === "map" && (mapZoom === "state" || mapZoom === "city") ? renderedMap : null;
  keptImportCal = calViewKey();
  if (prevMap && prevMap.key === mapViewKey()) keptImportMap = prevMap;
  importView = true;
  try { return fn(); }
  finally {
   importView = null;
   calRange = before.range; calYear = before.year; calMonth = before.month;
   scrolls.forEach(o => {
    const el = o.el.isConnected ? o.el : $(o.sel);
    if (el) {
     if (el.scrollTop !== o.top) el.scrollTop = o.top;
     if (el.scrollLeft !== o.left) el.scrollLeft = o.left;
    }
   });
   if (document.body.scrollLeft !== bodyX) document.body.scrollLeft = bodyX;
   if (document.body.scrollTop !== bodyY) document.body.scrollTop = bodyY;
   if (window.scrollX !== winX || window.scrollY !== winY) window.scrollTo(winX, winY);
  }
 }
 function importSlipsText(text, labelText) {
  const wasEmpty = !state.slips.length;
  const r = preservingImportView(() => mergeImportedSlipsText(text, labelText));
  if (wasEmpty && jumpViewToDataIfEmpty()) render();
  return r;
 }
 function mergeImportedSlipsText(text, labelText) {
  demoLoadSeq++;
  const res = validateSlipsText(text);
  if (res.error) { showImportErrorModal(res.error, res.detail, res.showExample); return; }
  const prevLog = txLog, prevOverride = overrideSeed;
  const m = mergeSlips(res.txs);
  overrideSeed = true;
  txLog = m.merged;
  try { refresh(); }
  catch (e) { txLog = prevLog; overrideSeed = prevOverride; refresh(); showImportErrorModal("Could not merge these slips.", e.message || String(e), false); return; }
  if (view && view.key === "import") closeAndClear();
  else if (view && view.key === "history") fillHistoryBody();
  const welcomeModal = $("#modal-welcome");
  if (welcomeModal && welcomeModal.classList.contains("open")) closeAndClear(); // same as CSV imports: show the imported slips
 }
 function importSlipsFile(file) {
  if (!file) return;
  const mime = String(file.type || "").toLowerCase();
  const name = file.name || "file";
  if (mime && (mime.startsWith("video/") || mime.startsWith("audio/") || mime.startsWith("image/") || mime === "application/pdf" || mime.includes("zip") || mime.includes("octet-stream")) && !/\.(scroll|txt)$/i.test(name)) {
   const kind = mime.startsWith("video/") ? "a video" : mime.startsWith("audio/") ? "an audio" : mime.startsWith("image/") ? "an image" : mime === "application/pdf" ? "a PDF" : "a binary";
   showImportErrorModal("That looks like " + kind + " file (" + name + "), not a slips file.", "Only plain-text ScrollSet slips files can be loaded here.", true);
   return;
  }
  if (BINARY_EXT_RE.test(name)) {
   showImportErrorModal("That looks like a media or binary file (" + name + "), not a slips file.", "Only plain-text ScrollSet slips files can be loaded here.", true);
   return;
  }
  if (file.size > MAX_TX_FILE_BYTES) {
   showImportErrorModal(name + " is too large (" + (file.size / (1024 * 1024)).toFixed(1) + " MB) to be a slips file.", "Slips files are small plain-text files.", false);
   return;
  }
  return file.text().then(text => importSlipsText(text, name)).catch(() => showImportErrorModal("Could not read " + name + ".", "", false));
 }
 let dropQueue = [], dropBusy = false, dropWaiting = false;
 async function runDropQueue() {
  if (dropWaiting) return;
  const file = dropQueue.shift();
  if (!file) { dropBusy = false; return; }
  dropBusy = true;
  try { await impHandleFile(file); } catch (e) {}
  // Imports no longer open a modal, so keep going even if an account/detail modal is open.
  runDropQueue();
 }
 async function handleDroppedFiles(files) {
  const list = Array.from(files || []);
  await Promise.all(list.map(f => (f && f.name && /\.(scroll|slips|txt)$/i.test(f.name) && f.size <= MAX_TX_FILE_BYTES) ? f.text().then(txt => registerDroppedFileText(f.name, txt)).catch(() => {}) : Promise.resolve()));
  dropQueue.push(...list);
  if (dropBusy) return;
  dropBusy = true;
  runDropQueue();
 }
 function pickImportFiles() {
  const fi = document.createElement("input");
  fi.type = "file"; fi.multiple = true;
  fi.accept = ".scroll,.csv,.tsv,.json,.ndjson,.jsonl,.txt,text/csv,text/tab-separated-values,application/json,text/plain";
  fi.style.display = "none";
  fi.addEventListener("change", () => { const files = fi.files ? Array.from(fi.files) : []; fi.remove(); if (files.length) handleDroppedFiles(files); });
  fi.addEventListener("cancel", () => fi.remove());
  document.body.appendChild(fi);
  fi.click();
 }
 function releaseDropQueue() {
  if (!dropWaiting) return;
  dropWaiting = false;
  dropBusy = true;
  setTimeout(runDropQueue, 0);
 }
 const HISTORY_FILTER_KEYS = new Set(["account", "kind", "command", "amount", "year", "month"]);
 function parseHistoryQuery(raw) {
  const str = String(raw || "").trim();
  const out = { active: !!str, free: [], filters: [] };
  if (!str) return out;
  const tokens = str.match(/(?:[^\s"]+|"[^"]*")+/g) || [];
  tokens.forEach(tok => {
   const unquoted = tok.replace(/^"|"$/g, "");
   const m = unquoted.match(/^([A-Za-z][A-Za-z0-9_-]*):(.*)$/);
   if (m && HISTORY_FILTER_KEYS.has(m[1].toLowerCase()) && m[2] !== "") out.filters.push({ key: m[1].toLowerCase(), val: m[2] });
   else out.free.push(unquoted.toLowerCase());
  });
  return out;
 }
 function historyAccountMatch(t, ref) {
  const val = String(ref || "").trim();
  if (!val) return false;
  const target = getAccount(val);
  const refs = [t.account, t.from, t.to];
  if (t.command === "createAccount" || t.command === "updateAccount" || t.command === "closeAccount") refs.push(t.id);
  return refs.some(r => {
   if (typeof r !== "string" || !r.trim()) return false;
   if (target) return findAccountIn(state.accounts, r) === target || r.trim().toLowerCase() === val.toLowerCase() || r.trim().toLowerCase() === target.id.toLowerCase();
   return r.trim().toLowerCase() === val.toLowerCase();
  });
 }
 function historyFilterMatch(t, f) {
  if (f.key === "account") return historyAccountMatch(t, f.val);
  if (f.key === "kind" || f.key === "command") {
   const v = f.val.toLowerCase();
   const aliases = { send: "pay", payment: "pay", bill: "billDue", income: "incomeExpected", deposit: "deposit", receive: "receive", transfer: "transfer", request: "request", borrow: "borrow", lend: "lend" };
   return String(t.command || "").toLowerCase() === (aliases[v] || v);
  }
  if (f.key === "amount") {
   const m = String(f.val).match(/^(>=|<=|>|<|=)?\$?([0-9]+(?:\.[0-9]+)?)$/);
   if (!m) return false;
   const amt = Number(t.amount || 0), val = Number(m[2]), op = m[1] || "=";
   if (!Number.isFinite(amt) || !Number.isFinite(val)) return false;
   return op === ">" ? amt > val : op === ">=" ? amt >= val : op === "<" ? amt < val : op === "<=" ? amt <= val : amt === val;
  }
  if (f.key === "year" || f.key === "month") {
   const ts = slipTs(t); if (!ts) return false;
   const d = new Date(ts);
   if (f.key === "year") return d.getFullYear() === Number(f.val);
   const m = String(f.val).match(/^(\d{4})-(\d{1,2})$/);
   return !!m && d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1;
  }
  return false;
 }
 function historyMatchesQuery(t, q) {
  if (!q.active) return true;
  if (q.free.length) {
   const text = serializeTx(t).toLowerCase();
   if (!q.free.every(term => text.includes(term))) return false;
  }
  return q.filters.every(f => historyFilterMatch(t, f));
 }
 function historyLogParts(editable) {
  const allLog = fullLog();
  const displayLog = historyNewestFirst ? allLog.slice().reverse() : allLog;
  const q = parseHistoryQuery(historyQuery);
  const shown = q.active ? displayLog.filter(t => historyMatchesQuery(t, q)) : displayLog;
  const box = "height:50vh;max-height:50vh;overflow:auto;font-size:12px;line-height:1.45;white-space:pre-wrap;background:var(--surface-2);padding:12px;border-radius:11px;margin:12px 0;width:100%;box-sizing:border-box;font-family:var(--mono)";
  const count = (q.active ? shown.length + " of " + allLog.length : allLog.length) + " slip" + (allLog.length === 1 ? "" : "s");
  let html;
  if (editable && !q.active) html = '<textarea id="history-text" spellcheck="false" style="' + box + ';border:1px solid var(--line-2);resize:none">' + esc(logToText(displayLog)) + "</textarea>";
  else if (!shown.length) html = '<pre style="' + box + '">No slips match.</pre>' + (editable ? '<p class="muted" style="font-size:12px;margin:-6px 0 0">Clear the search to edit slips.</p>' : "");
  else html = '<pre style="' + box + '">' + esc(logToText(shown)) + "</pre>" + (editable ? '<p class="muted" style="font-size:12px;margin:-6px 0 0">Clear the search to edit slips.</p>' : "");
  return { html, count };
 }
 function scrollToHistoryFocus() {
  if (historyFocus < 0) return;
  const entries = fullLog().map((t, i) => ({ t, i }));
  if (historyNewestFirst) entries.reverse();
  let off = 0, range = null;
  entries.forEach(e => { const s = serializeTx(e.t); if (e.i === historyFocus) range = [off, off + s.length]; off += s.length + 2; });
  if (!range) return;
  const pre = $("#history-log pre");
  if (pre && pre.firstChild) {
   const node = pre.firstChild, text = node.textContent || "";
   const s = Math.max(0, Math.min(range[0], text.length)), e = Math.max(s, Math.min(range[1], text.length));
   const r = document.createRange();
   r.setStart(node, s); r.setEnd(node, e);
   const rect = r.getBoundingClientRect(), box = pre.getBoundingClientRect();
   pre.scrollTop += rect.top - box.top - pre.clientHeight / 2 + rect.height / 2;
   return;
  }
  const ta = $("#history-text");
  if (ta) { try { ta.focus(); ta.setSelectionRange(range[0], range[1]); } catch (e) {} }
 }
 function fillHistoryBody() {
  const editable = isHistoryEditable();
  const part = historyLogParts(editable);
  $("#detail-title").innerHTML = '<span>Slips file</span>' +
   '<label class="history-lock" title="Lock / unlock editing" aria-label="Lock or unlock editing"><input type="checkbox" id="history-editable"' + (editable ? " checked" : "") + '><span class="lock-closed"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg></span><span class="lock-open"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 7.6-1.7"/></svg></span></label>' +
   '<button type="button" class="history-icon-btn" data-action="download-log" title="Download slips.scroll" aria-label="Download slips.scroll"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11"/><path d="M7.5 11L12 15.5 16.5 11"/><path d="M5 19h14"/></svg></button>' +
   '<button type="button" class="btn ghost small history-order-btn" id="history-order">' + (historyNewestFirst ? "Newest up top ↕" : "Oldest up top ↕") + "</button>";
  $("#detail-body").innerHTML =
   '<div class="history-search-wrap"><svg class="history-search-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="7" cy="7" r="4.8"/><path d="M10.8 10.8L14 14"/></svg><input id="history-search" class="history-search" type="search" placeholder="Search" autocomplete="off" spellcheck="false" aria-label="Search slips" value="' + esc(historyQuery) + '"><span id="history-count" class="history-count">' + esc(part.count) + "</span></div>" +
   '<p id="history-error" style="display:none;color:var(--danger);font-size:13px;margin:8px 0 0"></p>' +
   '<div id="history-log">' + part.html + "</div>";
  const bindTextarea = () => {
   const ta = $("#history-text");
   if (ta) ta.addEventListener("input", () => {
    clearTimeout(historyTimer);
    historyTimer = setTimeout(() => applyHistoryEdit(ta.value, historyNewestFirst), 300);
   });
  };
  bindTextarea();
  const search = $("#history-search");
  if (search) search.addEventListener("input", () => {
   if (historyTimer) { clearTimeout(historyTimer); historyTimer = null; const ta = $("#history-text"); if (ta) applyHistoryEdit(ta.value, historyNewestFirst); }
   historyQuery = search.value;
   const next = historyLogParts(isHistoryEditable());
   const logEl = $("#history-log"); if (logEl) logEl.innerHTML = next.html;
   const countEl = $("#history-count"); if (countEl) countEl.textContent = next.count;
   bindTextarea();
  });
  const toggle = $("#history-editable");
  if (toggle) toggle.addEventListener("change", () => {
   const ta = $("#history-text");
   if (historyTimer) { clearTimeout(historyTimer); historyTimer = null; }
   if (ta) applyHistoryEdit(ta.value, historyNewestFirst);
   setHistoryEditable(toggle.checked);
   fillHistoryBody();
  });
  const orderBtn = $("#history-order");
  if (orderBtn) orderBtn.addEventListener("click", () => {
   const ta = $("#history-text");
   if (historyTimer) { clearTimeout(historyTimer); historyTimer = null; }
   if (ta) applyHistoryEdit(ta.value, historyNewestFirst);
   historyNewestFirst = !historyNewestFirst;
   fillHistoryBody();
  });
 }
 function openHistory(keepFocus) {
  if (!keepFocus) historyFocus = -1;
  historyQuery = "";
  $("#detail-title").textContent = "Slips file";
  fillHistoryBody();
  openModal("detail", null, { path: "history", arg: "", key: "history" });
 }
 function openAccountFile(addr) {
  const acc = getAccount(addr);
  if (!acc) return;
  historyFocus = -1;
  historyQuery = "account:" + accountAddr(acc);
  $("#detail-title").textContent = "Slips file";
  fillHistoryBody();
  openModal("detail", null, { path: "history", arg: "", key: "history" });
 }
 function openHistoryAtSlip(idx) {
  const t = state.slips[idx];
  if (!t) return;
  const fullIdx = parseInt(String(t.id || "").slice(1), 10) - 1;
  if (!(fullIdx >= 0)) return;
  historyFocus = fullIdx;
  openHistory(true);
  setTimeout(scrollToHistoryFocus, 80);
 }
 const SHORTCUTS = [
  { key: "a", label: "Create account", hash: "#new-account" },
  { key: "n", label: "New slip", hash: "#new-slip" },
  { key: "r", label: "Summary", hash: "#reports" },
  { label: "Requests", hash: "#requests" },
  { label: "Set name", fn: () => promptSetName() },
  { key: "f", label: "Slips file", hash: "#history" },
  { key: "i", label: "Import slips", fn: () => pickImportFiles(), keepModal: true },
  { label: "Level", hash: "#rank" },
  { key: "s", label: "Sort accounts", fn: () => setSortMode(true) },
  { key: "t", label: "Switch theme", fn: () => cycleTheme() },
  { label: "Create new file", fn: () => createNewFile() },
  { label: "Create from Demo", fn: () => createFromDemo() },
  { key: "?", label: "Help", hash: "#shortcuts" },
  { key: "Esc", label: "Close", fn: () => closeAndClear() }
 ];
 function runShortcut(sc) {
  if (!sc) return;
  if (sc.hash) {
   if (routeHash === sc.hash && sc.key === "?") return closeAndClear();
   if (routeHash !== sc.hash) goHash(sc.hash);
   return;
  }
  if (sc.fn) { if (sc.keepModal) { sc.fn(); return; } if (sc.key === "t" && view && view.key === "rank" && $("#modal-detail").classList.contains("open")) { sc.fn(); return; } closeAndClear(); sc.fn(); }
 }
 // ===== Rank: wealth levels, same columns + data as wealthLevels src/data/wealthLevels.js + src/ui/overview.js =====
 const WEALTH_LEVELS = [
  { level: 1, label: "<$0", threshold: -1, count: 350000000, color: "#6c7380" },
  { level: 2, label: "$0+", threshold: 0, count: 3269668004, color: "#7da0a4" },
  { level: 3, label: "$1K+", threshold: 1000, count: 1400000000, color: "#76b58a" },
  { level: 4, label: "$10K+", threshold: 10000, count: 2300000000, color: "#a8bd5b" },
  { level: 5, label: "$100K+", threshold: 100000, count: 600000000, color: "#d6b74e" },
  { level: 6, label: "$1M+", threshold: 1000000, count: 78000000, color: "#e69b45" },
  { level: 7, label: "$10M+", threshold: 10000000, count: 2300000, color: "#df765b" },
  { level: 8, label: "$100M+", threshold: 100000000, count: 29000, color: "#d95f8d" },
  { level: 9, label: "$1B+", threshold: 1000000000, count: 2800, color: "#b765c8" },
  { level: 10, label: "$10B+", threshold: 10000000000, count: 180, color: "#7f73dc" },
  { level: 11, label: "$100B+", threshold: 100000000000, count: 15, color: "#4c92e0" },
  { level: 12, label: "$1T+", threshold: 1000000000000, count: 1, color: "#35b8d4" }
 ];
 const WORLD_POPULATION = 8000000000;
 const wlPop = count => count >= 1e9 ? (Number.isInteger(count / 1e9) ? count / 1e9 : (count / 1e9).toFixed(1)) + "B" : count >= 1e6 ? (Number.isInteger(count / 1e6) ? count / 1e6 : (count / 1e6).toFixed(1)) + "M" : count >= 1e3 ? (Number.isInteger(count / 1e3) ? count / 1e3 : (count / 1e3).toFixed(1)) + "K" : String(count);
 const wlMoney = v => v < 0 ? "Below $0" : "$" + Math.round(v).toLocaleString("en-US");
 const wlTier = (l, nx) => l.level === 1 ? "Below $0" : !nx ? wlMoney(l.threshold) + "+" : wlMoney(l.threshold) + " to " + wlMoney(nx.threshold);
 const wlOneIn = count => { const n = WORLD_POPULATION / count; return "1 in " + (n >= 1e9 ? Math.round(n / 1e9) + "B" : n >= 1e6 ? Math.round(n / 1e6) + "M" : n >= 1e3 ? Math.round(n / 1e3) + "K" : Math.round(n)); };
 const wlAvg = (l, nx) => l.threshold < 0 ? 0 : !nx ? l.threshold : l.threshold === 0 ? nx.threshold / 2 : Math.sqrt(l.threshold * nx.threshold);
 const wlCap = v => v >= 1e18 ? "$" + Math.round(v / 1e18) + "Q" : v >= 1e15 ? "$" + Math.round(v / 1e15) + "q" : v >= 1e12 ? "$" + Math.round(v / 1e12) + "T" : v >= 1e9 ? "$" + Math.round(v / 1e9) + "B" : v >= 1e6 ? "$" + Math.round(v / 1e6) + "M" : v >= 1e3 ? "$" + Math.round(v / 1e3) + "K" : "$" + Math.round(v);
 const wlShare = v => v === 0 ? "0%" : v < 0.1 ? "<0.1%" : v < 10 ? v.toFixed(1).replace(".0", "") + "%" : Math.round(v) + "%";
 function wlPct(v) {
  if (v >= 90) return Math.floor(v / 5) * 5 + "%";
  if (v >= 5) return Math.ceil(v / 5) * 5 + "%";
  if (v >= 1.5) return Math.ceil(v) + "%";
  if (v >= 1) return Math.round(v) + "%";
  if (v >= 0.01) return v.toPrecision(1) + "%";
  const c = v.toPrecision(1);
  if (!c.includes("e-")) return c + "%";
  const [m, e] = c.split("e-");
  return "0." + "0".repeat(Number(e) - 1) + m.replace(".", "") + "%";
 }
 function wealthRows() {
  let cum = 0;
  const rows = WEALTH_LEVELS.slice().reverse().map(level => {
   const nextLevel = WEALTH_LEVELS.find(x => x.level === level.level + 1);
   cum += level.count;
   const share = level.count / WORLD_POPULATION * 100, topShare = cum / WORLD_POPULATION * 100;
   const bottomShare = WEALTH_LEVELS.filter(x => x.level <= level.level).reduce((a, x) => a + x.count, 0) / WORLD_POPULATION * 100;
   return { level, nextLevel, share, capitalTotal: wlAvg(level, nextLevel) * level.count, rank: level.level === 1 ? "Bottom " + wlPct(bottomShare) : "Top " + wlPct(topShare) };
  });
  const total = rows.reduce((a, r) => a + r.capitalTotal, 0);
  rows.forEach(r => r.capitalShare = total > 0 ? r.capitalTotal / total * 100 : 0);
  return rows;
 }
 const netWorth = () => round2(state.accounts.reduce((s, a) => s + (isFiat(a.currency) ? (Number(a.balance) || 0) : 0), 0));
 function openRank() {
  const nw = netWorth();
  const cur = nw < 0 ? WEALTH_LEVELS[0] : WEALTH_LEVELS.filter(l => l.threshold >= 0 && nw >= l.threshold).pop();
  const rows = wealthRows(), maxPop = Math.max(...rows.map(r => r.level.count));
  $("#detail-title").innerHTML = '<span class="rank-head-lvl">Level ' + cur.level + '</span><span class="rank-head-sep" aria-hidden="true">·</span><span class="rank-head-net">' + money(nw) + "</span>";
  $("#detail-body").innerHTML =
   '<table class="rank-table"><thead><tr><th>Level</th><th>Tier</th><th>People</th><th>Rarity</th><th>Total</th><th>Share</th><th>Percentile</th></tr></thead><tbody>' +
   rows.map(r => { const me = r.level === cur;
    return '<tr class="' + (me ? "me" : "") + '" style="--lc:' + r.level.color + '"><td><span class="lvl" style="background:' + r.level.color + '">' + r.level.level + "</span></td>" +
     '<td class="tier"><b>' + esc(r.level.label) + (me ? '<span class="rank-you">You are here</span>' : "") + "</b><span>" + esc(wlTier(r.level, r.nextLevel)) + "</span></td>" +
     '<td><span class="bar" style="width:' + (Math.log10(r.level.count + 1) / Math.log10(maxPop + 1) * 46).toFixed(1) + 'px"></span>' + Math.round(r.level.count).toLocaleString("en-US").replace(/,/g, ",<wbr>") + "</td>" +
     "<td>" + wlOneIn(r.level.count).replace("1 in ", "1 in <wbr>") + "</td><td>" + wlCap(r.capitalTotal) + "</td><td>" + wlShare(r.capitalShare) + "</td><td>" + esc(r.rank).replace(" ", " <wbr>") + "</td></tr>"; }).join("") +
   "</tbody></table>";
  openModal("detail", null, { path: "rank", arg: "", key: "rank" });
  $("#modal-detail").classList.add("wide", "rank-mode");
 }
 function openShortcuts() {
  $("#detail-title").textContent = "Commands";
  const rows = SHORTCUTS.map((s, idx) => ({ s, idx })).sort((a, b) => (a.s.key ? 0 : 1) - (b.s.key ? 0 : 1));
  $("#detail-body").innerHTML = '<div class="help-grid">' + rows.map(({ s, idx }) =>
   '<button type="button" class="help-row" data-action="run-cmd" data-cmd="' + idx + '"><span>' + esc(s.label) + "</span>" + (s.key ? "<kbd>" + esc(s.key) + "</kbd>" : "") + "</button>"
  ).join("") + "</div>";
  openModal("detail", null, { path: "shortcuts", arg: "", key: "shortcuts" });
 }
 // ===== Report: one dense combined report =====
 const US_STATES = [["AL","Alabama"],["AK","Alaska"],["AZ","Arizona"],["AR","Arkansas"],["CA","California"],["CO","Colorado"],["CT","Connecticut"],["DE","Delaware"],["FL","Florida"],["GA","Georgia"],["HI","Hawaii"],["ID","Idaho"],["IL","Illinois"],["IN","Indiana"],["IA","Iowa"],["KS","Kansas"],["KY","Kentucky"],["LA","Louisiana"],["ME","Maine"],["MD","Maryland"],["MA","Massachusetts"],["MI","Michigan"],["MN","Minnesota"],["MS","Mississippi"],["MO","Missouri"],["MT","Montana"],["NE","Nebraska"],["NV","Nevada"],["NH","New Hampshire"],["NJ","New Jersey"],["NM","New Mexico"],["NY","New York"],["NC","North Carolina"],["ND","North Dakota"],["OH","Ohio"],["OK","Oklahoma"],["OR","Oregon"],["PA","Pennsylvania"],["RI","Rhode Island"],["SC","South Carolina"],["SD","South Dakota"],["TN","Tennessee"],["TX","Texas"],["UT","Utah"],["VT","Vermont"],["VA","Virginia"],["WA","Washington"],["WV","West Virginia"],["WI","Wisconsin"],["WY","Wyoming"],["DC","District of Columbia"]];
 const REPORT_NO_INCOME_TAX = new Set(["AK","FL","NV","NH","SD","TN","TX","WA","WY"]);
 const REPORT_FED_BRACKETS = [[11925,0.10],[48475,0.12],[103350,0.22],[197300,0.24],[250525,0.32],[626350,0.35],[Infinity,0.37]];
 const REPORT_STATE_RATE = 0.05, REPORT_MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
 let reportYear = new Date().getFullYear();
 const repWhole = (n, cur) => formatMoney(Math.round(Number(n) || 0), cur || "USD").replace(/\.\d+/, "");
 const repUSD = n => repWhole(n, "USD");
 const repPct = v => (Number(v) || 0).toFixed(2) + "%";
 const repStateCode = () => String((state.settings && state.settings.state) || "HI").toUpperCase();
 const repStateName = code => { const hit = US_STATES.find(x => x[0] === String(code || "").toUpperCase()); return hit ? hit[1] : ""; };
 const repYearOf = t => new Date(t.ts).getFullYear();
 const repSum = list => round2(list.reduce((s, t) => s + Math.abs(Number(t.amount) || 0), 0));
 const repMonths = list => REPORT_MONTHS.map((m, i) => repSum(list.filter(t => new Date(t.ts).getMonth() === i)));
 const repPayee = ref => { const to = String(ref || "").trim(); const m = matchProvider(to); return m ? m.provider.name : to; };
 const repIncomeSource = t => { const n = String(t.note || "").trim(); if (n && !/^(Deposit|Received) ·/i.test(n)) return n.split(" · ")[0]; return accountName(t.to); };
 const repTop = (list, labelFn) => { const map = new Map(); list.forEach(t => { const k = labelFn(t); map.set(k, round2((map.get(k) || 0) + Math.abs(Number(t.amount) || 0))); }); return Array.from(map.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5); };
 const repYears = () => { const now = new Date().getFullYear(); const ys = state.slips.map(t => repYearOf(t)).filter(y => y >= 1900 && y <= now); const minY = Math.min(now - 4, ...(ys.length ? ys : [now])); const out = []; for (let y = now; y >= minY; y--) out.push(y); return out; };
 const repFactor = year => Math.pow(1.025, Math.max(-3, Math.min(6, year - 2025)));
 function repBracketTax(income, brackets) { let tax = 0, prev = 0; for (const [top, rate] of brackets) { const slice = Math.max(0, Math.min(income, top) - prev); tax += slice * rate; if (income <= top) break; prev = top; } return round2(tax); }
 function repTaxPaid(year, kind, stateCode) {
  const stName = repStateName(stateCode).toLowerCase();
  let total = 0;
  state.slips.forEach(t => {
   if (t.kind !== "send" || repYearOf(t) !== year) return;
   const to = String(t.to || "").trim().toLowerCase();
   const m = matchProvider(to), p = m && m.provider;
   const pText = String((p && p.name) || "") + " " + String((p && p.domain) || "");
   const isTax = (p && (p.icon === "tax" || p.icon === "government")) || /tax|irs|revenue|treasury|ftb|comptroller/.test(to + " " + pText);
   if (!isTax) return;
   const fed = /internal revenue|\birs\b|irs\.gov/i.test(pText + " " + to);
   if (kind === "federal" ? fed : (!fed && (!stName || !pText || pText.toLowerCase().includes(stName)))) total += Number(t.amount) || 0;
  });
  return round2(total);
 }
 const repMonthGrid = (values, signed) => '<div class="rep-months">' + REPORT_MONTHS.map((m, i) => { const v = values[i], txt = signed ? (v < 0 ? "−" : "+") + repUSD(Math.abs(v)) : repUSD(v); return '<span><i>' + m + '</i><b>' + esc(txt) + '</b></span>'; }).join("") + "</div>";
 const repRows = rows => rows.length ? '<div class="rep-rows">' + rows.map(([k, v, cur]) => '<span><em>' + esc(k) + '</em><b>' + esc(repWhole(v, cur)) + '</b></span>').join("") + "</div>" : "";
 function reportBodyHtml() {
  const years = repYears();
  if (!years.includes(reportYear)) reportYear = years[0];
  const year = reportYear, stateCode = repStateCode();
  const yearSlips = state.slips.filter(t => repYearOf(t) === year);
  const income = yearSlips.filter(t => t.kind === "deposit");
  const spending = yearSlips.filter(t => t.kind === "send");
  const transfers = yearSlips.filter(t => t.kind === "transfer");
  const incomeTotal = repSum(income), spendingTotal = repSum(spending), transferTotal = repSum(transfers);
  const incMonths = repMonths(income), spMonths = repMonths(spending);
  const netMonths = incMonths.map((v, i) => round2(v - spMonths[i]));
  const avgActive = list => round2(repSum(list) / Math.max(1, new Set(list.map(t => new Date(t.ts).getMonth())).size));
  const topSources = repTop(income, repIncomeSource), topPayees = repTop(spending, t => repPayee(t.to));
  const sourcesCount = new Set(income.map(repIncomeSource)).size;
  const endTs = (() => { const d = new Date(); d.setHours(23, 59, 59, 999); return d.getTime(); })();
  const snap = replay(fullLog().filter(t => { const ts = parseTime(t.time, 0); return !ts || ts <= endTs; }));
  const own = snap.accounts, fiat = own.filter(a => isFiat(a.currency));
  const assets = round2(fiat.reduce((s, a) => s + Math.max(0, Number(a.balance) || 0), 0));
  const debts = round2(fiat.reduce((s, a) => s + Math.max(0, -(Number(a.balance) || 0)), 0));
  const netWorth = round2(assets - debts);
  const balanceRows = own.slice().sort((a, b) => Math.abs(Number(b.balance) || 0) - Math.abs(Number(a.balance) || 0)).map(a => [a.id + (a.currency && a.currency !== "USD" ? " (" + a.currency + ")" : ""), Number(a.balance) || 0, a.currency]);
  const factor = repFactor(year);
  const stdDeduction = round2(15000 * factor), fedTaxable = Math.max(0, round2(incomeTotal - stdDeduction)), stateTaxable = Math.max(0, incomeTotal);
  const stateRate = REPORT_NO_INCOME_TAX.has(stateCode) ? 0 : REPORT_STATE_RATE;
  const fedTax = repBracketTax(fedTaxable, REPORT_FED_BRACKETS.map(([top, rate]) => [top * factor, rate]));
  const stateTax = round2(stateTaxable * stateRate);
  const fedPaid = repTaxPaid(year, "federal", stateCode), statePaid = repTaxPaid(year, "state", stateCode);
  const fedDue = Math.max(0, round2(fedTax - fedPaid)), stateDue = Math.max(0, round2(stateTax - statePaid));
  const totalDue = round2(fedDue + stateDue), quarterly = round2(totalDue / 4);
  const asOf = new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const meta = '<div class="rep-meta"><label>Year <select id="report-year-inline">' + years.map(y => '<option value="' + y + '"' + (y === year ? " selected" : "") + ">" + y + "</option>").join("") +
   "</select></label></div>";
  const balance = '<section class="rep-sec"><h2>Balances</h2>' +
   '<div class="rep-kpis"><span>Assets <b>' + esc(repUSD(assets)) + "</b></span><span>Debts <b>" + esc(repUSD(debts)) + "</b></span><span>Net <b>" + esc(repUSD(netWorth)) + "</b></span></div>" +
   (balanceRows.length ? repRows(balanceRows) : '<p class="rep-line">No accounts.</p>') + "</section>";
  const incomeSec = '<section class="rep-sec"><h2>Incoming</h2>' +
   '<div class="rep-kpis"><span>Total <b>' + esc(repUSD(incomeTotal)) + "</b></span><span>Avg <b>" + esc(repUSD(avgActive(income))) + "</b></span><span>Slips <b>" + income.length + "</b></span></div>" +
   repMonthGrid(incMonths) + repRows(topSources) + "</section>";
  const spendSec = '<section class="rep-sec"><h2>Outgoing</h2>' +
   '<div class="rep-kpis"><span>Total <b>' + esc(repUSD(spendingTotal)) + "</b></span><span>Avg <b>" + esc(repUSD(avgActive(spending))) + "</b></span><span>Slips <b>" + spending.length + "</b></span></div>" +
   repMonthGrid(spMonths) + repRows(topPayees) + "</section>";
  const cashSec = '<section class="rep-sec"><h2>Net</h2>' +
   '<div class="rep-kpis"><span>Total <b>' + esc((round2(incomeTotal - spendingTotal) < 0 ? "−" : "+") + repUSD(Math.abs(round2(incomeTotal - spendingTotal)))) + "</b></span></div>" +
   repMonthGrid(netMonths, true) + "</section>";
  const taxSec = '<section class="rep-sec rep-tax"><h2>Tax estimate <span class="rep-dim"><select class="rep-state-select" id="report-state-inline">' + US_STATES.map(([code, name]) => '<option value="' + code + '"' + (code === stateCode ? " selected" : "") + ">" + esc(name) + "</option>").join("") + "</select></span></h2>" +
   '<div class="rep-kpis"><span>Income <b>' + esc(repUSD(incomeTotal)) + "</b></span><span>Federal <b>" + esc(repUSD(fedTax)) + "</b></span><span>State <b>" + esc(repUSD(stateTax)) + "</b></span></div></section>";
  return meta + balance + incomeSec + spendSec + cashSec + taxSec;
 }
 function fillReportBody() {
  $("#detail-title").textContent = "Summary";
  $("#detail-body").innerHTML = reportBodyHtml();
  const yearSel = $("#report-year-inline");
  if (yearSel) yearSel.addEventListener("change", () => { reportYear = Number(yearSel.value); fillReportBody(); });
  const stateSel = $("#report-state-inline");
  if (stateSel) stateSel.addEventListener("change", () => { append({ command: "setState", state: stateSel.value }); fillReportBody(); });
 }
 function openReportsModal() {
  openModal("detail", null, { path: "reports", arg: "", key: "reports" });
  fillReportBody();
 }
 function openRequestsModal() {
  $("#detail-title").textContent = "Requests";
  const body = state.requests.length ? state.requests.slice().reverse().map(r => {
   const receive = requestWeReceive(r, state);
   return '<div class="list-item"><div class="list-item-main"><div class="list-item-title">From ' + esc(r.from) + " to " + esc(r.to) + '</div><div class="list-item-sub">' + esc(r.note || "Request") + " · " + timeAgo(r.createdAt) + '</div></div>' +
   (r.status === "pending"
    ? '<div class="detail-actions"><button class="btn primary small" data-action="approve-request" data-request="' + r.id + '">' + (receive ? "Receive " : "Approve ") + money(r.amount) + '</button><button class="btn ghost small" data-action="decline-request" data-request="' + r.id + '">Decline</button></div>'
    : '<span class="pill">' + (r.status === "paid" ? (receive ? "Received" : "Paid") : "Declined") + "</span>") + "</div>";
  }).join("") : empty("No requests.");
  $("#detail-body").innerHTML = body + '<div class="detail-actions"><a class="btn primary small" href="#new-slip?command=request">New request</a></div>';
  openModal("detail", null, { path: "requests", arg: "", key: "requests" });
 }
 function downloadLog() {
  const url = URL.createObjectURL(new Blob([logToText(fullLog())], { type: "text/plain" }));
  const link = document.createElement("a");
  link.href = url; link.download = "slips.scroll"; document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
 }
 // ===== Drag and drop a slips file anywhere on the page =====
 const dropOverlay = document.createElement("div");
 dropOverlay.className = "drop-overlay";
 dropOverlay.innerHTML = "<span>Drop CSV, TSV, or JSON to turn into slips</span>";
 document.body.appendChild(dropOverlay);
 let dragDepth = 0;
 const hasFiles = e => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files");
 window.addEventListener("dragenter", e => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth++;
  document.body.classList.add("drag-over");
 });
 window.addEventListener("dragover", e => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "copy";
 });
 window.addEventListener("dragleave", e => {
  if (!hasFiles(e)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) document.body.classList.remove("drag-over");
 });
 window.addEventListener("drop", e => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  document.body.classList.remove("drag-over");
  const files = e.dataTransfer.files;
  if (files && files.length) handleDroppedFiles(files);
 });
 window.addEventListener("paste", e => {
  const t = e.target;
  if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
  const cd = e.clipboardData;
  if (!cd) return;
  if (cd.files && cd.files.length) {
   e.preventDefault();
   handleDroppedFiles(cd.files);
   return;
  }
  const text = cd.getData("text/plain");
  if (text && impLooksTabular(text)) {
   e.preventDefault();
   impLoadText(text, "pasted data");
   return;
  }
  if (text) {
   e.preventDefault();
   importSlipsText(text, "pasted slips");
  }
 });
 // ===== Routing: deep links for every view =====
 function parseHash() {
  const raw = routeHash.replace(/^#\/?/, "");
  const qi = raw.indexOf("?");
  const path = qi >= 0 ? raw.slice(0, qi) : raw;
  const query = qi >= 0 ? raw.slice(qi + 1) : "";
  const params = {};
  query.split("&").filter(Boolean).forEach(pair => {
   const i = pair.indexOf("=");
   const k = decodeURIComponent(i >= 0 ? pair.slice(0, i) : pair);
   const v = i >= 0 ? decodeURIComponent(pair.slice(i + 1)) : "";
   params[k] = v;
  });
  const parts = path.split("/").filter(Boolean);
  return { path: parts[0] || "", arg: parts.slice(1).join("/"), params };
 }
 function route() {
  const r = parseHash();
  const p = r.path === "" ? "dashboard" : r.path;
  if (p === "dashboard" || p === "accounts") { closeModals(); return; }
  if (p === "requests") return openRequestsModal();
  if (p === "reports") return openReportsModal();
  if (p === "slips") { closeModals(); clearHash(); if (r.params.q) showAccountSlips(r.params.q); return; }
  if (p === "slip") return openSlipDetail(r.arg);
  if (p === "new-account") return createAccountNow();
  if (p === "new-slip") return openNewSlip(r.params.command || "pay", r.params);
  if (p === "new-request") return openNewSlip("request", { command: "request", party: r.params.from || r.params.party, to: r.params.to, amount: r.params.amount, note: r.params.note });
  if (p === "about") return openModal("about");
  if (p === "transfer") return openNewSlip("transfer", { command: "transfer", from: r.params.from, account: r.params.account, to: r.params.to, amount: r.params.amount, note: r.params.note });
  if (p === "send") return openNewSlip("pay", { command: "pay", from: r.params.from, account: r.params.account, to: r.params.to, amount: r.params.amount, note: r.params.note });
  if (p === "deposit") return openNewSlip("deposit", { command: "deposit", account: r.params.account, amount: r.params.amount, note: r.params.note });
  if (p === "debt" || p === "borrow") return openNewSlip("borrow", { command: "borrow", account: r.params.account || r.params.from, amount: r.params.amount, note: r.params.note });
  if (p === "lend") return openNewSlip("lend", { command: "lend", account: r.params.account || r.params.to, amount: r.params.amount, note: r.params.note });
  if (p === "account" && r.arg) return openAccountDetail(r.arg);
  if (p === "history") return openHistory();
  if (p === "shortcuts") return openShortcuts();
  if (p === "demos") return openDemoPicker();
  if (p === "rank" || p === "level") return openRank();
  closeModals();
 }
 // ===== Form / Raw toggle: every slip form can flip to the raw slip block(s) it will append =====
 const RAW_FORM_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="6" rx="1.8"/><path d="M6.6 7.5c.9-.8 1.7.8 2.6 0s1.7.8 2.6 0"/><rect x="3.5" y="13.5" width="17" height="6" rx="1.8"/><path d="M6.6 16.5c.9-.8 1.7.8 2.6 0s1.7.8 2.6 0"/></svg>';
 const RAW_PREF_KEY = "slips.rawMode";
 const isRawPreferred = () => { try { return localStorage.getItem(RAW_PREF_KEY) === "1"; } catch (e) { return false; } };
 const setRawPreferred = on => { try { if (on) localStorage.setItem(RAW_PREF_KEY, "1"); else localStorage.removeItem(RAW_PREF_KEY); } catch (e) {} };
 const RF = {
  "new-slip": {}
 };
 function rawTxsFromForm(form) {
  const name = form.getAttribute("data-form");
  handleForm(name, form, true); // dry run: let the normal handler build the slip(s) without saving
  const txs = rawCapture || [];
  rawCapture = null;
  if (txs.length) return txs;
  if (name === "new-slip") {
   const cmd = val("slip-command") || "pay", o = { command: cmd };
   const amount = val("slip-amount"); if (amount !== "") o.amount = amount;
   const note = val("slip-note").trim(); if (note) o.note = note;
   const actorRaw = val("slip-actor").trim();
   if (cmd === "pay" || cmd === "transfer") { o.from = val("slip-from"); o.to = val("slip-receiver").trim(); }
   else if (cmd === "deposit") o.account = val("slip-receiver").trim();
   else if (cmd === "borrow") o.from = val("slip-receiver").trim();
   else if (cmd === "lend") o.to = val("slip-receiver").trim();
   else if (cmd === "request") {
    const me = state.holder || state.owner || "You";
    const actorKey = actorRaw.toLowerCase();
    const selfNames = ["i", "me", "self", "you", String(state.owner || "").toLowerCase(), String(state.holder || "").toLowerCase()].filter(Boolean);
    o.from = actorRaw && !selfNames.includes(actorKey) ? actorRaw : me;
    o.to = val("slip-receiver").trim() || me;
    return [o];
   }
   if (actorRaw && actorRaw.toLowerCase() !== "i") o.actor = actorRaw;
   return [o];
  }
  return [];
 }
 function rawTxsToForm(form, txs) {
  const fname = form.getAttribute("data-form");
  const setSlipSelect = (id, v) => {
   const el = document.getElementById(id);
   if (!el || v == null || v === "") return;
   if (el.tagName !== "SELECT") { el.value = String(v); return; }
   if (!Array.from(el.options || []).some(o => o.value === String(v))) {
    const opt = document.createElement("option"); opt.value = String(v); opt.textContent = String(v); el.appendChild(opt);
   }
   el.value = String(v);
  };
  if (fname === "new-slip") {
   if (!txs.length) return;
   const first = txs[0], last = txs[txs.length - 1];
   if (txs.length > 1 && (first.command === "transfer" || first.command === "pay")) {
    setVal("slip-command", first.command);
    setVal("slip-actor", first.actor || "I");
    setSlipSelect("slip-from", first.from); setSlipSelect("slip-receiver", last.to); setVal("slip-amount", first.amount); setVal("slip-note", first.note || "");
   } else {
    const cmd = NEW_SLIP_COMMANDS.includes(first.command) ? first.command : "pay";
    setVal("slip-command", cmd); setVal("slip-actor", first.actor || (cmd === "request" ? (first.from || first.name || "I") : "I"));
    setVal("slip-amount", first.amount != null ? first.amount : ""); setVal("slip-note", first.note || "");
    if (cmd === "pay" || cmd === "transfer") { setSlipSelect("slip-from", first.from || ""); setSlipSelect("slip-receiver", first.to || ""); }
    else if (cmd === "deposit") setSlipSelect("slip-receiver", first.account || "");
    else if (cmd === "borrow") setSlipSelect("slip-receiver", first.from || first.account || "");
    else if (cmd === "lend") setSlipSelect("slip-receiver", first.to || first.account || "");
    else if (cmd === "request") setSlipSelect("slip-receiver", first.to || "");
   }
   syncNewSlipFields(val("slip-command") || "pay");
   updateNewSlipRoute();
   return;
  }
 }
 function setRawMode(form, raw) {
  if (!form || !form._raw) return;
  form.dataset.rawMode = raw ? "1" : "";
  form.noValidate = raw;
  form._raw.fields.hidden = raw;
  form._raw.editor.hidden = !raw;
  const btn = form._raw.bar.querySelector("button");
  if (btn) {
   btn.innerHTML = raw ? RAW_FORM_ICON : svgIcon("file");
   btn.title = raw ? "Switch to form view" : "Switch to text editor";
   btn.setAttribute("aria-label", btn.title);
   btn.setAttribute("aria-pressed", raw ? "true" : "false");
  }
  $(".raw-err", form).textContent = "";
 }
 function initRawForm(form) {
  if (!form || !RF[form.getAttribute("data-form")]) return;
  if (!form._raw) {
   const fields = document.createElement("div"), bar = document.createElement("div"), editor = document.createElement("div");
   fields.className = "raw-fields";
   bar.className = "raw-toggle";
   bar.innerHTML = '<button type="button" title="Raw" aria-label="Switch to raw"></button>';
   editor.className = "raw-editor";
   editor.innerHTML = '<textarea class="raw-tx" spellcheck="false" aria-label="Raw slip"></textarea><p class="raw-err"></p>';
   Array.from(form.children).filter(c => !c.classList.contains("modal-actions")).forEach(c => fields.appendChild(c));
   const titleEl = form.closest(".modal-card") && form.closest(".modal-card").querySelector(".modal-title");
   if (titleEl) titleEl.appendChild(bar); else form.prepend(bar);
   form.prepend(fields, editor);
   form._raw = { fields, bar, editor };
   bar.addEventListener("click", e => {
    if (!e.target.closest("button")) return;
    const raw = form.dataset.rawMode !== "1";
    if (raw) $(".raw-tx", form).value = logToText(rawTxsFromForm(form).map(t => Object.assign({ time: formatHumanTime(nowSec()) }, t))).trim();
    else rawTxsToForm(form, parseLog($(".raw-tx", form).value));
    setRawPreferred(raw);
    setRawMode(form, raw);
    (raw ? $(".raw-tx", form) : $("input:not([type=hidden]), select", fields) || form).focus();
   });
  }
  const wantRaw = isRawPreferred();
  if (wantRaw) {
   const ta = $(".raw-tx", form);
   if (ta) ta.value = logToText(rawTxsFromForm(form).map(t => Object.assign({ time: formatHumanTime(nowSec()) }, t))).trim();
  }
  setRawMode(form, wantRaw);
 }
 function rawApplied(before, after, t) {
  const grew = k => after[k].length === before[k].length + 1;
  const acc = (s, id) => findAccountIn(s.accounts, id, s.owner);
  const amt = round2(t.amount);
  switch (t.command) {
   case "setName": return after.holder === (t.name || "");
   case "setState": return (after.settings.state || "") === String(t.state || "").trim().toUpperCase();
   case "createAccount": return grew("accounts");
   case "changeAccountOrder": return (after.accountOrder || []).join(",") === parseAccountOrder(t.order).join(",");
   case "closeAccount": { const a = acc(before, t.account); return !!a && !acc(after, accountAddr(a, after.owner)); }
   case "addLink": return after.links.length === before.links.length + 1;
   case "removeLink": return after.links.length === before.links.length - 1;
   case "addTag": { const a = acc(before, t.account), b = acc(after, t.account); return !!a && !!b && b.tags.length === a.tags.length + 1; }
   case "removeTag": { const a = acc(before, t.account), b = acc(after, t.account); return !!a && !!b && b.tags.length === a.tags.length - 1; }
   case "appraise": { const a = acc(before, t.account), b = acc(after, t.account); return !!a && !!b && amt >= 0 && Math.abs(b.balance - amt) < 0.005; }
   case "deposit": { const a = acc(before, t.account); return !!a && amt > 0 && Math.abs(acc(after, t.account).balance - a.balance - amt) < 0.005; }
   case "borrow": { const a = acc(before, t.account), b = acc(after, t.account); return !!a && !!b && amt > 0 && Math.abs(b.balance - a.balance + amt) < 0.005; }
   case "lend": { const a = acc(before, t.account), b = acc(after, t.account); return !!a && !!b && amt > 0 && Math.abs(b.balance - a.balance - amt) < 0.005; }
   case "transfer": case "pay": { const f = acc(before, t.from); let to; if (t.command === "pay") { const d = acc(before, t.to); to = ADDR_RE.test(t.to || "") && (!d || (d !== f && d.currency === (f && f.currency))); } else { const rawTo = String(t.to || "").trim(); if (!rawTo) to = true; else { const d = acc(before, t.to); to = d && d !== f && d.currency === (f && f.currency); } } return !!f && !!to && amt > 0 && f.balance >= amt; }
   case "request": return amt > 0 && grew("requests");
   case "approveRequest": {
    const rq = before.requests.find(r => r.id === t.request), afterRq = after.requests.find(r => r.id === t.request);
    if (!rq || rq.status !== "pending" || !afterRq || afterRq.status !== "paid") return false;
    if (requestWeReceive(rq, before)) { const b = acc(before, t.account || t.to), a2 = acc(after, t.account || t.to); return !!b && !!a2 && Math.abs(a2.balance - b.balance - rq.amount) < 0.005; }
    const f = acc(before, t.from); return !!f && f.balance >= rq.amount;
   }
   case "declineRequest": return before.requests.some(r => r.id === t.request && r.status === "pending") && after.requests.some(r => r.id === t.request && r.status === "declined");
  }
  return true;
 }
 function submitRawForm(form) {
  const ta = $(".raw-tx", form), err = $(".raw-err", form);
  if (err) err.textContent = "";
  const raw = ta ? ta.value : "";
  const blocks = String(raw).replace(/\r\n?/g, "\n").split(/\n[ \t]*\n/).map(parseBlock).filter(o => Object.keys(o).length);
  if (!blocks.length) return;
  const now = formatHumanTime(nowSec());
  const txs = blocks.map(t => {
   const o = Object.assign({}, t);
   if (!o.time) o.time = now;
   return o;
  });
  txs.forEach(t => txLog.push(t));
  refresh();
  closeAndClear();
 }
 // ===== Events =====
 document.addEventListener("submit", e => {
  const form = e.target.closest("form[data-form]");
  if (!form) return;
  e.preventDefault();
  if (form.dataset.rawMode === "1") return submitRawForm(form);
  handleForm(form.getAttribute("data-form"), form);
 });
 document.addEventListener("click", e => {
  const fileBtn = e.target.closest && e.target.closest(".slip-file-btn");
  const stackSlip = e.target.closest && e.target.closest("#modal-detail.slip-mode.open .hw-stack .hw-slip");
  if (stackSlip && !stackSlip.classList.contains("hw-top")) { e.preventDefault(); openStackSlip(stackSlip); return; }
  if (fileBtn) { e.preventDefault(); e.stopPropagation(); const sidx = parseInt(fileBtn.getAttribute("data-file-slip"), 10); if (Number.isInteger(sidx)) openHistoryAtSlip(sidx); return; }
  const mname = e.target.closest && e.target.closest(".cal-month-name[data-goto-month]");
  if (mname && !mname.closest(".cal-ghost")) { e.preventDefault(); const ym = mname.getAttribute("data-goto-month").split("-").map(Number); calRange = "1mo"; calYear = ym[0]; calMonth = ym[1]; calZoomAnim = "zoom-in"; calSlideDir = 0; renderChart(); return; }
  const paper = e.target.closest && e.target.closest(".paper[data-paper]");
  if (paper) { e.preventDefault(); const pe = calPapers[Number(paper.dataset.paper)]; if (pe) openDaySlip(paper.closest(".cal-day[data-day]"), pe.idx); return; }
  const dayCell = e.target.closest && e.target.closest(".cal-day.has[data-day]");
  if (dayCell && !dayCell.closest(".cal-ghost")) { const topSlip = dayTopSlip(dayCell); if (topSlip) { e.preventDefault(); openDaySlip(dayCell, topSlip.idx); return; } }
  const el = e.target.closest("[data-action]");
  if (el) {
   const action = el.getAttribute("data-action");
   if (action === "approve-request") { e.preventDefault(); return approveRequest(el.getAttribute("data-request")); }
   if (action === "decline-request") { e.preventDefault(); return declineRequest(el.getAttribute("data-request")); }
   if (action === "close-account") { e.preventDefault(); el.style.display = "none"; const sl = $("#slide-close"); if (sl) sl.hidden = false; return; }
   if (action === "settle-slip") { e.preventDefault(); return tickSettle(el); }
   if (action === "slip-prev") { e.preventDefault(); return stepSlip(-1); }
   if (action === "slip-next") { e.preventDefault(); return stepSlip(1); }
   if (action === "cal-board-mode") { e.preventDefault(); return setCalBoardMode(el.getAttribute("data-mode")); }
   if (action === "map-zoom") { e.preventDefault(); return setMapZoom(el.getAttribute("data-zoom")); }
   if (action === "cal-range") { e.preventDefault(); return setCalRange(el.getAttribute("data-range")); }
   if (action === "cal-filter") { e.preventDefault(); return toggleCalFilter(el.getAttribute("data-filter")); }
   if (action === "new-slip") { e.preventDefault(); const ad = enc(el.getAttribute("data-account") || ""); return goHash("#new-slip?from=" + ad + "&account=" + ad); }
   if (action === "view-account-slips") { e.preventDefault(); return showAccountSlips(el.getAttribute("data-account")); }
   if (action === "view-account-file") { e.preventDefault(); return openAccountFile(el.getAttribute("data-account")); }
   if (action === "edit-account") { e.preventDefault(); return openAccountEdit(el.getAttribute("data-account")); }
   if (action === "pick-icon") { e.preventDefault(); return openIconPicker(el.getAttribute("data-account")); }
   if (action === "set-icon") { e.preventDefault(); const ad = el.getAttribute("data-account"), ic = el.getAttribute("data-icon"); closeIconPicker(); append({ command: "updateAccount", account: ad, icon: ic }); openAccountDetail(ad); return; }
   if (action === "account-edit-save") { e.preventDefault(); return saveAccountEdit(el.getAttribute("data-account")); }
   if (action === "account-edit-cancel") { e.preventDefault(); return openAccountDetail(el.getAttribute("data-account")); }
   if (action === "cal-search-clear") { e.preventDefault(); const si = $("#cal-search"); if (si) { si.value = ""; si.focus(); } setCalQuery(""); return; }
   if (action === "sort-done") { e.preventDefault(); return setSortMode(false); }
   if (action === "create-file") { e.preventDefault(); return createNewFile(); }
   if (action === "create-demo") { e.preventDefault(); return createFromDemo(); }
   if (action === "play-demo") { e.preventDefault(); return createFromDemo(); }
   if (action === "pick-demo") { e.preventDefault(); return loadDemo(el.getAttribute("data-demo")); }
   if (action === "download-log") { e.preventDefault(); return downloadLog(); }
   if (action === "run-cmd") { e.preventDefault(); return runShortcut(SHORTCUTS[Number(el.getAttribute("data-cmd"))]); }
   if (action === "close") { e.preventDefault(); if (accountModalOpen() && el.closest("#modal-detail")) return closeAccountAnimated(); return closeAndClear(); }
   if (action === "acct-rename") { e.preventDefault(); return startInlineEdit(el, "id"); }
   if (action === "acct-currency") { e.preventDefault(); return startInlineEdit(el, "currency"); }
   if (action === "add-link") { e.preventDefault(); const from = el.getAttribute("data-account"), to = val("link-target"); if (!from || !to) return; append({ command: "addLink", from, to }); openAccountDetail(from); return; }
   if (action === "quick-link") { e.preventDefault(); const from = el.getAttribute("data-from"), to = el.getAttribute("data-to"), fk = el.getAttribute("data-form-kind"); append({ command: "addLink", from, to }); updateNewSlipRoute(); return; }
  }
  if (e.target.classList && e.target.classList.contains("modal")) { if (e.target.id === "modal-detail" && accountModalOpen()) return closeAccountAnimated(); closeAndClear(); }
  else if (e.target.closest && e.target.closest("#modal-detail.slip-mode.open") && !e.target.closest(".hw-slip, button, a, input, select, textarea, label, [role=button]")) closeAndClear();
 });
 document.addEventListener("keydown", e => {
  if (slipClosing) { e.preventDefault(); return; }
  if (iconPickerEl && e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeIconPicker(); return; }
  if (e.key === "Escape") { if (e.target && e.target.id === "cal-search") { e.preventDefault(); if (calQuery || e.target.value) { e.target.value = ""; setCalQuery(""); } e.target.blur(); return; } if (sortMode && !document.querySelector(".modal.open")) return setSortMode(false); if (calRange !== "1mo" && !document.querySelector(".modal.open")) return setCalRange("1mo"); if (accountModalOpen()) return closeAccountAnimated(); return closeAndClear(); }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if ((e.key === "z" || e.key === "Z") && !e.shiftKey && !document.querySelector(".modal.open")) {
   const zt = e.target;
   if (zt && (zt.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(zt.tagName))) return;
   e.preventDefault();
   return cycleCalRange();
  }
  if ((e.key === "t" || e.key === "T") && !e.shiftKey && !document.querySelector(".modal.open")) {
   const mt = e.target;
   if (mt && (mt.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(mt.tagName))) return;
   e.preventDefault();
   return cycleTheme();
  }
  if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && view && view.key === "slip" && $("#modal-detail") && $("#modal-detail").classList.contains("open")) {
   const st = e.target;
   if (st && (st.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(st.tagName))) return;
   e.preventDefault();
   return stepSlip(e.key === "ArrowLeft" ? -1 : 1);
  }
  if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && accountModalOpen()) {
   const ct = e.target;
   if (ct && (ct.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(ct.tagName))) return;
   e.preventDefault();
   return stepAccount(e.key === "ArrowLeft" ? -1 : 1);
  }
  if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && !sortMode && !document.querySelector(".modal.open")) {
   const at = e.target;
   if (at && (at.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName))) return;
   e.preventDefault();
   return stepCal(e.key === "ArrowLeft" ? -1 : 1);
  }
  const t = e.target;
  if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
  if (!view && (e.key === "Delete" || e.key === "Backspace") && t && t.matches && t.matches('a[data-drag-kind="account"]')) {
   const addr = t.getAttribute("data-drag-id"), a = getAccount(addr);
   const addrs = a ? new Set([accountAddr(a), ...(a.aliases || [])].map(x => x.toLowerCase())) : null;
   const hasTx = a && state.slips.some(tx => [tx.from, tx.to, tx.account].some(v => v && addrs.has(String(v).toLowerCase())));
   if (a && Math.abs(a.balance) < 1e-9 && !hasTx) {
    e.preventDefault();
    const boxes = $$('a[data-drag-kind="account"]'), idx = boxes.indexOf(t);
    closeAccount(addr);
    const next = $$('a[data-drag-kind="account"]');
    const focusEl = next[Math.min(idx, next.length - 1)] || $("a.picto-add");
    if (focusEl) focusEl.focus();
   }
   return;
  }
  const sc = SHORTCUTS.find(s => s.key && (s.match ? e.key === s.match : (s.key === "?" ? e.key === "?" : (!e.shiftKey && e.key.toLowerCase() === s.key))));
  if (!sc) return;
  e.preventDefault();
  runShortcut(sc);
 });
 // ===== Slide to confirm (close account) =====
 let slide = null;
 const slideMax = el => el.clientWidth - 38;
 function setSlide(el, x) { x = Math.max(0, Math.min(slideMax(el), x)); $(".slide-thumb", el).style.left = (3 + x) + "px"; $(".slide-fill", el).style.width = (x + 19) + "px"; return x; }
 function resetSlide(el, animate) { [$(".slide-thumb", el), $(".slide-fill", el)].forEach(n => n.style.transition = animate ? "all .18s ease" : "none"); setSlide(el, 0); }
 document.addEventListener("pointerdown", e => {
  const thumb = e.target.closest && e.target.closest(".slide-thumb");
  if (!thumb || (e.button && e.button !== 0)) return;
  const el = thumb.closest(".slide-close");
  slide = { el, x0: e.clientX, id: e.pointerId, x: 0 };
  resetSlide(el, false);
  try { thumb.setPointerCapture(e.pointerId); } catch (err) {}
  e.preventDefault();
 });
 document.addEventListener("pointermove", e => { if (slide && e.pointerId === slide.id) slide.x = setSlide(slide.el, e.clientX - slide.x0); });
 const endSlide = e => {
  if (!slide || e.pointerId !== slide.id) return;
  const sl = slide; slide = null;
  if (e.type === "pointerup" && sl.x >= slideMax(sl.el) * 0.85) closeAccount(sl.el.dataset.account);
  else resetSlide(sl.el, true);
 };
 document.addEventListener("pointerup", endSlide);
 document.addEventListener("pointercancel", endSlide);
 // ===== Drag an account onto another account (transfer / send / multi-hop / request / link) =====
 const SVGNS = "http://www.w3.org/2000/svg";
 const wire = document.createElementNS(SVGNS, "svg");
 wire.setAttribute("class", "drag-wire");
 wire.innerHTML = '<path class="wire-base"/><path class="wire-flow"/><circle class="wire-dot wire-a" r="5.5"/><circle class="wire-dot wire-b" r="5.5"/><g class="wire-pill"><rect rx="9" height="18"/><text></text></g>';
 document.body.appendChild(wire);
 const wEl = sel => wire.querySelector(sel);
 const tileCenter = el => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
 function drawWire(a, b, label, unlinked) {
  const sag = Math.min(90, 18 + Math.hypot(b.x - a.x, b.y - a.y) * 0.22);
  const c1 = { x: a.x + (b.x - a.x) * 0.3, y: a.y + (b.y - a.y) * 0.3 + sag }, c2 = { x: a.x + (b.x - a.x) * 0.7, y: a.y + (b.y - a.y) * 0.7 + sag };
  const d = "M" + a.x + " " + a.y + " C" + c1.x + " " + c1.y + " " + c2.x + " " + c2.y + " " + b.x + " " + b.y;
  wEl(".wire-base").setAttribute("d", d); wEl(".wire-flow").setAttribute("d", d);
  [[".wire-a", a], [".wire-b", b]].forEach(([sel, pt]) => { wEl(sel).setAttribute("cx", pt.x); wEl(sel).setAttribute("cy", pt.y); });
  wire.classList.toggle("locked", !!label && !unlinked);
  wire.classList.toggle("unlinked", !!label && !!unlinked);
  if (!label) return;
  const m = { x: (a.x + 3 * c1.x + 3 * c2.x + b.x) / 8, y: (a.y + 3 * c1.y + 3 * c2.y + b.y) / 8 };
  const t = wEl(".wire-pill text"), r = wEl(".wire-pill rect"), w = label.length * 7 + 16;
  t.textContent = label; t.setAttribute("x", m.x); t.setAttribute("y", m.y);
  r.setAttribute("x", m.x - w / 2); r.setAttribute("y", m.y - 9); r.setAttribute("width", w);
 }
 let drag = null, suppressClick = false;
 const clearDropTargets = () => $$(".drop-target").forEach(n => n.classList.remove("drop-target"));
 const tileAt = (x, y) => { const el = document.elementFromPoint(x, y); return el && el.closest("[data-drag-kind]"); };
 function dropOk(d, dst) {
  if (!dst || dst === d.el || dst.dataset.dragKind !== "account") return false;
  return d.own ? dst.dataset.dragId !== d.id : dst.dataset.dragOwn === "1";
 }
 function wireInfo(d, dst) {
  if (!d.own) return { label: "Request", unlinked: false };
  const hops = findRoute(d.id, dst.dataset.dragId);
  if (!hops) return { label: "Link", unlinked: true };
  if (hops.length > 1) return { label: hops.length + " steps", unlinked: false };
  return { label: dst.dataset.dragOwn === "1" ? "Move" : "Pay", unlinked: false };
 }
 function dimUnreachable(d) {
  $$('a.picto-box[data-drag-kind="account"]').forEach(t => {
   if (t === d.el) return;
   const ok = d.own ? !!findRoute(d.id, t.dataset.dragId) : t.dataset.dragOwn === "1";
   t.classList.toggle("drag-dim", !ok);
  });
  $$(".picto-add").forEach(t => t.classList.add("drag-dim"));
 }
 function endDrag() { drag = null; wire.classList.remove("on", "locked", "unlinked"); clearDropTargets(); $$(".drag-dim").forEach(n => n.classList.remove("drag-dim")); if (suppressClick) setTimeout(() => { suppressClick = false; }, 0); }
 document.addEventListener("pointerdown", e => {
  suppressClick = false;
  if (e.button && e.button !== 0) return;
  if (sortMode) {
   const t = e.target.closest && e.target.closest('#accounts-grid a.picto-box[data-drag-kind="account"]');
   if (t) { clearSortClone(); sortDrag = { el: t, x: e.clientX, y: e.clientY, pid: e.pointerId, active: false }; }
   return;
  }
  const el = e.target.closest && e.target.closest("[data-drag-kind]");
  if (!el) return;
  drag = { el, own: el.dataset.dragOwn === "1", id: el.dataset.dragId, label: el.dataset.dragLabel || "", x: e.clientX, y: e.clientY, pid: e.pointerId, active: false };
 });
 document.addEventListener("pointermove", e => {
  if (sortDrag && e.pointerId === sortDrag.pid) {
   if (!sortDrag.active) {
    if (Math.hypot(e.clientX - sortDrag.x, e.clientY - sortDrag.y) < 6) return;
    sortDrag.active = true; suppressClick = true;
    liftSortTile(sortDrag, e);
    try { sortDrag.el.setPointerCapture(e.pointerId); } catch (err) {}
   }
   e.preventDefault();
   const grid = $("#accounts-grid"), tiles = $$('#accounts-grid a.picto-box[data-drag-kind="account"]');
   const over = tiles.find(t => { if (t === sortDrag.el) return false; const r = t.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; });
   if (over) flipSortMove(grid, sortDrag.el, over);
   if (sortClone) placeSortClone(sortDrag, e.clientX, e.clientY);
   return;
  }
  if (!drag || e.pointerId !== drag.pid) return;
  if (!drag.active) {
   if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 10) return;
   drag.active = true; suppressClick = true;
   dimUnreachable(drag);
   try { drag.el.setPointerCapture(e.pointerId); } catch (err) {}
  }
  e.preventDefault();
  clearDropTargets();
  const dst = tileAt(e.clientX, e.clientY), ok = dropOk(drag, dst);
  if (ok) dst.classList.add("drop-target");
  wire.classList.add("on");
  const info = ok ? wireInfo(drag, dst) : { label: "", unlinked: false };
  drawWire(tileCenter(drag.el), ok ? tileCenter(dst) : { x: e.clientX, y: e.clientY }, info.label, info.unlinked);
 });
 document.addEventListener("pointerup", e => {
  if (sortDrag && e.pointerId === sortDrag.pid) {
   const d = sortDrag; endSortDrag();
   if (d.active) settleSortTile(d);
   if (suppressClick) setTimeout(() => { suppressClick = false; }, 0);
   return;
  }
  if (!drag || e.pointerId !== drag.pid) return;
  const d = drag; endDrag();
  if (!d.active) return;
  const dst = tileAt(e.clientX, e.clientY);
  if (!dropOk(d, dst)) return;
  const did = dst.dataset.dragId, dstOwn = dst.dataset.dragOwn === "1";
  if (!d.own) goHash("#new-slip?command=request&party=" + enc(d.id) + "&note=" + enc(dst.dataset.dragLabel || ""));
  else if (dstOwn) goHash("#new-slip?command=transfer&from=" + enc(d.id) + "&to=" + enc(did));
  else goHash("#new-slip?command=pay&from=" + enc(d.id) + "&to=" + enc(did));
 });
 document.addEventListener("pointercancel", e => { if (sortDrag && e.pointerId === sortDrag.pid) { const d = sortDrag; endSortDrag(); if (d.active) settleSortTile(d); } endDrag(); });
 window.addEventListener("blur", endDrag);
 document.addEventListener("click", e => { if (sortMode && e.target.closest && e.target.closest('#accounts-grid a.picto-box:not(.picto-add)')) { e.preventDefault(); e.stopPropagation(); return; } if (sortMode && !suppressClick && e.target.closest && !e.target.closest('.picto-box, button, a, input, select, textarea, .modal')) return setSortMode(false); if (suppressClick) { suppressClick = false; e.preventDefault(); e.stopPropagation(); } }, true);
 document.addEventListener("dragstart", e => { if (e.target.closest && e.target.closest("[data-drag-kind]")) e.preventDefault(); });
 // Hash links navigate in memory only, so the URL stays clean (padding).
 document.addEventListener("click", e => {
  if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest && e.target.closest('a[href^="#"]');
  if (!a) return;
  e.preventDefault();
  goHash(a.getAttribute("href"));
 });
 ["input", "change"].forEach(t => document.addEventListener(t, e => { if (view && e.target.closest && e.target.closest(".modal.open")) syncUrl(); }));
 ["slip-from", "slip-receiver"].forEach(id => { const el = document.getElementById(id); if (el) { el.addEventListener("input", updateNewSlipRoute); el.addEventListener("change", updateNewSlipRoute); } });
 document.addEventListener("click", e => { const b = e.target.closest && e.target.closest("[data-slip-command]"); if (!b) return; e.preventDefault(); syncNewSlipFields(b.getAttribute("data-slip-command")); updateNewSlipRoute(); if (view && view.key === "new-slip") syncUrl(); });
 // ===== CSV / TSV / JSON importer (source: importer.scroll) =====
 const importer = createMoneyImporter({
  $, $$, esc, PROVIDER_KEYS, matchProvider, fullLog, accountAddr, cleanOwner, isFiat, serializeTx, openModal, closeAndClear, refresh, render, BINARY_EXT_RE, importSlipsFile, importSlipsText, handleDroppedFiles,
  get state() { return state; },
  get txLog() { return txLog; }, set txLog(v) { txLog = v; },
  get overrideSeed() { return overrideSeed; }, set overrideSeed(v) { overrideSeed = v; },
  preservingImportView, jumpViewToDataIfEmpty, cancelPendingDemoLoad: () => { demoLoadSeq++; },
 });
 const { impHandleFile, impLooksTabular, impLoadText } = importer;
 // ===== Boot: read the history file from the URL and replay it =====
 // ===== Live ID filtering: every id input declares data-id-pattern; bad characters are stripped as you type or paste =====
 const ID_BAD = { accountid: /[^A-Za-z0-9.]/g, alnum: /[^A-Za-z0-9]/g, addr: /[^A-Za-z0-9_@.\/-]/g, nospace: /\s/g };
 const idBadRe = el => el && el.getAttribute && ID_BAD[el.getAttribute("data-id-pattern")];
 function cleanIdInput(el) {
  const bad = idBadRe(el);
  if (!bad) return;
  const clean = s => s.replace(bad, "");
  const v = el.value, c = clean(v);
  if (c === v) return;
  const st = el.selectionStart, d = st == null ? 0 : st - clean(v.slice(0, st)).length;
  el.value = c;
  if (st != null) { try { el.setSelectionRange(st - d, st - d); } catch (err) {} }
 }
 const dotBlocked = (el, data) => el && el.getAttribute && el.getAttribute("data-id-pattern") === "accountid" && data === "." && (!el.value || String(el.value).endsWith("."));
 document.addEventListener("beforeinput", e => { const bad = idBadRe(e.target); if (bad && e.data && (!e.data.replace(bad, "") || dotBlocked(e.target, e.data))) e.preventDefault(); });
 document.addEventListener("keydown", e => { const bad = idBadRe(e.target); if (bad && e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey && (bad.test(e.key) || dotBlocked(e.target, e.key))) e.preventDefault(); });
 document.addEventListener("input", e => cleanIdInput(e.target));
 document.addEventListener("paste", e => { if (idBadRe(e.target)) setTimeout(() => cleanIdInput(e.target), 0); });
 // ===== View URL state: visual settings live in the query string so refresh / shared links restore the same view =====
 // board=calendar|map (bowl is the default), range=3mo|12mo, month=YYYY-MM (the shown month, or year for 12mo),
 // zoom=country|state|city (map zoom), hide=in,out,neu (hidden slip categories), q=search text,
 // maxAccounts=N|all (default 100), maxSlips=N|all (default 1000), maxSlipsPerDay=N|all (optional fixed per-pile cap; default automatic).
 // Defaults are left out, so the default view keeps a clean URL. The slips log itself never goes in the URL.
 const VIEW_KEYS = ["board", "range", "month", "zoom", "hide", "q", "maxAccounts", "maxSlips", "maxSlipsPerDay"];
 const parseCapParam = (raw, fallback) => {
  if (raw == null || raw === "") return fallback;
  const s = String(raw).trim().toLowerCase();
  if (s === "all" || s === "infinity") return Infinity;
  const n = parseInt(s, 10);
  return isFinite(n) && n >= 1 ? n : fallback;
 };
 const ymParam = (y, m) => y + "-" + String(m + 1).padStart(2, "0");
 // An incoming ?... can be an old shared log (Patch rows like createFile=id=me), view settings, or both.
 // A part is a view setting only if its key is a view key followed by "=" and it is not a Patch row (which has more "=").
 function splitIncomingSearch(search) {
  const raw = String(search || "").replace(/^\?/, "");
  const view = {}, log = [];
  raw.split("&").forEach(part => {
   if (!part) return;
   const eq = part.indexOf("=");
   const key = eq > 0 ? part.slice(0, eq) : "";
   if (eq > 0 && VIEW_KEYS.includes(key) && part.indexOf("=", eq + 1) < 0) {
    try { view[key] = decodeURIComponent(part.slice(eq + 1).replace(/\+/g, " ")); } catch (e) { view[key] = part.slice(eq + 1); }
   } else log.push(part);
  });
  return { view, log: log.join("&") };
 }
 function applyViewParams(v) {
  if (v.board === "map" || v.board === "calendar" || v.board === "bowl") calBoardMode = v.board;
  if (CAL_RANGES.includes(v.range)) calRange = v.range;
  const m = /^(\d{4})-(\d{1,2})$/.exec(v.month || "");
  if (m && +m[2] >= 1 && +m[2] <= 12) { calYear = +m[1]; calMonth = +m[2] - 1; }
  else if (/^\d{4}$/.test(v.month || "")) calYear = +v.month;
  if (MAP_ZOOM_LEVELS.includes(v.zoom)) mapZoom = v.zoom;
  if (v.hide != null) { const hidden = String(v.hide).split(","); ["in", "out", "neu"].forEach(c => { calFilter[c] = !hidden.includes(c); }); }
  if (v.q != null) calQuery = String(v.q);
  if (v.maxAccounts != null) maxAccounts = parseCapParam(v.maxAccounts, DEFAULT_MAX_ACCOUNTS);
  if (v.maxSlips != null) maxSlips = parseCapParam(v.maxSlips, DEFAULT_MAX_SLIPS);
  if (v.maxSlipsPerDay != null) maxSlipsPerDay = parseCapParam(v.maxSlipsPerDay, null);
  try { localStorage.removeItem("slips.mapZoom"); } catch (e) {} // old view-only key, now kept in the URL
 }
 function viewQuery() {
  const parts = [];
  const add = (k, val) => parts.push(k + "=" + encodeURIComponent(val));
  if (calBoardMode !== "bowl") add("board", calBoardMode);
  if (calRange !== "1mo") add("range", calRange);
  const now = new Date();
  if (calYear !== now.getFullYear() || calMonth !== now.getMonth()) add("month", ymParam(calYear, calMonth));
  if (mapZoom !== "world") add("zoom", mapZoom);
  const hidden = ["in", "out", "neu"].filter(c => !calFilter[c]);
  if (hidden.length) add("hide", hidden.join(","));
  if (calQuery) add("q", calQuery);
  if (maxAccounts !== DEFAULT_MAX_ACCOUNTS) add("maxAccounts", maxAccounts === Infinity ? "all" : String(maxAccounts));
  if (maxSlips !== DEFAULT_MAX_SLIPS) add("maxSlips", maxSlips === Infinity ? "all" : String(maxSlips));
  if (maxSlipsPerDay != null) add("maxSlipsPerDay", maxSlipsPerDay === Infinity ? "all" : String(maxSlipsPerDay));
  return parts.length ? "?" + parts.join("&") : "";
 }
 let viewUrlReady = false; // don't touch the URL until boot has read the incoming log / deep link
 function syncViewUrl(force) {
  if (!viewUrlReady && !force) return;
  viewUrlReady = true;
  const search = viewQuery();
  if (location.search === search && !location.hash) return;
  const url = location.pathname + search;
  try { history.replaceState(history.state, "", url); }
  catch (e) {}
 }
 async function boot() {
  const incomingHash = location.hash; // captured before persist() clears the URL
  const incoming = splitIncomingSearch(location.search);
  applyViewParams(incoming.view);
  let qs = incoming.log;
  if (!qs) { try { qs = localStorage.getItem(LAST_KEY) || ""; } catch (e) {} } // an old shared ?... URL is still read once, then stripped by persist()
  let welcome = false;
  if (qs) {
   try {
    const isFull = qs === "fullHistory" || qs.startsWith("fullHistory&");
    const raw = isFull ? (qs === "fullHistory" ? "" : qs.slice("fullHistory&".length)) : qs;
    const txs = raw ? normalizeSlips(patchToLog(raw)) : [];
    if (isFull) { overrideSeed = true; txLog = txs; }
    else if (txs.length) txLog = txs;
   } catch (e) { }
  } else {
   let demo = "";
   try { demo = localStorage.getItem(DEMO_KEY) || ""; } catch (e) {}
   if (demo) { demoId = isDemoId(demo) ? demo : DEFAULT_DEMO; txLog = []; overrideSeed = false; }
   else {
    txLog = [{ command: "createFile", time: formatHumanTime(nowSec()), id: "me" }];
    overrideSeed = true;
    welcome = true;
   }
  }
  state = replay(fullLog());
  render();
  persist();
  const bootLazy = !overrideSeed && !qs ? lazyDemoOf(demoId) : null;
  if (bootLazy) {
   const seq = ++demoLoadSeq;
   const hadMonth = incoming.view.month != null; // an explicit month in the URL is respected on reload
   loadLazyDemo(bootLazy).then(() => {
    if (seq !== demoLoadSeq || overrideSeed || demoId !== bootLazy.id) return;
    state = replay(fullLog());
    if (!hadMonth) jumpViewToDataIfEmpty();
    render();
    persist();
   }, err => {
    if (seq !== demoLoadSeq) return;
    showImportErrorModal("Couldn’t load the " + bootLazy.label + " demo.", err && err.message ? err.message : "", false);
   });
  }
  // Load an incoming deep link once, then clear the hash (the view query stays).
  routeHash = incomingHash;
  route();
  cleanUrl();
  if (welcome) openWelcome();
 }
 boot();
 // Expose a tiny API so a backend can be added later without touching the UI.
 window.Slips = { get state() { return state; }, get log() { return logToText(fullLog()); }, parseLog, replay, render };
})();
