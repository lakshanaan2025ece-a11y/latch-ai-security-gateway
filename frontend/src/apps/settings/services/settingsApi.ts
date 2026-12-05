import { latchApi } from "../../../services/api";

export const settingsApi = {
  getSettings: () => latchApi.getSettings(),
  updatePersonal: (payload: Parameters<typeof latchApi.updatePersonalSettings>[0]) =>
    latchApi.updatePersonalSettings(payload),
  updateSystem: (payload: Parameters<typeof latchApi.updateSystemSettings>[0]) =>
    latchApi.updateSystemSettings(payload),
  updateAgent: (payload: Parameters<typeof latchApi.updateAgentSettings>[0]) =>
    latchApi.updateAgentSettings(payload),
  updateSecurityThreshold: (approvalThresholdUsd: number) =>
    latchApi.updateSecuritySettings(approvalThresholdUsd),
  updateOrganizationName: (name: string) => latchApi.updateOrganizationSettings(name),
};
