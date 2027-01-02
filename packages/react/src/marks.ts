const TAG_NAME = "tessera-marks";
const HOST_STYLE =
  "all:initial!important;position:fixed!important;inset:0 auto auto 0!important;width:0!important;height:0!important;z-index:2147483647!important";
const LAYER_STYLE =
  "position:fixed;inset:0;width:auto;height:auto;margin:0;padding:0;border:0;overflow:hidden;background:none;color:#fff;pointer-events:none;forced-color-adjust:none;direction:ltr;text-align:left;outline:0";
const VOICE_STYLE = "position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)";
const PILL_STYLE =
  "position:absolute;box-sizing:border-box;border-radius:20px;padding:9px 16px;background:#5a3fd6;color:#fff;font:600 15px/22px system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;box-shadow:0 8px 24px rgba(36,16,95,.24)";
const DONE_STYLE =
  "all:unset;box-sizing:border-box;min-height:44px;padding:0 20px;border-radius:22px;background:#fff;color:#24105f;font:inherit;line-height:44px;cursor:pointer";
const TINT = "#8f78ff";
const EDGE_PX = 8;
const LABEL_ROOM_PX = 56;

export type Mark = { boxes: readonly DOMRect[]; label?: string };

function box(style: string, text = ""): HTMLElement {
  const element = document.createElement("div");
  element.style.cssText = style;
  element.textContent = text;
  return element;
}

export function createMarks() {
  const host = document.createElement(TAG_NAME);
  host.style.cssText = HOST_STYLE;
  const layer = box(LAYER_STYLE);
  layer.popover = "manual";
  layer.tabIndex = -1;
  const drawn = box("");
  const voice = box(VOICE_STYLE);
  voice.setAttribute("aria-live", "assertive");
  const bar = box("");
  layer.append(drawn, voice, bar);
  host.attachShadow({ mode: "open" }).append(layer);

  function open(): void {
    if (!host.isConnected) document.documentElement.append(host);
    if ("showPopover" in layer && !layer.matches(":popover-open")) layer.showPopover();
  }

  function label(text: string, boxes: readonly DOMRect[]): void {
    const pill = box(
      `${PILL_STYLE};max-width:min(420px,calc(100% - ${2 * EDGE_PX}px));overflow:hidden;text-overflow:ellipsis;white-space:nowrap`,
      text,
    );
    drawn.append(pill);
    const top = Math.min(...boxes.map((one) => one.top));
    const bottom = Math.max(...boxes.map((one) => one.bottom));
    const isBelow = bottom + LABEL_ROOM_PX < window.innerHeight;
    const start = (boxes[0]?.left ?? 0) - 5;
    const most = window.innerWidth - pill.offsetWidth - EDGE_PX;
    pill.style.top = `${isBelow ? bottom + 10 : Math.max(EDGE_PX, top - 50)}px`;
    pill.style.left = `${Math.max(EDGE_PX, Math.min(start, most))}px`;
  }

  return {
    host,
    layer,
    draw(marks: readonly Mark[]): void {
      if (marks.length > 0) open();
      const tint = box("opacity:.42");
      drawn.replaceChildren(tint);
      for (const { boxes, label: text } of marks) {
        for (const { left, top, width, height } of boxes) {
          const round = Math.min(14, height / 2 + 3);
          tint.append(
            box(
              `position:absolute;left:${left - 5}px;top:${top - 3}px;width:${width + 10}px;height:${height + 6}px;border-radius:${round}px;background:${TINT}`,
            ),
          );
        }
        if (text !== undefined && boxes.length > 0) label(text, boxes);
      }
    },
    say(text: string): void {
      voice.textContent = text;
    },
    show(text: string, done?: { label: string; press: () => void }): void {
      open();
      const line = box(
        `${PILL_STYLE};display:flex;align-items:center;gap:12px;width:max-content;max-width:calc(100% - 32px);left:50%;bottom:20px;transform:translateX(-50%);border-radius:28px;padding:${done === undefined ? "13px 20px" : "8px 8px 8px 20px"};pointer-events:auto`,
        text,
      );
      if (done !== undefined) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = done.label;
        button.style.cssText = DONE_STYLE;
        button.addEventListener("click", done.press);
        line.append(button);
      }
      bar.replaceChildren(line);
    },
    clear(): void {
      drawn.replaceChildren();
      bar.replaceChildren();
      voice.textContent = "";
      if ("hidePopover" in layer && layer.matches(":popover-open")) layer.hidePopover();
      host.remove();
    },
  };
}
