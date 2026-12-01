#!/usr/bin/env node
/**
 * Standalone CLI Tool for Compliance Report with Jira Ticket Creation
 *
 * Finds devices that haven't checked in within a specified number of days
 * and creates a Jira Service Management ticket with the results.
 *
 * Usage:
 *   npm run compliance:jira-report
 *   npm run compliance:jira-report -- --days 30 --dry-run
 */

import { JamfApiClientHybrid } from '../jamf-client-hybrid.js';
import { JiraClient } from '../integrations/jira/jira-client.js';
import { ComplianceReportData, ComplianceDevice } from '../integrations/jira/jira-types.js';
import { JiraAPIError } from '../integrations/jira/jira-errors.js';
import { validateJamfConfig, validateJiraConfig } from '../utils/env-validation.js';
import * as dotenv from 'dotenv';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { print, printError, printWarn } from './output.js';
import { findDevicesMissingCheckIn } from './compliance-report-validation.js';
import { buildSkipAlertText, sendSkipAlert } from './compliance-skip-alert.js';
import * as os from 'os';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load environment variables
dotenv.config({ path: path.join(__dirname, '../../.env') });

// Device names to exclude from the compliance report (e.g. shared/demo devices
// not assigned to an employee). Configurable via COMPLIANCE_EXCLUDE_DEVICES as a
// comma-separated list; defaults to the DRINKS-Demo device. Matching is
// case-insensitive and trims surrounding whitespace.
const EXCLUDED_DEVICE_NAMES: string[] = (process.env.COMPLIANCE_EXCLUDE_DEVICES ?? 'DRINKS-Demo')
  .split(',')
  .map((name) => name.trim().toLowerCase())
  .filter((name) => name.length > 0);

interface CLIOptions {
  days: number;
  dryRun: boolean;
  help: boolean;
}

function showUsage(): void {
  print(`
Jamf Compliance Report with Jira Ticket Creation
==================================================

Finds non-compliant devices (not checked in within threshold) and creates
a Jira ticket with the compliance report.

Usage:
  npm run compliance:jira-report [options]

Options:
  --days <number>    Days threshold for compliance (default: 30)
  --dry-run          Preview report without creating Jira ticket
  --help             Show this help message

Environment Variables Required:
  JAMF_URL              Your Jamf Pro URL
  JAMF_CLIENT_ID        Jamf API Client ID (or JAMF_USERNAME)
  JAMF_CLIENT_SECRET    Jamf API Client Secret (or JAMF_PASSWORD)
  JIRA_URL              Jira Cloud URL (e.g., https://yourcompany.atlassian.net)
  JIRA_EMAIL            Jira user email for authentication
  JIRA_API_TOKEN        Jira API token
  JIRA_PROJECT_KEY      Jira project key (e.g., IT)
  JIRA_ISSUE_TYPE       Jira issue type (default: Task)

Optional:
  IT_ALERTS_SLACK_WEBHOOK  Slack incoming webhook; posts an alert when the
                           report is skipped for missing check-in data

Examples:
  # Run with default 30-day threshold
  npm run compliance:jira-report

  # Preview report without creating ticket
  npm run compliance:jira-report -- --dry-run

  # Use 14-day threshold
  npm run compliance:jira-report -- --days 14

  # Combine options
  npm run compliance:jira-report -- --days 7 --dry-run
`);
}

function parseArgs(): CLIOptions {
  const args = process.argv.slice(2);
  const options: CLIOptions = {
    days: 30,
    dryRun: false,
    help: false
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];

    switch (arg) {
      case '--help':
      case '-h':
        options.help = true;
        break;
      case '--days':
      case '-d':
        const daysValue = parseInt(args[++i], 10);
        if (isNaN(daysValue) || daysValue < 1) {
          printError('Error: --days must be a positive number');
          process.exit(1);
        }
        options.days = daysValue;
        break;
      case '--dry-run':
        options.dryRun = true;
        break;
      default:
        if (arg.startsWith('-')) {
          printError(`Unknown option: ${arg}`);
          showUsage();
          process.exit(1);
        }
    }
  }

  return options;
}

/**
 * Run compliance check and return device data
 */
