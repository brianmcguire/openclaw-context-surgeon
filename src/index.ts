import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";

export default definePluginEntry({
  id: "context-surgeon",
  name: "Context Surgeon",
  description: "Prepare a smaller, reviewed handoff from visible chat history.",
  // The Control UI module handles the entire review in the operator's browser.
  register() {},
});
