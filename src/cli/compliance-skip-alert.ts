import axios from 'axios';

const MAX_LISTED_DEVICES = 5;

export interface SkipAlertInput {
  /** Names of devices with no usable check-in date */
  missing: string[];
  /** Devices in the report after exclusions */
  totalDevices: number;
  /** Machine the scheduled job ran on */
  host: string;
}

/**
 * Builds the Slack message posted when the compliance report is skipped.
 */
export function buildSkipAlertText({ missing, totalDevices, host }: SkipAlertInput): string {
  const listed = missing.slice(0, MAX_LISTED_DEVICES).join(', ');
  const more = missing.length > MAX_LISTED_DEVICES
    ? `, and ${missing.length - MAX_LISTED_DEVICES} more`
    : '';

  return [
    ':warning: *Weekly Jamf compliance report skipped.*',
    `Jamf returned no check-in date for ${missing.length} of ${totalDevices} devices, ` +
      'so the report would have been wrong. No Jira ticket was created.',
    `Devices: ${listed}${more}`,
    `Host: \`${host}\`. Details: \`~/jamf-mcp-server/compliance.log\`.`,
  ].join('\n');
}

export type SkipAlertResult = { sent: true } | { sent: false; reason: string };

type WebhookPost = (url: string, body: { text: string }) => Promise<unknown>;

/**
 * Posts the alert to a Slack incoming webhook. Never throws: a failed or
 * unconfigured alert must not hide the skip itself, so the caller reports the
 * returned reason and still exits non-zero.
 */
export async function sendSkipAlert(
  webhookUrl: string | undefined,
  text: string,
  post: WebhookPost = (url, body) => axios.post(url, body, { timeout: 10000 }),
): Promise<SkipAlertResult> {
  if (!webhookUrl) {
    return { sent: false, reason: 'IT_ALERTS_SLACK_WEBHOOK is not set' };
  }
  try {
    await post(webhookUrl, { text });
    return { sent: true };
  } catch (error) {
    return { sent: false, reason: error instanceof Error ? error.message : String(error) };
  }
}
