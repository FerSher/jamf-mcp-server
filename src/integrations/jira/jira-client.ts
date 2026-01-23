/**
 * Jira Cloud REST API Client
 *
 * Axios-based client for Jira Cloud REST API v3
 * Uses Basic Auth with email + API token
 * Reuses HTTP agent pool for connection pooling
 */

import axios, { AxiosInstance, AxiosError } from 'axios';
import { AgentPool } from '../../utils/http-agent-pool.js';
import {
  JiraClientConfig,
  JiraCreateIssueRequest,
  JiraCreateIssueResponse,
  JiraServerInfo,
  JiraMyselfResponse,
  ADFDocument,
  ADFParagraphNode,
  ADFHeadingNode,
  ADFBulletListNode,
  ADFTableNode,
  ADFTableRowNode,
  ADFPanelNode,
  ADFRuleNode,
  ADFBlockContent,
  ComplianceReportData,
  ComplianceDevice
} from './jira-types.js';
import {
  JiraAPIError,
  JiraConfigurationError,
  JiraNetworkError
} from './jira-errors.js';

/**
 * Jira Cloud REST API Client
 */
export class JiraClient {
  private readonly client: AxiosInstance;
  private readonly baseUrl: string;

  constructor(config: JiraClientConfig) {
    // Validate configuration
    if (!config.baseUrl) {
      throw new JiraConfigurationError('Jira URL is required');
    }
    if (!config.email) {
      throw new JiraConfigurationError('Jira email is required');
    }
    if (!config.apiToken) {
      throw new JiraConfigurationError('Jira API token is required');
    }

    // Normalize base URL
    this.baseUrl = config.baseUrl.replace(/\/$/, '');

    // Create Basic Auth header
    const authString = `${config.email}:${config.apiToken}`;
    const authHeader = `Basic ${Buffer.from(authString).toString('base64')}`;

    // Get agent pool for connection reuse
    const agentPool = AgentPool.getInstance({
      rejectUnauthorized: config.rejectUnauthorized !== false
    });

    // Create axios instance
    this.client = axios.create({
      baseURL: `${this.baseUrl}/rest/api/3`,
      timeout: config.timeout || 30000,
      headers: {
        'Authorization': authHeader,
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },
      httpsAgent: agentPool.getHttpsAgent(),
      httpAgent: agentPool.getHttpAgent()
    });
  }

  /**
   * Test connection to Jira Cloud
   * Verifies credentials and returns current user info
   */
  async testConnection(): Promise<{
    serverInfo: JiraServerInfo;
    currentUser: JiraMyselfResponse;
  }> {
    try {
      // Fetch server info and current user in parallel
      const [serverInfoResponse, myselfResponse] = await Promise.all([
        this.client.get<JiraServerInfo>('/serverInfo'),
        this.client.get<JiraMyselfResponse>('/myself')
      ]);

      return {
        serverInfo: serverInfoResponse.data,
        currentUser: myselfResponse.data
      };
    } catch (error) {
      throw this.handleError(error);
    }
  }

  /**
   * Create a new Jira issue
   */
  async createIssue(request: JiraCreateIssueRequest): Promise<JiraCreateIssueResponse> {
    try {
      const response = await this.client.post<JiraCreateIssueResponse>('/issue', request);
      return response.data;
    } catch (error) {
      throw this.handleError(error);
    }
  }

  /**
   * Get the browse URL for an issue
   */
  getIssueUrl(issueKey: string): string {
    return `${this.baseUrl}/browse/${issueKey}`;
  }

