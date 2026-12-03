// Import of account statements from a bank (CSV).
// Tested on an ICA Banken export: "Datum;Text;Typ;Belopp;Saldo", amounts like "-1 234,56 kr".
// Column names from other Swedish banks (Swedbank, Handelsbanken, SEB, Nordea) are recognised too.

const DATE_COLUMNS = ["datum", "bokföringsdag", "bokforingsdag", "transaktionsdatum", "bokföringsdatum", "date"];
const TEXT_COLUMNS = ["text", "beskrivning", "rubrik", "specifikation", "mottagare", "namn", "description", "referens"];
const AMOUNT_COLUMNS = ["belopp", "amount", "summa"];
const TYPE_COLUMNS = ["typ", "transaktionstyp", "type"];
const BALANCE_COLUMNS = ["saldo", "bokfört saldo", "bokfort saldo", "behållning", "balance"];

import { flowOf } from "./txType.js";

// ---------- Reading the file ----------

// Bank files are UTF-8 or Windows-1252 (older exports) – try UTF-8 first.
export function decodeFile(buffer) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder("windows-1252").decode(buffer);
  }
}

function detectDelimiter(line) {
  const counts = [";", "\t", ","].map((d) => [d, line.split(d).length]);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][0];
}

// Splits one CSV line, respecting "quoted; fields".
function splitLine(line, delimiter) {
  const out = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        quoted = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === delimiter) {
      out.push(field);
      field = "";
    } else {
      field += ch;
    }
  }
  out.push(field);
  return out.map((value) => value.trim());
}

// Column names are checked in priority order (e.g. "Beskrivning" before "Referens").
function findColumn(header, names) {
  const normalized = header.map((name) => name.toLowerCase().replace(/^\ufeff/, "").trim());
  for (const name of names) {
    const index = normalized.indexOf(name);
    if (index !== -1) return index;
  }
  return -1;
}

// "-1 234,56 kr" -> -1234.56 ; "1234.5" -> 1234.5 ; invalid -> null
export function parseBankAmount(text) {
  let clean = String(text).replace(/kr|sek/gi, "").replace(/\s/g, "");
  clean = clean.replace(/\u2212/g, "-");
  if (/,\d{1,2}$/.test(clean)) clean = clean.replace(/\./g, "").replace(",", ".");
  else clean = clean.replace(/,/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(clean)) return null;
  return Number(clean);
}

// "2026-11-20", "20261120", "20.11.2026", "20/11/2026" -> "2026-11-20"
export function parseBankDate(text) {
  const value = String(text).trim();
  let match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return `${match[1]}-${match[2]}-${match[3]}`;
  match = value.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (match) return `${match[1]}-${match[2]}-${match[3]}`;
  match = value.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
  if (match) return `${match[3]}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}`;
  return null;
}

// "Circle K Eslov         Eslov          Se " -> "Circle K Eslov Eslov Se"
export function cleanText(text) {
  return String(text).replace(/\s+/g, " ").trim();
}

