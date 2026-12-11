import type { Availability, Capability } from "../bindings";

export const capabilityLabel: Record<Capability, string> = { chat: "Chat models", page_reader: "Read web pages" };

export const availabilityLabel: Record<Availability["state"], { text: string; variant: "success" | "secondary" | "warning" | "destructive" }> = {
  ready: { text: "Ready", variant: "success" },
  untested: { text: "Checked on first use", variant: "secondary" },
  not_granted: { text: "Key lacks permission", variant: "warning" },
  failed: { text: "Problem", variant: "destructive" },
};
