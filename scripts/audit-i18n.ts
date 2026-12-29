import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { translateMessage, type Locale } from "../components/language-provider";
import { permissionI18nKeys } from "../lib/permission-i18n";

const root = process.cwd();
const localeList: Locale[] = ["fr", "ar"];
const providerPath = path.join(root, "components", "language-provider.tsx");
const excludedFiles = new Set([
  providerPath,
  path.join(root, "components", "optical-system-guide.tsx"),
  path.join(root, "scripts", "audit-i18n.ts"),
  path.join(root, "prisma", "bootstrap-admin.ts"),
  path.join(root, "prisma", "seed.ts"),
  path.join(root, "lib", "prisma.ts"),
]);
const providerSource = ts.createSourceFile(
  providerPath,
  fs.readFileSync(providerPath, "utf8"),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
let translationObject: ts.Expression | undefined;

function findTranslationObject(node: ts.Node): void {
  if (ts.isVariableDeclaration(node) && node.name.getText(providerSource) === "translations") {
    translationObject = node.initializer;
  }
  ts.forEachChild(node, findTranslationObject);
}
findTranslationObject(providerSource);
if (!translationObject || !ts.isObjectLiteralExpression(translationObject)) {
  throw new Error("Could not find the translation dictionaries.");
}

const registeredKeys = new Map<Locale, Set<string>>();
for (const locale of localeList) {
  const dictionary = translationObject.properties.find((property) => property.name?.getText(providerSource) === locale);
  if (!dictionary || !ts.isPropertyAssignment(dictionary) || !ts.isObjectLiteralExpression(dictionary.initializer)) {
    throw new Error(`Could not read the ${locale} translation dictionary.`);
  }
  registeredKeys.set(locale, new Set(dictionary.initializer.properties.map((property) => {
    const name = property.name;
    if (!name) throw new Error(`The ${locale} dictionary contains an unnamed property.`);
    const key = ts.isIdentifier(name) || ts.isStringLiteral(name)
      ? name.text
      : name.getText(providerSource).slice(1, -1);
    return normalize(key.toLocaleLowerCase("en"));
  })));
}
const dictionaryGaps = localeList.flatMap((locale) => {
  const otherLocale = locale === "fr" ? "ar" : "fr";
  return [...(registeredKeys.get(locale) ?? [])]
    .filter((key) => !registeredKeys.get(otherLocale)?.has(key))
    .map((key) => ({ locale, key }));
});

function sourceFiles(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(file);
    return /\.(tsx?|jsx?)$/.test(entry.name) ? [file] : [];
  });
}

function normalize(value: string): string {
  return value
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

type Candidate = {
  locations: Set<string>;
  locales: Locale[];
};

const candidates = new Map<string, Candidate>();
const nonTranslatableLiterals = new Set([
  '{"diameterMm": 70}',
  "#purchase-order-",
  "asc",
  "CASA",
  "FRAME-BLK-M",
  "LOQMAN OPTIQUE",
  "MAD",
  "name@company.ma",
  "name@loqmanoptique.ma",
]);
const scannedFiles = ["app", "components", "lib", "prisma", "scripts"].flatMap((directory) =>
  sourceFiles(path.join(root, directory)),
);
scannedFiles.push(...fs.readdirSync(root, { withFileTypes: true })
  .filter((entry) => entry.isFile() && /\.(tsx?|jsx?)$/.test(entry.name))
  .map((entry) => path.join(root, entry.name)));

function addCandidate(raw: string, file: string, source: ts.SourceFile, node: ts.Node): void {
  const text = normalize(raw);
  if (nonTranslatableLiterals.has(text)) return;
  if (/[\u0600-\u06FF]/.test(text)) return;
  if (!/[A-Za-z]{3}/.test(text)) return;
  const key = text.toLocaleLowerCase("en");
  const missingLocales = localeList.filter((locale) =>
    !registeredKeys.get(locale)?.has(key) && translateMessage(locale, text) === text,
  );
  if (missingLocales.length === 0) return;
  const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
  const location = `${path.relative(root, file).replaceAll(path.sep, "/")}:${line}`;
  const entry = candidates.get(text) ?? { locations: new Set<string>(), locales: missingLocales };
  entry.locations.add(location);
  entry.locales = localeList.filter((locale) => entry.locales.includes(locale) || missingLocales.includes(locale));
  candidates.set(text, entry);
}

for (const file of scannedFiles) {
  if (excludedFiles.has(file)) continue;
  const source = ts.createSourceFile(
    file,
    fs.readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );

  function isLocalizedJsxExpression(node: ts.Node): boolean {
    for (let current: ts.Node | undefined = node.parent; current; current = current.parent) {
      if (ts.isJsxExpression(current) && current.parent && ts.isJsxElement(current.parent)) {
        return current.parent.openingElement.tagName.getText(source) === "LocalizedText";
      }
      if (ts.isJsxElement(current) || ts.isFunctionLike(current)) return false;
    }
    return false;
  }

  function visit(node: ts.Node): void {
    if (ts.isJsxText(node)) addCandidate(node.getText(source), file, source, node);

    if (
      ts.isJsxAttribute(node) &&
      node.initializer &&
      ts.isStringLiteral(node.initializer) &&
      ["placeholder", "title", "aria-label", "alt"].includes(node.name.getText(source))
    ) {
      addCandidate(node.initializer.text, file, source, node);
    }

    if (ts.isStringLiteral(node) && isLocalizedJsxExpression(node)) {
      addCandidate(node.text, file, source, node);
    }

    if (ts.isPropertyAssignment(node) && ts.isStringLiteral(node.initializer)) {
      const propertyName = node.name.getText(source).replace(/^['"]|['"]$/g, "");
      if (["error", "success", "message", "label"].includes(propertyName)) {
        addCandidate(node.initializer.text, file, source, node);
      }
    }

    if (
      ts.isCallExpression(node) &&
      ["t", "notify"].includes(node.expression.getText(source).split(".").pop() ?? "") &&
      node.arguments[0] &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      addCandidate(node.arguments[0].text, file, source, node.arguments[0]);
    }

    if (
      ts.isNewExpression(node) &&
      node.expression.getText(source) === "Error" &&
      node.arguments?.[0] &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      addCandidate(node.arguments[0].text, file, source, node.arguments[0]);
    }

    ts.forEachChild(node, visit);
  }

  visit(source);
}

for (const key of permissionI18nKeys) {
  const missingLocales = localeList.filter((locale) => translateMessage(locale, key) === key);
  if (missingLocales.length > 0) {
    candidates.set(key, {
      locations: new Set(["lib/permission-i18n.ts (dynamic permission label)"]),
      locales: missingLocales,
    });
  }
}

const missing = [...candidates].sort(([left], [right]) => left.localeCompare(right));
console.log(`Scanned ${scannedFiles.length - excludedFiles.size} application source files, excluding locale data, technical guide code samples, and setup diagnostics.`);
console.log(`Found ${missing.length} untranslated static strings.`);
console.log(`Found ${dictionaryGaps.length} dictionary keys missing from their paired locale.`);
for (const { locale, key } of dictionaryGaps) {
  console.log(`- [${locale}] Translation key missing from the paired locale: ${key}`);
}
for (const [text, { locales, locations }] of missing) {
  console.log(`- [${locales.join(", ")}] ${text} (${[...locations].slice(0, 3).join(", ")})`);
}

if (process.argv.includes("--strict") && (missing.length > 0 || dictionaryGaps.length > 0)) process.exitCode = 1;
