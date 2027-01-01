import { definePlugin } from "nitro";

export default definePlugin((app) => {
  queueMicrotask(async () => {
    const answer = await app.fetch(new Request("http://localhost/api/health"));
    if (answer.ok) return;
    console.error("the server cannot work with this configuration or database, so it stops");
    process.exit(1);
  });
});
