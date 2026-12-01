/**
 * Slack alert sent when the compliance report is skipped because Jamf
 * returned devices without check-in dates.
 */

import { describe, expect, test, jest } from '@jest/globals';
import { buildSkipAlertText, sendSkipAlert } from '../../cli/compliance-skip-alert.js';

describe('buildSkipAlertText', () => {
  test('names the counts, the first devices, the host, and the log', () => {
    const missing = Array.from({ length: 12 }, (_, i) => `DRINKS-Device${i + 1}`);

    const text = buildSkipAlertText({ missing, totalDevices: 20, host: 'sumners-mbp' });

    expect(text).toContain('Weekly Jamf compliance report skipped');
    expect(text).toContain('12 of 20 devices');
    expect(text).toContain('No Jira ticket was created');
    expect(text).toContain('DRINKS-Device1, ');
    expect(text).toContain('DRINKS-Device5');
    expect(text).not.toContain('DRINKS-Device6');
    expect(text).toContain('and 7 more');
    expect(text).toContain('sumners-mbp');
    expect(text).toContain('compliance.log');
  });

  test('omits the "more" suffix when five or fewer devices are missing', () => {
    const text = buildSkipAlertText({ missing: ['DRINKS-TimP'], totalDevices: 20, host: 'h' });

    expect(text).toContain('1 of 20 devices');
    expect(text).not.toContain('more');
  });
});

describe('sendSkipAlert', () => {
  test('posts the text as a Slack webhook payload', async () => {
    const post = jest.fn(async (_url: string, _body: unknown) => ({ status: 200 }));

    const result = await sendSkipAlert('https://hooks.slack.test/abc', 'hello', post);

    expect(post).toHaveBeenCalledWith('https://hooks.slack.test/abc', { text: 'hello' });
    expect(result).toEqual({ sent: true });
  });

  test('reports not-configured without posting when the URL is missing', async () => {
    const post = jest.fn(async (_url: string, _body: unknown) => ({ status: 200 }));

    const result = await sendSkipAlert(undefined, 'hello', post);

    expect(post).not.toHaveBeenCalled();
    expect(result).toEqual({ sent: false, reason: 'IT_ALERTS_SLACK_WEBHOOK is not set' });
  });

  test('returns the error instead of throwing when the post fails', async () => {
    const post = jest.fn(async () => {
      throw new Error('Request failed with status code 404');
    });

    const result = await sendSkipAlert('https://hooks.slack.test/abc', 'hello', post);

    expect(result).toEqual({ sent: false, reason: 'Request failed with status code 404' });
  });
});
