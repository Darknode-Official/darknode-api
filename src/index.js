const { serve } = require("@hono/node-server");
const app = require("./app");

if (process.env.NODE_ENV === "production" && !process.env.CODE_SECRET) {
  console.warn("CODE_SECRET is not set: pending sign-in codes will stop working after a restart.");
}

const PORT = Number(process.env.PORT) || 3000;
serve({ fetch: app.fetch, port: PORT }, () => {
  console.log(`Darknode API running on :${PORT}`);
});
