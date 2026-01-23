/**
 * Jira Integration Type Definitions
 *
 * TypeScript interfaces for Jira Cloud REST API v3
 * Includes Atlassian Document Format (ADF) types for rich text descriptions
 */

// ============================================================================
// Atlassian Document Format (ADF) Types
// ============================================================================

/**
 * ADF text mark types for inline formatting
 */
export type ADFMarkType = 'strong' | 'em' | 'code' | 'strike' | 'underline' | 'link';

/**
 * ADF mark for inline formatting
 */
export interface ADFMark {
  type: ADFMarkType;
  attrs?: {
    href?: string;
    title?: string;
  };
}

/**
 * ADF text node
 */
export interface ADFTextNode {
  type: 'text';
  text: string;
  marks?: ADFMark[];
}

/**
 * ADF hard break node
 */
export interface ADFHardBreakNode {
  type: 'hardBreak';
}

/**
 * ADF inline card node (for links that render as cards)
 */
export interface ADFInlineCardNode {
  type: 'inlineCard';
  attrs: {
    url: string;
  };
}

/**
 * ADF inline content types
 */
export type ADFInlineContent = ADFTextNode | ADFHardBreakNode | ADFInlineCardNode;

/**
 * ADF paragraph node
 */
export interface ADFParagraphNode {
  type: 'paragraph';
  content?: ADFInlineContent[];
}

/**
 * ADF heading node
 */
export interface ADFHeadingNode {
  type: 'heading';
  attrs: {
    level: 1 | 2 | 3 | 4 | 5 | 6;
  };
  content?: ADFInlineContent[];
}

/**
 * ADF code block node
 */
export interface ADFCodeBlockNode {
  type: 'codeBlock';
  attrs?: {
    language?: string;
  };
  content?: ADFTextNode[];
}

/**
 * ADF bullet list item
 */
export interface ADFListItemNode {
  type: 'listItem';
  content: (ADFParagraphNode | ADFBulletListNode | ADFOrderedListNode)[];
}

/**
 * ADF bullet list node
 */
export interface ADFBulletListNode {
  type: 'bulletList';
  content: ADFListItemNode[];
}

/**
 * ADF ordered list node
 */
export interface ADFOrderedListNode {
  type: 'orderedList';
  content: ADFListItemNode[];
}

/**
 * ADF table cell node
 */
export interface ADFTableCellNode {
  type: 'tableCell';
  attrs?: {
    colspan?: number;
    rowspan?: number;
    colwidth?: number[];
    background?: string;
  };
  content: (ADFParagraphNode | ADFBulletListNode)[];
}

/**
 * ADF table header node
 */
export interface ADFTableHeaderNode {
  type: 'tableHeader';
  attrs?: {
    colspan?: number;
    rowspan?: number;
    colwidth?: number[];
    background?: string;
  };
  content: (ADFParagraphNode | ADFBulletListNode)[];
}

/**
 * ADF table row node
 */
export interface ADFTableRowNode {
  type: 'tableRow';
  content: (ADFTableCellNode | ADFTableHeaderNode)[];
}

/**
 * ADF table node
 */
export interface ADFTableNode {
  type: 'table';
  attrs?: {
    isNumberColumnEnabled?: boolean;
    layout?: 'default' | 'wide' | 'full-width';
  };
  content: ADFTableRowNode[];
}

/**
 * ADF rule (horizontal line) node
 */
export interface ADFRuleNode {
  type: 'rule';
}

/**
 * ADF block quote node
 */
export interface ADFBlockquoteNode {
  type: 'blockquote';
  content: ADFParagraphNode[];
}

/**
 * ADF panel node (info, warning, error, success, note)
 */
export interface ADFPanelNode {
  type: 'panel';
  attrs: {
    panelType: 'info' | 'warning' | 'error' | 'success' | 'note';
  };
  content: (ADFParagraphNode | ADFBulletListNode)[];
}

/**
 * All ADF block-level content types
 */
export type ADFBlockContent =
  | ADFParagraphNode
  | ADFHeadingNode
  | ADFCodeBlockNode
  | ADFBulletListNode
  | ADFOrderedListNode
  | ADFTableNode
  | ADFRuleNode
  | ADFBlockquoteNode
  | ADFPanelNode;

/**
 * ADF document root
 */
export interface ADFDocument {
  version: 1;
  type: 'doc';
  content: ADFBlockContent[];
}

// ============================================================================
// Jira API Types
// ============================================================================

/**
 * Jira project reference
 */
export interface JiraProject {
  id?: string;
  key: string;
  name?: string;
}

/**
 * Jira issue type reference
 */
export interface JiraIssueType {
  id?: string;
  name: string;
}

/**
 * Jira user reference
 */
export interface JiraUser {
  accountId?: string;
  emailAddress?: string;
  displayName?: string;
}

/**
 * Jira priority reference
 */
export interface JiraPriority {
  id?: string;
  name: string;
}

/**
 * Jira issue fields for creation
 */
export interface JiraIssueFields {
  project: JiraProject;
  issuetype: JiraIssueType;
  summary: string;
  description?: ADFDocument;
  priority?: JiraPriority;
  assignee?: JiraUser;
  reporter?: JiraUser;
  labels?: string[];
  components?: { name: string }[];
  // Allow custom fields
  [key: string]: unknown;
}

/**
 * Jira issue creation request
 */
export interface JiraCreateIssueRequest {
  fields: JiraIssueFields;
}

/**
 * Jira issue creation response
 */
export interface JiraCreateIssueResponse {
  id: string;
  key: string;
  self: string;
}

/**
 * Jira API error response
 */
export interface JiraErrorResponse {
  errorMessages?: string[];
  errors?: Record<string, string>;
}

/**
 * Jira server info response
 */
export interface JiraServerInfo {
  baseUrl: string;
  version: string;
  versionNumbers: number[];
  deploymentType: string;
  buildNumber: number;
  buildDate: string;
  serverTime: string;
  scmInfo: string;
  serverTitle: string;
}

/**
 * Jira myself response (current user)
 */
export interface JiraMyselfResponse {
  accountId: string;
  emailAddress: string;
  displayName: string;
  active: boolean;
  timeZone: string;
}

// ============================================================================
// Configuration Types
// ============================================================================

/**
 * Jira client configuration
 */
export interface JiraClientConfig {
  /** Jira Cloud URL (e.g., https://yourcompany.atlassian.net) */
  baseUrl: string;
  /** User email for authentication */
  email: string;
  /** Jira API token */
  apiToken: string;
  /** Request timeout in milliseconds */
  timeout?: number;
  /** Allow insecure TLS connections (for testing only) */
  rejectUnauthorized?: boolean;
}

/**
 * Compliance report data for Jira ticket
 */
export interface ComplianceReportData {
  /** Report generation timestamp */
  generatedAt: string;
  /** Days threshold for compliance check */
  daysThreshold: number;
  /** Total number of devices checked */
  totalDevices: number;
  /** Number of compliant devices */
  compliantDevices: number;
  /** Number of non-compliant devices */
  nonCompliantDevices: number;
  /** List of non-compliant device details */
  devices: ComplianceDevice[];
}

/**
 * Non-compliant device information
 */
export interface ComplianceDevice {
  id?: string;
  name?: string;
  serialNumber?: string;
  username?: string;
  lastContactTime?: string;
  daysSinceContact?: number;
}
