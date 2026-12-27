import { createApp } from "./app.js";
import { config } from "./config.js";
import { createPool } from "./db.js";

const database = createPool();
const server = createApp(database).listen(config.PORT, config.HOST, (error) => {
  if (error) throw error;
  console.log(`GameOn API listening on http://${config.HOST}:${config.PORT}`);
});

function shutdown() {
  server.close((error) => {
    if (error) {
      console.error(error.message);
      process.exitCode = 1;
    }

    database.end().catch((databaseError: unknown) => {
      console.error(databaseError);
      process.exitCode = 1;
    });
  });
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