async function runComplianceCheck(
  jamfClient: JamfApiClientHybrid,
  daysThreshold: number
): Promise<ComplianceReportData> {
  print(`Running compliance check (threshold: ${daysThreshold} days)...`);

  // Get all computers using searchComputers for better field mapping
  const rawComputers = await jamfClient.searchComputers('', 10000);

  // Exclude devices that shouldn't count toward compliance (e.g. demo/shared
  // devices not assigned to an employee). Skips them entirely so they don't
  // appear in the report or affect the compliant/non-compliant totals.
  const allComputers = rawComputers.filter(
    (computer) => !EXCLUDED_DEVICE_NAMES.includes((computer.name || '').trim().toLowerCase())
  );
  const excludedCount = rawComputers.length - allComputers.length;
  if (excludedCount > 0) {
    print(`Excluding ${excludedCount} device(s) from report: ${EXCLUDED_DEVICE_NAMES.join(', ')}`);
  }

  const now = new Date();
  const cutoffDate = new Date(now.getTime() - daysThreshold * 24 * 60 * 60 * 1000);

  const compliantDevices: ComplianceDevice[] = [];
  const nonCompliantDevices: ComplianceDevice[] = [];

  for (const computer of allComputers) {
    // Handle various field name formats from different API versions
    const lastContactTime = (computer as any).lastContactTime ||
                           (computer as any).last_contact_time ||
                           (computer as any).lastReportDate ||
                           (computer as any).general?.lastContactTime ||
                           (computer as any).general?.last_contact_time;

    let lastContact: Date | null = null;
    if (lastContactTime && lastContactTime !== 'Unknown') {
      lastContact = new Date(lastContactTime);
      // Check if valid date
      if (isNaN(lastContact.getTime())) {
        lastContact = null;
      }
    }

    const daysSinceContact = lastContact
      ? Math.floor((now.getTime() - lastContact.getTime()) / (1000 * 60 * 60 * 24))
      : undefined;

    const serialNumber = (computer as any).serialNumber ||
                        (computer as any).serial_number ||
                        (computer as any).general?.serialNumber;

    const username = (computer as any).username ||
                    (computer as any).realname ||
                    (computer as any).lastUser;

    const deviceInfo: ComplianceDevice = {
      id: computer.id,
      name: computer.name,
      serialNumber,
      username,
      lastContactTime,
      daysSinceContact
    };

    if (lastContact && lastContact >= cutoffDate) {
      compliantDevices.push(deviceInfo);
    } else {
      nonCompliantDevices.push(deviceInfo);
    }
  }

  // Sort non-compliant by days since contact (oldest first)
  nonCompliantDevices.sort((a, b) => {
    const aDays = a.daysSinceContact ?? Infinity;
    const bDays = b.daysSinceContact ?? Infinity;
    return bDays - aDays;
  });

  return {
    generatedAt: now.toISOString(),
    daysThreshold,
    totalDevices: allComputers.length,
    compliantDevices: compliantDevices.length,
    nonCompliantDevices: nonCompliantDevices.length,
    devices: nonCompliantDevices
  };
}

/**
 * Print compliance report summary
 */
function printReportSummary(data: ComplianceReportData): void {
  print('\n--- Compliance Report Summary ---');
  print(`Generated: ${new Date(data.generatedAt).toLocaleString()}`);
  print(`Threshold: ${data.daysThreshold} days`);
  print(`Total Devices: ${data.totalDevices}`);
  print(`Compliant: ${data.compliantDevices}`);
  print(`Non-Compliant: ${data.nonCompliantDevices}`);

  if (data.devices.length > 0) {
    print('\nNon-Compliant Devices (top 10):');
    print('  Device Name                    | Serial         | Days Since Check-in');
    print('  -------------------------------|----------------|--------------------');

    for (const device of data.devices.slice(0, 10)) {
      const name = (device.name || 'Unknown').padEnd(30).slice(0, 30);
      const serial = (device.serialNumber || 'N/A').padEnd(14).slice(0, 14);
      const days = device.daysSinceContact !== undefined ? String(device.daysSinceContact) : 'N/A';
      print(`  ${name} | ${serial} | ${days}`);
    }

    if (data.devices.length > 10) {
      print(`  ... and ${data.devices.length - 10} more devices`);
    }
  }
  print('');
}

