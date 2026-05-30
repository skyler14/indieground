import type { RadioEvent } from "../domain/models";

export interface RadioSession {
  id: string;
  code: string;
  masterDeviceId: string;
  listeners: number;
  currentEvent?: RadioEvent;
}

export const demoRadioSession: RadioSession = {
  id: "radio-001",
  code: "DIAL-82",
  masterDeviceId: "device-browser",
  listeners: 3,
  currentEvent: {
    type: "SET_TRACK",
    trackId: "glass-atlas-01",
    contentHash: "sha256:atlas-001",
    atMs: 42000,
  },
};
