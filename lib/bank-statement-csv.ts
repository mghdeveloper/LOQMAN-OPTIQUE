import { Prisma } from "@prisma/client";

export type ParsedBankStatementRow = {
  lineNumber: number;
  occurredAt: Date;
  amount: Prisma.Decimal;
  reference: string | null;
  description: string;
};

const DATE_HEADERS = new Set(["date", "transaction date", "operation date", "value date", "date operation"]);
const AMOUNT_HEADERS = new Set(["amount", "signed amount", "transaction amount", "value", "montant"]);
const DESCRIPTION_HEADERS = new Set(["description", "details", "detail", "memo", "label", "libelle", "transaction"]);
const REFERENCE_HEADERS = new Set(["reference", "ref", "transaction id", "reference number", "numero de reference"]);

function splitCsvRow(line: string, delimiter: string, rowNumber: number): string[] {
  const fields: string[] = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (quoted) {
      if (character === '"' && line[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
    } else if (character === delimiter) {
      fields.push(field);
      field = "";
    } else if (character === '"' && field.length === 0) {
      quoted = true;
    } else if (character === '"') {
      throw new Error(`Unexpected quote on CSV row ${rowNumber}.`);
    } else {
      field += character;
    }
  }
  if (quoted) throw new Error(`Unclosed quoted field on CSV row ${rowNumber}.`);
  fields.push(field);
  return fields.map((value) => value.trim());
}

function chooseDelimiter(header: string) {
  const candidates = [",", ";", "\t"];
  const counts = candidates.map((delimiter) => {
    let quoted = false;
    let count = 0;
    for (let index = 0; index < header.length; index += 1) {
      if (header[index] === '"' && header[index + 1] === '"' && quoted) {
        index += 1;
      } else if (header[index] === '"') {
        quoted = !quoted;
      } else if (!quoted && header[index] === delimiter) {
        count += 1;
      }
    }
    return count;
  });
  const maximum = Math.max(...counts);
  if (maximum < 2) throw new Error("CSV must include column headers separated by commas, semicolons, or tabs.");
  return candidates[counts.indexOf(maximum)];
}

function normalizeHeader(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
}

function parseAmount(value: string, rowNumber: number) {
  let normalized = value.replace(/[\s\u00a0\u202f]/g, "");
  const negativeByParentheses = /^\(.*\)$/.test(normalized);
  if (negativeByParentheses) normalized = normalized.slice(1, -1);
  if (normalized.startsWith("+")) normalized = normalized.slice(1);
  const separators = [...normalized.matchAll(/[.,]/g)].map((match) => match.index ?? 0);
  const lastSeparator = separators.length ? separators[separators.length - 1] : -1;
  let whole = normalized;
  let fraction = "";
  if (lastSeparator >= 0) {
    const trailingDigits = normalized.length - lastSeparator - 1;
    if (trailingDigits === 1 || trailingDigits === 2) {
      whole = normalized.slice(0, lastSeparator);
      fraction = normalized.slice(lastSeparator + 1);
    } else if (trailingDigits === 3 && /^-?\d{1,3}(?:[.,]\d{3})+$/.test(normalized)) {
      whole = normalized;
    } else {
      throw new Error(`Amount on CSV row ${rowNumber} must have at most two decimal places.`);
    }
  }
  whole = whole.replace(/[.,]/g, "");
  if (!/^-?\d+$/.test(whole) || !/^\d*$/.test(fraction)) throw new Error(`Invalid amount on CSV row ${rowNumber}.`);
  const signed = `${negativeByParentheses ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
  const amount = new Prisma.Decimal(signed);
  if (amount.isZero()) throw new Error(`Amount on CSV row ${rowNumber} cannot be zero.`);
  return amount.toDecimalPlaces(2);
}

function parseDate(value: string, rowNumber: number) {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
  const localized = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(value);
  const year = iso ? Number(iso[1]) : localized ? Number(localized[3]) : NaN;
  const month = iso ? Number(iso[2]) : localized ? Number(localized[2]) : NaN;
  const day = iso ? Number(iso[3]) : localized ? Number(localized[1]) : NaN;
  const result = new Date(Date.UTC(year, month - 1, day));
  if (!Number.isFinite(result.getTime()) || result.getUTCFullYear() !== year || result.getUTCMonth() !== month - 1 || result.getUTCDate() !== day) {
    throw new Error(`Invalid date on CSV row ${rowNumber}. Use YYYY-MM-DD or DD/MM/YYYY.`);
  }
  return result;
}

export function parseBankStatementCsv(contents: string, maximumRows = 5000): ParsedBankStatementRow[] {
  const normalized = contents.replace(/^\uFEFF/, "");
  const lines = normalized.split(/\r\n|\n|\r/).filter((line) => line.trim().length > 0);
  if (lines.length < 2) throw new Error("The statement file must contain a header and at least one transaction.");
  if (lines.length - 1 > maximumRows) throw new Error(`The statement file may contain at most ${maximumRows} transactions.`);
  const delimiter = chooseDelimiter(lines[0]);
  const headers = splitCsvRow(lines[0], delimiter, 1).map(normalizeHeader);
  const findColumn = (known: Set<string>) => headers.findIndex((header) => known.has(header));
  const dateIndex = findColumn(DATE_HEADERS);
  const amountIndex = findColumn(AMOUNT_HEADERS);
  const descriptionIndex = findColumn(DESCRIPTION_HEADERS);
  const referenceIndex = findColumn(REFERENCE_HEADERS);
  if (dateIndex < 0 || amountIndex < 0 || descriptionIndex < 0) {
    throw new Error("CSV needs date, amount, and description columns. Reference is optional.");
  }
  const width = headers.length;
  if (new Set(headers).size !== headers.length) throw new Error("CSV column headers must be unique.");
  return lines.slice(1).map((line, index) => {
    const lineNumber = index + 2;
    const values = splitCsvRow(line, delimiter, lineNumber);
    if (values.length !== width) throw new Error(`CSV row ${lineNumber} has ${values.length} fields; expected ${width}.`);
    const description = values[descriptionIndex];
    if (!description || description.length > 300) throw new Error(`Description on CSV row ${lineNumber} is required and limited to 300 characters.`);
    const reference = referenceIndex < 0 || !values[referenceIndex] ? null : values[referenceIndex];
    if (reference && reference.length > 100) throw new Error(`Reference on CSV row ${lineNumber} exceeds 100 characters.`);
    return {
      lineNumber,
      occurredAt: parseDate(values[dateIndex], lineNumber),
      amount: parseAmount(values[amountIndex], lineNumber),
      reference,
      description,
    };
  });
}
