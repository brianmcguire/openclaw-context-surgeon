import { benchmark } from "./benchmark.mjs";
import { readFileSync } from "node:fs";
if (!process.env.CS_READER)
  throw Error("Set CS_READER to the local AnswerCheck executable");
const sessions = JSON.parse(readFileSync(0, "utf8"));
if (!Array.isArray(sessions) || !sessions.every(Array.isArray))
  throw Error("Expected an array of message arrays");
for (const messages of sessions)
  console.log(JSON.stringify(benchmark(messages)));
