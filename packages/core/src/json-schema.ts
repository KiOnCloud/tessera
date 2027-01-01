export type JsonSchema = {
  type?: "string" | "integer" | "number" | "boolean" | "object" | "array" | "null";
  description?: string;
  enum?: readonly (string | number | boolean)[];
  properties?: Record<string, JsonSchema>;
  required?: readonly string[];
  additionalProperties?: JsonSchema | boolean;
  items?: JsonSchema;
  anyOf?: readonly JsonSchema[];
  format?: string;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  minItems?: number;
  maxItems?: number;
  $ref?: string;
};

declare const described: unique symbol;

export type AnySchema = {
  readonly json: JsonSchema;
  readonly names: Readonly<Record<string, JsonSchema>>;
};

export type Schema<Value> = AnySchema & {
  readonly [described]?: (value: Value) => Value;
};

export type Described<S> = S extends Schema<infer Value> ? Value : never;

type Members = Readonly<Record<string, AnySchema>>;
type Flat<Shape> = { [Key in keyof Shape]: Shape[Key] };
type ObjectOf<Needed extends Members, Optional extends Members> = Flat<
  { [Key in keyof Needed]: Described<Needed[Key]> } & {
    [Key in keyof Optional]?: Described<Optional[Key]>;
  }
>;

const REF = "#/components/schemas/";

const namesOf = (schemas: readonly AnySchema[]) =>
  Object.assign({}, ...schemas.map(({ names }) => names)) as Record<string, JsonSchema>;

export const text = (limits: Pick<JsonSchema, "minLength" | "maxLength"> = {}): Schema<string> => ({
  json: { type: "string", ...limits },
  names: {},
});

export const moment: Schema<string> = { json: { type: "string", format: "date-time" }, names: {} };

export const count: Schema<number> = { json: { type: "integer", minimum: 0 }, names: {} };

export const whole = (limits: Pick<JsonSchema, "minimum" | "maximum">): Schema<number> => ({
  json: { type: "integer", ...limits },
  names: {},
});

export const decimal: Schema<number> = { json: { type: "number" }, names: {} };

export const yesNo: Schema<boolean> = { json: { type: "boolean" }, names: {} };

export const opaque = <Value>(description: string): Schema<Value> => ({
  json: { description },
  names: {},
});

export const oneOf = <const Values extends readonly (string | boolean)[]>(
  values: Values,
): Schema<Values[number]> => ({
  json: { type: typeof values[0] === "boolean" ? "boolean" : "string", enum: values },
  names: {},
});

export const list = <Value>(
  item: Schema<Value>,
  limits: Pick<JsonSchema, "minItems" | "maxItems"> = {},
): Schema<Value[]> => ({
  json: { type: "array", items: item.json, ...limits },
  names: item.names,
});

export const mapOf = <Value>(value: Schema<Value>): Schema<Record<string, Value>> => ({
  json: { type: "object", additionalProperties: value.json },
  names: value.names,
});

export const countsOf = <const Keys extends readonly string[]>(
  keys: Keys,
): Schema<Partial<Record<Keys[number], number>>> => ({
  json: {
    type: "object",
    properties: Object.fromEntries(keys.map((key) => [key, count.json])),
    additionalProperties: false,
  },
  names: {},
});

export const nullable = <Value>(schema: Schema<Value>): Schema<Value | null> => ({
  json: { anyOf: [schema.json, { type: "null" }] },
  names: schema.names,
});

export function record<
  const Needed extends Members,
  const Optional extends Members = Record<never, AnySchema>,
>(needed: Needed, optional?: Optional): Schema<ObjectOf<Needed, Optional>> {
  const members: Members = { ...needed, ...optional };
  return {
    json: {
      type: "object",
      properties: Object.fromEntries(
        Object.entries(members).map(([key, member]) => [key, member.json]),
      ),
      required: Object.keys(needed),
      additionalProperties: false,
    },
    names: namesOf(Object.values(members)),
  };
}

export const either = <const Options extends readonly AnySchema[]>(
  ...options: Options
): Schema<Described<Options[number]>> => ({
  json: { anyOf: options.map(({ json }) => json) },
  names: namesOf(options),
});

export const about = <Value>(description: string, schema: Schema<Value>): Schema<Value> => ({
  json: { ...schema.json, description },
  names: schema.names,
});

export const named = <Value>(name: string, schema: Schema<Value>): Schema<Value> => ({
  json: { $ref: `${REF}${name}` },
  names: { ...schema.names, [name]: schema.json },
});

const LIMITS = {
  minLength: "is shorter than",
  maxLength: "is longer than",
  minItems: "has fewer entries than",
  maxItems: "has more entries than",
  minimum: "is less than",
  maximum: "is more than",
} as const;
type Limit = keyof typeof LIMITS;

function limitProblems(value: unknown, schema: JsonSchema, at: string): string[] {
  const check = (size: number, lowest: Limit, highest: Limit) => {
    const { [lowest]: least = size, [highest]: most = size } = schema;
    const broken = size < least ? lowest : size > most ? highest : null;
    return broken === null ? [] : [`${at}: ${LIMITS[broken]} ${schema[broken]}`];
  };
  if (typeof value === "string") return check(value.length, "minLength", "maxLength");
  if (typeof value === "number") return check(value, "minimum", "maximum");
  return Array.isArray(value) ? check(value.length, "minItems", "maxItems") : [];
}

export function problemsWith(
  value: unknown,
  schema: JsonSchema,
  names: Readonly<Record<string, JsonSchema>>,
  at = "$",
): string[] {
  if (schema.$ref !== undefined) {
    const target = names[schema.$ref.slice(REF.length)];
    return target === undefined
      ? [`${at}: ${schema.$ref} is not defined`]
      : problemsWith(value, target, names, at);
  }
  if (schema.anyOf !== undefined) {
    const tries = schema.anyOf.map((option) => problemsWith(value, option, names, at));
    return tries.some((problems) => problems.length === 0)
      ? []
      : [
          `${at}: fits none of ${tries.length} shapes (${tries.map((found) => found[0]).join("; ")})`,
        ];
  }
  if (schema.type === undefined) return [];
  const actual = value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
  const wanted = schema.type === "integer" ? "number" : schema.type;
  if (actual !== wanted || (schema.type === "integer" && !Number.isInteger(value))) {
    return [`${at}: expected ${schema.type}, got ${actual}`];
  }
  if (schema.enum !== undefined && !schema.enum.some((option) => option === value)) {
    return [`${at}: ${JSON.stringify(value)} is not one of ${schema.enum.join(", ")}`];
  }
  const beyond = limitProblems(value, schema, at);
  if (beyond.length > 0) return beyond;
  if (Array.isArray(value)) {
    const { items = {} } = schema;
    return value.flatMap((item, index) => problemsWith(item, items, names, `${at}[${index}]`));
  }
  if (typeof value !== "object" || value === null) return [];
  const { properties = {}, required = [], additionalProperties = true } = schema;
  return [
    ...required.filter((key) => !(key in value)).map((key) => `${at}.${key}: is missing`),
    ...Object.entries(value).flatMap(([key, member]) => {
      const inside = `${at}.${key}`;
      const known = Object.hasOwn(properties, key) ? properties[key] : undefined;
      if (known !== undefined) {
        return member === undefined ? [] : problemsWith(member, known, names, inside);
      }
      if (additionalProperties === false) return [`${inside}: is not in the contract`];
      return additionalProperties === true
        ? []
        : problemsWith(member, additionalProperties, names, inside);
    }),
  ];
}
