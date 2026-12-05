import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const secret = () => randomBytes(32).toString("hex");
const password = secret();
const values = {
  POSTGRES_PASSWORD: password,
  DATABASE_URL: `postgresql://creditos:${password}@127.0.0.1:55432/creditos_demo`,
  SESSION_SECRET: secret(),
  OTP_SECRET: secret(),
  ADMIN_PASSWORD: secret(),
  ANALYST_PASSWORD: secret(),
};
const template = readFileSync(".env.example", "utf8");
const contents = template.replace(/^(\w+)=$/gm, (line, key) =>
  Object.hasOwn(values, key) ? `${key}=${values[key]}` : line);
writeFileSync(".env", contents, { mode: 0o600, flag: "wx" });
console.log("Created private .env with separate local staff credentials.");
