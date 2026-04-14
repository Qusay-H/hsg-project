const express = require("express");
const cors = require("cors");
const sequelize = require("./db");

require("./models/Rating");
require("./models/Report");

const app = express();
const PORT = Number.parseInt(process.env.PORT, 10) || 5000;
const isDev = process.env.NODE_ENV !== "production";

app.use(cors());
app.use(express.json());
app.use("/api/auth", require("./routes/auth"));
app.use("/api/services", require("./routes/services"));
app.use("/api/reports", require("./routes/reports"));

sequelize
  .sync({ alter: isDev })
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Server listening on port ${PORT}`);
    });
  })
  .catch((err) => {
    console.error("Database connection failed:", err.message);
    process.exit(1);
  });
