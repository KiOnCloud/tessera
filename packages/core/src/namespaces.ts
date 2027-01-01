export const DEFAULT_NAMESPACE = "default";
export const NAMESPACE_MAX_LENGTH = 80;
export const NAMESPACE_RULE = `A namespace has 1 to ${NAMESPACE_MAX_LENGTH} letters, digits, dots, hyphens or underscores, and starts with a letter or a digit.`;

const NAMESPACE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export const isNamespace = (value: string): boolean =>
  value.length <= NAMESPACE_MAX_LENGTH && NAMESPACE.test(value);

export const nameInProject = (key: { namespace: string; name: string }): string =>
  key.namespace === DEFAULT_NAMESPACE ? key.name : `${key.namespace}: ${key.name}`;
