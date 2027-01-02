export const RENEW = `const EVERY = 60_000;
let last = Date.now();
async function renew() {
  if (document.hidden || Date.now() - last < EVERY - 1_000) return;
  last = Date.now();
  try {
    const answer = await fetch(location.pathname);
    const page = new DOMParser().parseFromString(await answer.text(), "text/html");
    const main = page.querySelector("main");
    if (main === null) throw new Error("another page");
    document.querySelector("main").replaceWith(main);
  } catch {
    location.reload();
  }
}
setInterval(renew, EVERY);
document.addEventListener("visibilitychange", renew);
`;
