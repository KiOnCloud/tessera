import { expect, test } from "vitest";
import { orderForRestore, splitStatements } from "./order-d1-export.mjs";

const exported = [
  "PRAGMA defer_foreign_keys=TRUE;",
  "CREATE TABLE `account` (\n\t`id` text PRIMARY KEY,\n\t`user_id` text REFERENCES `user`(`id`)\n);",
  'INSERT INTO "account" ("id","user_id") VALUES(\'a1\',\'u1\');',
  "CREATE TABLE `user` (`id` text PRIMARY KEY, `name` text);",
  "INSERT INTO \"user\" (\"id\",\"name\") VALUES('u1','Linh; the ''first''\nCREATE TABLE trap');",
  "CREATE INDEX `account_user_id_idx` ON `account` (`user_id`);",
].join("\n");

test("every table is created before any row is inserted, so a child row finds its parent table", () => {
  const ordered = splitStatements(orderForRestore(exported));

  expect(ordered.map((statement) => statement.slice(0, 20))).toEqual([
    "PRAGMA defer_foreign",
    "CREATE TABLE `accoun",
    "CREATE TABLE `user` ",
    'INSERT INTO "account',
    'INSERT INTO "user" (',
    "CREATE INDEX `accoun",
  ]);
});

test("a semicolon, a quote or SQL inside a value does not split or move a statement", () => {
  const statements = splitStatements(exported);

  expect(statements).toHaveLength(6);
  expect(statements[4]).toBe(
    "INSERT INTO \"user\" (\"id\",\"name\") VALUES('u1','Linh; the ''first''\nCREATE TABLE trap');",
  );
  expect(splitStatements(orderForRestore(exported)).toSorted()).toEqual(statements.toSorted());
});

test("an export cut off inside a value is refused", () => {
  expect(() => splitStatements("INSERT INTO t VALUES('half")).toThrow(/incomplete/);
});