  /**
   * Build an ADF document for a compliance report
   */
  buildComplianceReportADF(data: ComplianceReportData): ADFDocument {
    const content: ADFBlockContent[] = [];

    // Header panel with summary
    const summaryPanel: ADFPanelNode = {
      type: 'panel',
      attrs: {
        panelType: data.nonCompliantDevices > 0 ? 'warning' : 'success'
      },
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: data.nonCompliantDevices > 0
                ? `${data.nonCompliantDevices} devices have not checked in within ${data.daysThreshold} days`
                : `All ${data.totalDevices} devices are compliant`,
              marks: [{ type: 'strong' }]
            }
          ]
        }
      ]
    };
    content.push(summaryPanel);

    // Summary section
    const summaryHeading: ADFHeadingNode = {
      type: 'heading',
      attrs: { level: 2 },
      content: [{ type: 'text', text: 'Summary' }]
    };
    content.push(summaryHeading);

    const summaryList: ADFBulletListNode = {
      type: 'bulletList',
      content: [
        {
          type: 'listItem',
          content: [
            {
              type: 'paragraph',
              content: [
                { type: 'text', text: 'Report Generated: ', marks: [{ type: 'strong' }] },
                { type: 'text', text: new Date(data.generatedAt).toLocaleString() }
              ]
            }
          ]
        },
        {
          type: 'listItem',
          content: [
            {
              type: 'paragraph',
              content: [
                { type: 'text', text: 'Compliance Threshold: ', marks: [{ type: 'strong' }] },
                { type: 'text', text: `${data.daysThreshold} days` }
              ]
            }
          ]
        },
        {
          type: 'listItem',
          content: [
            {
              type: 'paragraph',
              content: [
                { type: 'text', text: 'Total Devices: ', marks: [{ type: 'strong' }] },
                { type: 'text', text: String(data.totalDevices) }
              ]
            }
          ]
        },
        {
          type: 'listItem',
          content: [
            {
              type: 'paragraph',
              content: [
                { type: 'text', text: 'Compliant: ', marks: [{ type: 'strong' }] },
                { type: 'text', text: String(data.compliantDevices) }
              ]
            }
          ]
        },
        {
          type: 'listItem',
          content: [
            {
              type: 'paragraph',
              content: [
                { type: 'text', text: 'Non-Compliant: ', marks: [{ type: 'strong' }] },
                { type: 'text', text: String(data.nonCompliantDevices) }
              ]
            }
          ]
        }
      ]
    };
    content.push(summaryList);

    // Non-compliant devices table (if any)
    if (data.devices.length > 0) {
      const rule: ADFRuleNode = { type: 'rule' };
      content.push(rule);

      const devicesHeading: ADFHeadingNode = {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: 'Non-Compliant Devices' }]
      };
      content.push(devicesHeading);

      // Build table
      const tableRows: ADFTableRowNode[] = [];

      // Header row
      tableRows.push({
        type: 'tableRow',
        content: [
          {
            type: 'tableHeader',
            content: [
              { type: 'paragraph', content: [{ type: 'text', text: 'Device Name', marks: [{ type: 'strong' }] }] }
            ]
          },
          {
            type: 'tableHeader',
            content: [
              { type: 'paragraph', content: [{ type: 'text', text: 'Serial Number', marks: [{ type: 'strong' }] }] }
            ]
          },
          {
            type: 'tableHeader',
            content: [
              { type: 'paragraph', content: [{ type: 'text', text: 'User', marks: [{ type: 'strong' }] }] }
            ]
          },
          {
            type: 'tableHeader',
            content: [
              { type: 'paragraph', content: [{ type: 'text', text: 'Last Check-in', marks: [{ type: 'strong' }] }] }
            ]
          },
          {
            type: 'tableHeader',
            content: [
              { type: 'paragraph', content: [{ type: 'text', text: 'Days Since', marks: [{ type: 'strong' }] }] }
            ]
          }
        ]
      });

      // Data rows (limit to 50 to keep ticket manageable)
      const devicesToShow = data.devices.slice(0, 50);
      for (const device of devicesToShow) {
        tableRows.push(this.buildDeviceTableRow(device));
      }

      const table: ADFTableNode = {
        type: 'table',
        attrs: { layout: 'default' },
        content: tableRows
      };
      content.push(table);

      // Note if truncated
      if (data.devices.length > 50) {
        const truncateNote: ADFParagraphNode = {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: `Showing 50 of ${data.devices.length} non-compliant devices. See full report for complete list.`,
              marks: [{ type: 'em' }]
            }
          ]
        };
        content.push(truncateNote);
      }
    }

    // Recommendations section
    content.push({ type: 'rule' });

    const recsHeading: ADFHeadingNode = {
      type: 'heading',
      attrs: { level: 2 },
      content: [{ type: 'text', text: 'Recommended Actions' }]
    };
    content.push(recsHeading);

    const recommendations: ADFBulletListNode = {
      type: 'bulletList',
      content: data.nonCompliantDevices > 0
        ? [
            {
              type: 'listItem',
              content: [
                { type: 'paragraph', content: [{ type: 'text', text: 'Review non-compliant devices for connectivity issues' }] }
              ]
            },
            {
              type: 'listItem',
              content: [
                { type: 'paragraph', content: [{ type: 'text', text: 'Trigger inventory update for devices that may be reachable' }] }
              ]
            },
            {
              type: 'listItem',
              content: [
                { type: 'paragraph', content: [{ type: 'text', text: 'Consider decommissioning devices that are no longer in use' }] }
              ]
            },
            {
              type: 'listItem',
              content: [
                { type: 'paragraph', content: [{ type: 'text', text: 'Contact users of missing devices to verify device status' }] }
              ]
            }
          ]
        : [
            {
              type: 'listItem',
              content: [
                { type: 'paragraph', content: [{ type: 'text', text: 'No action required - all devices are compliant' }] }
              ]
            },
            {
              type: 'listItem',
              content: [
                { type: 'paragraph', content: [{ type: 'text', text: 'Schedule next compliance check in 14 days' }] }
              ]
            }
          ]
    };
    content.push(recommendations);

    return {
      version: 1,
      type: 'doc',
      content
    };
  }

  /**
   * Build a table row for a device
   */
  private buildDeviceTableRow(device: ComplianceDevice): ADFTableRowNode {
    const lastCheckIn = device.lastContactTime
      ? new Date(device.lastContactTime).toLocaleDateString()
      : 'Unknown';

    return {
      type: 'tableRow',
      content: [
        {
          type: 'tableCell',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: device.name || 'Unknown' }] }
          ]
        },
        {
          type: 'tableCell',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: device.serialNumber || 'N/A' }] }
          ]
        },
        {
          type: 'tableCell',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: device.username || 'N/A' }] }
          ]
        },
        {
          type: 'tableCell',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: lastCheckIn }] }
          ]
        },
        {
          type: 'tableCell',
          content: [
            {
              type: 'paragraph',
              content: [
                { type: 'text', text: device.daysSinceContact !== undefined ? String(device.daysSinceContact) : 'N/A' }
              ]
            }
          ]
        }
      ]
    };
  }

  /**
   * Handle errors from Jira API calls
   */
  private handleError(error: unknown): JiraAPIError {
    if (axios.isAxiosError(error)) {
      const axiosError = error as AxiosError;

      // Check for network errors
      if (!axiosError.response) {
        return JiraNetworkError.fromError(error);
      }

      return JiraAPIError.fromAxiosError(axiosError);
    }

    if (error instanceof JiraAPIError) {
      return error;
    }

    // Unknown error
    return new JiraAPIError(
      error instanceof Error ? error.message : 'Unknown error occurred',
      undefined,
      'UNKNOWN_ERROR',
      ['Check the error details and try again'],
      undefined,
      error instanceof Error ? error : undefined
    );
  }
}