async function main(): Promise<void> {
  print('\nJamf Compliance Report with Jira Integration\n');

  const options = parseArgs();

  if (options.help) {
    showUsage();
    process.exit(0);
  }

  // Validate Jamf configuration
  print('Validating configuration...');
  const jamfValidation = validateJamfConfig(process.env);
  if (!jamfValidation.valid) {
    printError('Jamf configuration error:');
    printError(jamfValidation.error?.format() || 'Unknown error');
    process.exit(1);
  }

  // Validate Jira configuration (unless dry-run)
  let jiraClient: JiraClient | null = null;
  if (!options.dryRun) {
    const jiraValidation = validateJiraConfig(process.env);
    if (!jiraValidation.valid) {
      printError('Jira configuration error:');
      printError(jiraValidation.error?.format() || 'Unknown error');
      process.exit(1);
    }

    // Initialize Jira client
    jiraClient = new JiraClient({
      baseUrl: process.env.JIRA_URL!,
      email: process.env.JIRA_EMAIL!,
      apiToken: process.env.JIRA_API_TOKEN!,
      rejectUnauthorized: process.env.JIRA_ALLOW_INSECURE !== 'true'
    });

    // Test Jira connection
    print('Testing Jira connection...');
    try {
      const jiraInfo = await jiraClient.testConnection();
      print(`Connected to Jira as: ${jiraInfo.currentUser.displayName} (${jiraInfo.currentUser.emailAddress})`);
    } catch (error) {
      if (error instanceof JiraAPIError) {
        printError(`Jira connection failed: ${error.message}`);
        if (error.suggestions.length > 0) {
          printError('Suggestions:');
          error.suggestions.forEach((s) => printError(`  - ${s}`));
        }
      } else {
        printError(`Jira connection failed: ${error}`);
      }
      process.exit(1);
    }
  } else {
    printWarn('Dry-run mode: Jira configuration not validated');
  }

  // Initialize Jamf client
  print('Connecting to Jamf Pro...');
  const jamfClient = new JamfApiClientHybrid({
    baseUrl: process.env.JAMF_URL!,
    clientId: process.env.JAMF_CLIENT_ID,
    clientSecret: process.env.JAMF_CLIENT_SECRET,
    username: process.env.JAMF_USERNAME,
    password: process.env.JAMF_PASSWORD,
    readOnlyMode: true,
    rejectUnauthorized: process.env.JAMF_ALLOW_INSECURE !== 'true'
  });

  try {
    await jamfClient.testApiAccess();
    print('Connected to Jamf Pro');
  } catch (error) {
    printError(`Failed to connect to Jamf Pro: ${error}`);
    process.exit(1);
  }

  // Run compliance check
  let reportData: ComplianceReportData;
  try {
    reportData = await runComplianceCheck(jamfClient, options.days);
  } catch (error) {
    printError(`Compliance check failed: ${error}`);
    process.exit(1);
  }

  // Print summary
  printReportSummary(reportData);

  // Refuse to file a report built on missing check-in data. A device without a
  // check-in date counts as non-compliant, so an incomplete Jamf response would
  // otherwise produce a ticket listing every device.
  const missingCheckIn = findDevicesMissingCheckIn(reportData);
  if (missingCheckIn.length > 0) {
    printError(
      `Jamf returned no usable check-in date for ${missingCheckIn.length} device(s): ` +
      `${missingCheckIn.slice(0, 10).join(', ')}${missingCheckIn.length > 10 ? ', ...' : ''}`
    );
    printError('Jira ticket NOT created. Check the Jamf API log lines above for the failed request.');

    const alertText = buildSkipAlertText({
      missing: missingCheckIn,
      totalDevices: reportData.totalDevices,
      host: os.hostname(),
    });
    if (options.dryRun) {
      printWarn('Dry-run mode: #it-alerts NOT notified. The alert would read:');
      print(alertText);
    } else {
      const alert = await sendSkipAlert(process.env.IT_ALERTS_SLACK_WEBHOOK, alertText);
      if (alert.sent) {
        print('Posted skip alert to #it-alerts.');
      } else {
        printWarn(`Could not notify #it-alerts: ${alert.reason}`);
      }
    }
    process.exit(1);
  }

  // Create Jira ticket
  if (options.dryRun) {
    printWarn('Dry-run mode: Jira ticket NOT created');
    print('Re-run without --dry-run to create the ticket.');
  } else if (jiraClient) {
    print('Creating Jira ticket...');

    const projectKey = process.env.JIRA_PROJECT_KEY || 'IT';
    const issueType = process.env.JIRA_ISSUE_TYPE || 'Task';

    // Build ticket summary
    const statusEmoji = reportData.nonCompliantDevices > 0 ? '[Action Required]' : '[OK]';
    const summary = `${statusEmoji} Device Compliance Report - ${reportData.nonCompliantDevices} non-compliant devices`;

    try {
      const description = jiraClient.buildComplianceReportADF(reportData);

      const result = await jiraClient.createIssue({
        fields: {
          project: { key: projectKey },
          issuetype: { name: issueType },
          summary,
          description,
          labels: ['compliance', 'automated', 'jamf']
        }
      });

      const ticketUrl = jiraClient.getIssueUrl(result.key);
      print(`\nJira ticket created successfully!`);
      print(`  Key: ${result.key}`);
      print(`  URL: ${ticketUrl}`);
    } catch (error) {
      if (error instanceof JiraAPIError) {
        printError(`\nFailed to create Jira ticket: ${error.message}`);
        if (error.suggestions.length > 0) {
          printError('Suggestions:');
          error.suggestions.forEach((s) => printError(`  - ${s}`));
        }
      } else {
        printError(`\nFailed to create Jira ticket: ${error}`);
      }
      process.exit(1);
    }
  }

  print('\nDone!\n');
}

main().catch((error) => {
  printError(`\nFatal error: ${error}`);
  process.exit(1);
});

export {};