// Key for learned categories: lowercase, no digits or punctuation.
// "Lidl369eslov" -> "lidl eslov", "Swish Anna Svensson" -> "swish anna svensson"
export function merchantKey(text) {
  return cleanText(text)
    .toLowerCase()
    .replace(/[0-9]+/g, " ")
    .replace(/[^\p{L}\s&]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Parses a CSV file. Returns { rows, skippedPending, latestBalance, error }.
 * Each row: { date, description, amount (always > 0), type, bankType, key, importId }
 */
export function parseBankCsv(text) {
  const lines = text.replace(/^\ufeff/, "").split(/\r?\n/).filter((line) => line.trim() !== "");
  if (lines.length < 2) return { rows: [], skippedPending: 0, error: "empty" };

  // The header is the first line that has a date column and an amount column
  let headerIndex = -1;
  let delimiter = ";";
  let columns = null;
  for (let i = 0; i < Math.min(lines.length, 15); i += 1) {
    delimiter = detectDelimiter(lines[i]);
    const header = splitLine(lines[i], delimiter);
    const date = findColumn(header, DATE_COLUMNS);
    const amount = findColumn(header, AMOUNT_COLUMNS);
    if (date !== -1 && amount !== -1) {
      columns = {
        date,
        amount,
        text: findColumn(header, TEXT_COLUMNS),
        type: findColumn(header, TYPE_COLUMNS),
        balance: findColumn(header, BALANCE_COLUMNS),
      };
      headerIndex = i;
      break;
    }
  }
  if (!columns) return { rows: [], skippedPending: 0, error: "columns" };

  const rows = [];
  const seen = {};
  let skippedPending = 0;
  // The account balance after the newest booked transaction (if the file has a balance column)
  let latestBalance = null;

  for (const line of lines.slice(headerIndex + 1)) {
    const cells = splitLine(line, delimiter);
    const bankType = columns.type !== -1 ? cells[columns.type] || "" : "";

    // Pending card payments come back later as an ordinary row – skip them
    if (/reserverat|preliminär|pending/i.test(bankType)) {
      skippedPending += 1;
      continue;
    }

    const date = parseBankDate(cells[columns.date]);
    const signed = parseBankAmount(cells[columns.amount]);
    if (!date || signed === null || signed === 0) continue;

    if (columns.balance !== -1) {
      const balance = parseBankAmount(cells[columns.balance]);
      // Newest date wins; on the same date the first row in the file
      // (banks list the newest transaction first)
      if (balance !== null && (!latestBalance || date > latestBalance.date)) {
        latestBalance = { amount: balance, date };
      }
    }

    const description = cleanText(columns.text !== -1 ? cells[columns.text] : bankType) || "–";
    const amount = Math.abs(signed);

    // The same purchase can occur twice on the same day (e.g. two identical subscriptions),
    // so the n-th occurrence gets its own number. This lets a second import of an
    // overlapping file recognise exactly the rows that are already in.
    const base = `${date}|${signed.toFixed(2)}|${description.toLowerCase()}`;
    seen[base] = (seen[base] || 0) + 1;

    rows.push({
      date,
      description,
      amount,
      type: signed < 0 ? "expense" : "income",
      // Type based on the sign alone; the row can later become a "transfer"
      baseType: signed < 0 ? "expense" : "income",
      direction: signed < 0 ? "out" : "in",
      bankType,
      key: merchantKey(description),
      importId: `${base}|${seen[base]}`,
    });
  }

  return { rows, skippedPending, latestBalance, error: rows.length === 0 ? "rows" : null };
}

// ---------- Categories ----------

// Built-in rules for Swedish shops and companies. The first match wins,
// so the more specific ones (e.g. "ica försäkring") come before the general ones ("ica").
const RULES = [
  // Transfers between your own accounts and cash – not shopping
  [/^överföring|^overforing|^revolut|^bankomat|^uttag|kontantuttag/, "Other"],

  // Income
  [/^lön\b|\blön$|\bloneutbetalning|\blön från/, "Salary", "income"],

  // Savings and investments
  [/månadssparande|mikrospar|\bisk\b|avanza|nordnet|sparkonto/, "Savings"],
  [/pension|\bppm\b|\bamf\b|\bspp\b/, "Pension"],

  // Insurance (before ICA, Klarna and the banks)
  [/försäkr|forsakr|länsförsäkringar|lansforsakringar|\bif skade|folksam|trygg hansa|trygg-hansa|hedvig|mysafety|trafikförsäkringsföreningen|vikingvagassistans|viking/, "Insurance"],

  // Loans, credit, mortgages
  [/bolån|bolan|\blån\b|\blan \d|santander|collector|bluestep|resurs bank|entercard|seb kort|ica banken|prioritet finans|svea bank|walley|medmera bank|nordax|avida|klarna bank|swish klarna|^k klarna$|lendo|qliro/, "Credit"],

  // Electricity and energy
  [/kraftringen|ellevio|vattenfall|\be ?on\b|tibber|fortum|göteborg energi|svea solar|solar as a service|greenely|skellefteå kraft|jämtkraft|öresundskraft|oresundskraft/, "Electricity"],

  // Phone
  [/telia|tele2|telenor|hi3g|\btre\b|comviq|halebop|hallon|vimla|fello|chilimobil/, "Phone"],

  // Internet
  [/bahnhof|bredband|ownit|com hem|comhem|stofa|tele ?2 bredband|ip only/, "Internet"],

  // Housing, home, waste, hardware stores
  [/hyra|\bbrf\b|riksbyggen|\bhsb\b|renhållning|renhallning|va-avgift|vatten och avlopp|jula|jem & fix|jem fix|bauhaus|byggmax|\bjysk\b|ikea|clas ohlson|biltema|bygglan|beijer|hornbach|k rauta|\bmio\b|rusta/, "Housing"],

  // Health
  [/apotek|apotea|kronans|lloyds|dozapotek|apteka|rossmann|synsam|specsavers|ogonlakar|ögonläkar|tandläkar|tandlakar|vårdcentral|vardcentral|gonlkarna|pharma|1177|praktikertjänst/, "Health"],

  // Transport, fuel, parking, tolls, car
  [/circle k|preem|okq8|\bst ?1\b|\bingo\b|shell|q ?star|tanka|\bmol\b|orlen|parkster|aimo|easypark|apcoa|parkering|trängselskatt|trangselskatt|fordonsskatt|transportstyrelsen|carspect|bilprovning|besikt|minbilkoll|skånetrafiken|skanetrafiken|\bsj\b|västtrafik|\bsl\b|uber|bolt|taxi|däck|dack|\bprom\b|stena line|polferries|tt line|unity line|öresundsbron|oresundsbron/, "Transport"],

  // Restaurants and takeaway
  [/pizz|restaurang|restaurant|restauracja|ristorante|grill|burger|mcdonald|max hamburg|sushi|pastamannen|café|cafe|kafé|espresso house|foodora|wolt|uber eats|kebab|thai|bistro|krog/, "Restaurant"],

  // Sweets and snacks
  [/godis|pressbyrån|pressbyran|7 eleven|7-eleven|karamell/, "Sweets"],

  // Gifts and donations
  [/förbund|foerbund|insamling|cancerfond|röda korset|roda korset|unicef|läkare utan gränser|blomsterlandet|interflora|presentkort/, "Gifts"],

  // Groceries (after "ica försäkring", "ica banken", "apotek hjärtat ica")
  [/\bica\b|coop|willys|lidl|hemköp|hemkop|city gross|citygross|netto|mathem|matsmart|\bzabka\b|\bżabka\b|biedronka|tempo|handlar'n|handlarn|axfood|polsca/, "Food"],

  // Subscriptions and digital services
  [/netflix|disney|spotify|\bhbo\b|\bmax\b|viaplay|youtube|google one|google|apple com|apple\.com|icloud|\btvn\b|grok|openai|chatgpt|anthropic|claude|microsoft|adobe|storytel|bookbeat|klarna mem|everai|simply com|aspiegel|patreon|amazon prime|cmore|tv4/, "Subscriptions"],

  // Clothes
  [/h&m|\bhm\b|kappahl|lindex|zalando|dressmann|stadium|intersport|jack & jones|vero moda|boozt/, "Clothes"],

  // Pets
  [/zoo|djurmagazinet|musti|veterinär|veterinar|djursjukhus|bozita/, "Pets"],

  // Kids
  [/lekia|br leksaker|babyland|jollyroom|polarn o pyret/, "Kids"],

  // Entertainment
  [/systembolaget|\bbio\b|filmstaden|steam|playstation|xbox|nintendo|ticketmaster|liseberg/, "Entertainment"],
];

// Obvious transfers between your own accounts / loan payouts – not counted
// as income or expenses. Everything else you mark yourself with the ⇄ toggle.
const TRANSFER_RULES = /^överföring|^overforing|^revolut|utbetalning lån|utbetalning lan|^egen överföring/;

/**
 * Suggested type: a learned rule (typeRules[key] = true -> transfer, false -> not),
 * otherwise the built-in rules, otherwise based on the sign.
 */
export function suggestType(row, typeRules = {}) {
  if (typeRules[row.key] === true) return "transfer";
  if (typeRules[row.key] === false) return row.baseType;
  const texts = [row.key, cleanText(row.description).toLowerCase()];
  return texts.some((text) => TRANSFER_RULES.test(text)) ? "transfer" : row.baseType;
}

/** Suggested category for a row: first a learned rule, then the built-in ones. */
export function suggestCategory(row, learned = {}) {
  if (learned[row.key]) return learned[row.key];
  // Check both the key (without digits/punctuation) and the original text in lowercase,
  // so that "Okq8", "St1" or "Hi3g" are matched too.
  const texts = [row.key, cleanText(row.description).toLowerCase()];
  for (const [pattern, category, onlyType] of RULES) {
    if (onlyType && onlyType !== (row.baseType || row.type)) continue;
    if (texts.some((text) => pattern.test(text))) return category;
  }
  return "Other";
}

// ---------- Duplicates ----------

const DAY = 24 * 60 * 60 * 1000;
// How far apart (in days) your own entry and the bank's booking may be. A bill is often entered
// when the invoice comes or the payment is set up, and booked by the bank days or weeks later.
const WINDOW_SAME_NAME_EXACT = 20; // same name and exactly the same amount
const WINDOW_SAME_NAME = 10; // same name, similar amount
const WINDOW_OTHER = 6; // exactly the same amount, or the same category with a similar amount
// Big fixed payments (mortgage, loans) are often entered on one day and paid by the bank on
// another, under a different name ("Mortgage" vs "Xyz Bolån"). For amounts from 1 000 kr:
const WINDOW_BIG = 14; // exactly the same amount, or same category and almost the same amount (±3 %)
const BIG_AMOUNT = 1000;

function dayNumber(iso) {
  return Math.round(Date.UTC(...iso.split("-").map((v, i) => (i === 1 ? Number(v) - 1 : Number(v)))) / DAY);
}

// Words the bank puts in front of the name – they say how it was paid, not to whom
const PAYMENT_WORDS = new Set(["swish", "betalning", "autogiro", "kortköp", "bankgiro", "plusgiro", "e-faktura", "faktura", "överföring"]);

// First "real" word of a description: "53598793 Kraftringen Nät Ab" -> "kraftringen",
// "Swish Svea Solar Park Energy Ab" -> "svea"
export function firstWord(text) {
  const words = String(text)
    .toLowerCase()
    .replace(/[0-9]+/g, " ")
    .replace(/[^\p{L}\s-]/gu, " ")
    .split(/\s+/)
    .filter((part) => part.replace(/-/g, "").length >= 3);
  const word = words.find((part) => !PAYMENT_WORDS.has(part)) || words[0] || "";
  return word.replace(/-/g, "");
}

// Similar amount: ±25 % from 1 000 kr (bills that vary, e.g. electricity), ±10 % for smaller amounts
function similarAmount(a, b) {
  const base = Math.max(a, b);
  return Math.abs(a - b) <= base * (base >= 1000 ? 0.25 : 0.1);
}

/**
 * Marks rows that are already in the app. Rows need `category` (suggested) set.
 *  - "existing": imported before (same importId) – locked
 *  - "possible": a transaction you added by hand or from the bills list, with the same direction
 *    (in/out) – see the passes below for how close the amount, name and date must be.
 *    E.g. you entered "Kraftringen 1 766 kr" on the 18th and the bank booked it on the 30th.
 *    `duplicateOf` holds that transaction.
 * The passes go from the surest match to the loosest, each transaction can only be used once,
 * and the closest amount, then the closest date wins.
 */
export function markDuplicates(rows, items) {
  const imported = new Set(items.filter((item) => item.importId).map((item) => item.importId));
  const manual = items
    .filter((item) => !item.importId)
    .map((item) => ({
      item,
      flow: flowOf(item),
      day: dayNumber(item.date),
      // its own name, plus the names the bank uses for its bill ("santander" for "MG leasing")
      words: new Set([firstWord(item.description), ...(item.bankNames || [])].filter(Boolean)),
      used: false,
    }));

  const result = rows.map((row) =>
    imported.has(row.importId) ? { ...row, duplicate: "existing", duplicateOf: null } : { ...row, duplicate: null, duplicateOf: null }
  );

  const near = (candidate, row, days) =>
    !candidate.used && candidate.flow === row.direction && Math.abs(candidate.day - dayNumber(row.date)) <= days;

  const claim = (row, days, test) => {
    const day = dayNumber(row.date);
    const match = manual
      .filter((candidate) => near(candidate, row, days) && test(candidate))
      .sort(
        (a, b) =>
          Math.abs(a.item.amount - row.amount) - Math.abs(b.item.amount - row.amount) ||
          Math.abs(a.day - day) - Math.abs(b.day - day)
      )[0];
    if (!match) return;
    match.used = true;
    row.duplicate = "possible";
    row.duplicateOf = match.item;
  };

  const pass = (days, test) =>
    result.filter((row) => !row.duplicate).forEach((row) => claim(row, days, (candidate) => test(candidate, row)));

  const exact = (candidate, row) => Math.abs(candidate.item.amount - row.amount) < 0.005;
  const sameName = (candidate, row) => {
    const word = firstWord(row.description);
    return word !== "" && candidate.words.has(word);
  };
  // 0. A bill you marked "paid now" (paidOn): the bank booking from a couple of days before up to
  //    6 days after that day (or after its own date), almost the same amount (±2 %), any name –
  //    a late payment of "MG leasing 4 400" shows up as "Santander Consumer Bank 4 394".
  //    Of several fitting bookings: the same name first, then the same category, then a bill payment
  //    (bankgiro, autogiro, Swish) rather than a card purchase, then the closest day.
  manual
    .filter((candidate) => candidate.item.paidOn)
    .forEach((candidate) => {
      const paidDay = dayNumber(candidate.item.paidOn);
      const score = (row) =>
        (sameName(candidate, row) ? 8 : 0) +
        (candidate.item.category === row.category ? 4 : 0) +
        // bills are paid by bankgiro, autogiro or Swish – rarely with the card in a shop
        (row.bankType && !/kort/i.test(row.bankType) ? 2 : 0) +
        (exact(candidate, row) ? 1 : 0);
      const row = result
        .filter(
          (row) =>
            !row.duplicate &&
            candidate.flow === row.direction &&
            dayNumber(row.date) >= Math.min(candidate.day, paidDay) - 2 &&
            dayNumber(row.date) <= Math.max(candidate.day, paidDay) + 6 &&
            Math.abs(candidate.item.amount - row.amount) <= Math.max(candidate.item.amount, row.amount) * 0.02
        )
        .sort(
          (a, b) =>
            score(b) - score(a) || Math.abs(dayNumber(a.date) - paidDay) - Math.abs(dayNumber(b.date) - paidDay)
        )[0];
      if (!row) return;
      candidate.used = true;
      row.duplicate = "possible";
      row.duplicateOf = candidate.item;
    });

  // 1. Same name ("Kraftringen" = "53598793 Kraftringen Nät Ab") and exactly the same amount – up to 20 days apart
  pass(WINDOW_SAME_NAME_EXACT, (candidate, row) => sameName(candidate, row) && exact(candidate, row));
  // 2. Exactly the same amount, any name – up to 6 days apart
  pass(WINDOW_OTHER, (candidate, row) => exact(candidate, row));
  // 3. Same name (or the bill's learned bank name), similar amount (an electricity bill you
  //    estimated, a leasing that changed) – up to 10 days apart, 20 from 1 000 kr
  //    (a bill due on the 17th that the bank takes on the 30th)
  pass(
    WINDOW_SAME_NAME_EXACT,
    (candidate, row) =>
      sameName(candidate, row) &&
      similarAmount(candidate.item.amount, row.amount) &&
      (row.amount >= BIG_AMOUNT || Math.abs(dayNumber(row.date) - candidate.day) <= WINDOW_SAME_NAME)
  );
  // 4. Same category, almost the same amount (±2 %, the names differ so the amount must say it) –
  //    up to 6 days apart. Keeps two different suppliers in one category apart
  //    (e.g. two insurances of 149 and 159 kr, or two electricity bills of 1 800 and 2 000 kr).
  pass(
    WINDOW_OTHER,
    (candidate, row) =>
      candidate.item.category === row.category &&
      Math.abs(candidate.item.amount - row.amount) <= Math.max(candidate.item.amount, row.amount) * 0.02
  );
  // 5. Big amount, almost the same (±1 %), any name – up to 14 days apart
  //    ("Mortgage" on the 17th = "Xyz Bolån" on the 27th, which shrinks a little every month)
  pass(
    WINDOW_BIG,
    (candidate, row) =>
      row.amount >= BIG_AMOUNT &&
      Math.abs(candidate.item.amount - row.amount) <= Math.max(candidate.item.amount, row.amount) * 0.01
  );
  // 6. Big amount, same category, almost the same amount (±3 %) – up to 14 days apart
  //    ("Loan 5 000" on the 17th = "Betalning Lån 4 950" on the 30th, both Krediter)
  pass(
    WINDOW_BIG,
    (candidate, row) =>
      row.amount >= BIG_AMOUNT &&
      candidate.item.category === row.category &&
      Math.abs(candidate.item.amount - row.amount) <= Math.max(candidate.item.amount, row.amount) * 0.03
  );

  return result;
}

/**
 * Duplicates already in the app: pairs of a bank transaction (imported) and your own entry
 * (by hand or from the bills list) that are the same payment – same rules as markDuplicates.
 * Entries marked "not a duplicate" (notDuplicate) are left out.
 * Returns [{ bank, manual }] with the newest first.
 */
export function findDuplicatePairs(items) {
  const bankRows = items
    .filter((item) => item.importId)
    .map((item) => ({ ...item, direction: flowOf(item) }));
  const manual = items.filter((item) => !item.importId && !item.notDuplicate);
  return markDuplicates(bankRows, manual)
    .filter((row) => row.duplicate === "possible" && row.duplicateOf)
    .map((row) => ({ bank: row, manual: row.duplicateOf }))
    .sort((a, b) => b.bank.date.localeCompare(a.bank.date));
}

const GRACE_DAYS = 2; // the bank needs a day or two to book a payment

/**
 * Gives your transactions that came from a bill (recurringId) the names the bank uses for
 * that bill, so "MG leasing" is recognised as "Santander Consumer Bank" even when the amount changes.
 */
export function withBankNames(items, recurring = []) {
  const names = {};
  recurring.forEach((entry) => {
    if (entry.bankNames && entry.bankNames.length > 0) names[entry.id] = entry.bankNames;
  });
  return items.map((item) => (item.recurringId && names[item.recurringId] ? { ...item, bankNames: names[item.recurringId] } : item));
}

// The day the bank should show your payment: its date, or the day you marked it "paid now"
// (a late payment) if that's later
export function checkDay(item) {
  return item.paidOn && item.paidOn > item.date ? item.paidOn : item.date;
}

/**
 * How far the bank data reaches: the newest imported transaction, or the day the statement was
 * exported (saved with the balance at import), if later. Null without any import.
 */
export function bankReach(items, balance = null) {
  const newest = items.filter((item) => item.importId).reduce((max, item) => (!max || item.date > max ? item.date : max), null);
  const exported = balance && balance.source === "import" && newest ? balance.date : null;
  return exported && exported > newest ? exported : newest;
}

/**
 * Your own payments the bank data doesn't reach yet (dated after it, up to today) –
 * they can only be checked with a newer statement. Returns the transactions.
 */
export function notCheckedYet(items, balance = null, today = new Date()) {
  const reach = bankReach(items, balance);
  if (!reach) return [];
  const todayDay = dayNumber(
    `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`
  );
  return items.filter(
    (item) =>
      !item.importId &&
      !item.paidElsewhere &&
      item.type !== "income" &&
      dayNumber(checkDay(item)) + GRACE_DAYS > dayNumber(reach) &&
      dayNumber(item.date) <= todayDay
  );
}

/**
 * Your own entries (by hand or from the bills list) that the bank statement doesn't show:
 * the imported bank data covers the entry's date (plus a couple of days), but no bank
 * transaction matches it (same rules as the duplicate finder). Most likely not paid yet –
 * or paid from another account / in cash (then mark it `paidElsewhere`).
 * Returns a Set of transaction ids.
 */
export function notInBank(items, balance = null) {
  const bank = items.filter((item) => item.importId);
  if (bank.length === 0) return new Set();
  const from = bank.reduce((min, item) => (item.date < min ? item.date : min), bank[0].date);
  const to = dayNumber(bankReach(items, balance));

  const manual = items.filter((item) => !item.importId);
  const matched = new Set(
    markDuplicates(
      bank.map((item) => ({ ...item, direction: flowOf(item) })),
      manual
    )
      .filter((row) => row.duplicateOf)
      .map((row) => row.duplicateOf.id)
  );

  return new Set(
    manual
      .filter(
        (item) =>
          !item.paidElsewhere &&
          !matched.has(item.id) &&
          item.date >= from &&
          dayNumber(checkDay(item)) + GRACE_DAYS <= to
      )
      .map((item) => item.id)
  );
}
