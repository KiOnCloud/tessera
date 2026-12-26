import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const QUOTES = new Set(["'", '"', "`"]);

/**
 * @param {string} sql
 * @returns {string[]}
 */
export function splitStatements(sql) {
  const statements = [];
  let start = 0;
  /** @type {string | null} */
  let quote = null;
  for (let index = 0; index < sql.length; index += 1) {
    const character = sql.charAt(index);
    if (quote !== null) {
      if (character === quote) quote = null;
    } else if (QUOTES.has(character)) {
      quote = character;
    } else if (character === ";") {
      statements.push(sql.slice(start, index + 1).trim());
      start = index + 1;
    }
  }
  const rest = sql.slice(start).trim();
  if (quote !== null) throw new Error("the export ends inside a quoted value, so it is incomplete");
  if (rest !== "") statements.push(rest);
  return statements;
}

/** @param {string} statement */
const kindOf = (statement) => {
  if (/^pragma\s/i.test(statement)) return 0;
  if (/^create\s+table\s/i.test(statement)) return 1;
  return 2;
};

/** @param {string} sql */
export function orderForRestore(sql) {
  const statements = splitStatements(sql);
  return `${[0, 1, 2]
    .flatMap((kind) => statements.filter((statement) => kindOf(statement) === kind))
    .join("\n")}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [exported, restorable] = process.argv.slice(2);
  if (exported === undefined || restorable === undefined) {
    console.error("usage: node scripts/order-d1-export.mjs <exported.sql> <restorable.sql>");
    process.exit(2);
  }
  writeFileSync(restorable, orderForRestore(readFileSync(exported, "utf8")));
  console.info(restorable);
}
