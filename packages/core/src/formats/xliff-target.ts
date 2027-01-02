import { type Edit, indentBefore, newlineOf } from "./text-edits";
import type { XliffUnit } from "./xliff-units";
import { setContentEdit, type XmlElement } from "./xml";

const UNFINISHED = /^(?:new|needs-.*)$/;

function stateEdits(target: XmlElement): Edit[] {
  const state = target.attributes.get("state");
  if (state === undefined || !UNFINISHED.test(state.value)) return [];
  return [{ start: state.start, end: state.end, text: "translated" }];
}

export function setTargetEdits(
  source: string,
  unit: XliffUnit,
  content: string,
  newState: string | null,
): Edit[] {
  if (unit.target !== undefined) {
    return [...stateEdits(unit.target), setContentEdit(source, unit.target, content)];
  }
  const state = newState === null ? "" : ` state="${newState}"`;
  const element = `<target${state}>${content}</target>`;
  const before = unit.source;
  if (before === undefined) return [setContentEdit(source, unit.element, element)];
  const indent = indentBefore(source, before.start);
  const text = indent === null ? element : newlineOf(source) + indent + element;
  return [{ start: before.end, end: before.end, text }];
}
