import "dotenv/config"; // It must be the first import

import app from "./app.js";

const port = Number(process.env.PORT || "3030");

app.listen(port, () => {
  console.info(`Mediatr server is running on http://localhost:${port}`);
});
