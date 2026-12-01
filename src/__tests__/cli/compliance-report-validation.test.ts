/**
 * Compliance report validation tests.
 *
 * The report must not be filed when Jamf returned devices without usable
 * check-in dates (e.g. the Classic API fallback, which returns only id and
 * name). Every such device would otherwise be counted as non-compliant.
 */

import { describe, expect, test } from '@jest/globals';
import { findDevicesMissingCheckIn } from '../../cli/compliance-report-validation.js';
import { ComplianceReportData } from '../../integrations/jira/jira-types.js';

function report(devices: ComplianceReportData['devices'], compliant = 0): ComplianceReportData {
  return {
    generatedAt: '2026-11-26T17:18:50.000Z',
    daysThreshold: 30,
    totalDevices: devices.length + compliant,
    compliantDevices: compliant,
    nonCompliantDevices: devices.length,
    devices,
  };
}

describe('findDevicesMissingCheckIn', () => {
  test('returns every device when Jamf returned names only', () => {
    const data = report([
      { id: '1', name: 'DRINKS-MichelleC' },
      { id: '2', name: 'DRINKS-NikkiK' },
    ]);

    expect(findDevicesMissingCheckIn(data)).toEqual(['DRINKS-MichelleC', 'DRINKS-NikkiK']);
  });

  test('flags a device whose check-in date could not be parsed', () => {
    const data = report([
      { id: '1', name: 'DRINKS-LucasM', lastContactTime: '2026-09-24T10:00:00Z', daysSinceContact: 67 },
      { id: '2', name: 'DRINKS-TimP', lastContactTime: 'not-a-date' },
    ], 16);

    expect(findDevicesMissingCheckIn(data)).toEqual(['DRINKS-TimP']);
  });

  test('returns an empty list when every non-compliant device has a check-in date', () => {
    const data = report([
      { id: '1', name: 'MacBook Pro', lastContactTime: '2026-08-28T10:00:00Z', daysSinceContact: 94 },
      { id: '2', name: 'DRINKS-LucasM', lastContactTime: '2026-09-24T10:00:00Z', daysSinceContact: 67 },
    ], 16);

    expect(findDevicesMissingCheckIn(data)).toEqual([]);
  });

  test('labels an unnamed device by its id', () => {
    const data = report([{ id: '42' }]);

    expect(findDevicesMissingCheckIn(data)).toEqual(['id 42']);
  });
});
