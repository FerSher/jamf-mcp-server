import { ComplianceReportData } from '../integrations/jira/jira-types.js';

/**
 * Returns the devices in the report that have no usable check-in date.
 *
 * A device without a parseable last-contact time is counted as non-compliant,
 * so a Jamf response that omits check-in data (such as the Classic API
 * `/JSSResource/computers` list, which returns only id and name) would mark
 * every device non-compliant. Callers should refuse to file the report when
 * this list is non-empty.
 */
export function findDevicesMissingCheckIn(data: ComplianceReportData): string[] {
  return data.devices
    .filter((device) => device.daysSinceContact === undefined)
    .map((device) => device.name || `id ${device.id}`);
}
