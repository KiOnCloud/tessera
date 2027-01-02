const MARKS = [
  /\btool-id\s*=\s*["']com\.apple\./,
  /\bid\s*=\s*"[^"]*(?:\|==\||:dict\/:string")/,
  /\boriginal\s*=\s*"[^"]*\.(?:strings|stringsdict|xcstrings|storyboard|xib|plist)"/,
];

export const isXcodeExport = (text: string) => MARKS.some((mark) => mark.test(text));
