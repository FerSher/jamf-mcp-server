/**
 * Jira Integration Error Classes
 *
 * Custom error classes for Jira API operations following the pattern
 * established in src/utils/errors.ts
 */

import { AxiosError } from 'axios';
import { JiraErrorResponse } from './jira-types.js';

/**
 * Base error class for all Jira API errors
 */
export class JiraAPIError extends Error {
  public readonly statusCode?: number;
  public readonly errorCode?: string;
  public readonly suggestions: string[];
  public readonly context?: Record<string, unknown>;
  public readonly originalError?: Error;

  constructor(
    message: string,
    statusCode?: number,
    errorCode?: string,
    suggestions: string[] = [],
    context?: Record<string, unknown>,
    originalError?: Error
  ) {
    super(message);
    this.name = 'JiraAPIError';
    this.statusCode = statusCode;
    this.errorCode = errorCode;
    this.suggestions = suggestions;
    this.context = context;
    this.originalError = originalError;

    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, JiraAPIError);
    }
  }

  /**
   * Create JiraAPIError from an AxiosError
   */
  static fromAxiosError(error: AxiosError, context?: Record<string, unknown>): JiraAPIError {
    const statusCode = error.response?.status;
    const errorData = error.response?.data as JiraErrorResponse | undefined;

    let message = error.message;
    let errorCode: string | undefined;
    const suggestions: string[] = [];

    // Extract error messages from Jira response
    if (errorData?.errorMessages && errorData.errorMessages.length > 0) {
      message = errorData.errorMessages.join('; ');
    } else if (errorData?.errors && Object.keys(errorData.errors).length > 0) {
      message = Object.entries(errorData.errors)
        .map(([field, msg]) => `${field}: ${msg}`)
        .join('; ');
    }

    switch (statusCode) {
      case 400:
        errorCode = 'BAD_REQUEST';
        suggestions.push(
          'Check the issue fields are valid',
          'Verify required fields are provided',
          'Ensure project key and issue type are correct'
        );
        break;
      case 401:
        return new JiraAuthenticationError(
          'Authentication failed: Invalid email or API token',
          context
        );
      case 403:
        errorCode = 'FORBIDDEN';
        message = `Forbidden: ${message}`;
        suggestions.push(
          'Verify your API token has the required permissions',
          'Check if you have access to the project',
          'Ensure the issue type is available in the project'
        );
        break;
      case 404:
        errorCode = 'NOT_FOUND';
        message = `Not Found: ${message}`;
        suggestions.push(
          'Verify the project key exists',
          'Check if the issue type is valid',
          'Ensure the Jira URL is correct'
        );
        break;
      case 429:
        return new JiraRateLimitError(
          parseInt(error.response?.headers?.['retry-after'] || '60'),
          context
        );
      case 500:
      case 502:
      case 503:
      case 504:
        errorCode = 'SERVER_ERROR';
        message = `Jira Server Error (${statusCode}): ${message}`;
        suggestions.push(
          'This is likely a temporary issue, retry the request',
          'Check Jira Cloud status at https://status.atlassian.com',
          'If the problem persists, contact Atlassian support'
        );
        break;
    }

    // Add request details to error message
    if (error.config) {
      const { method, url } = error.config;
      message = `${message} [${method?.toUpperCase()} ${url}]`;
    }

    return new JiraAPIError(message, statusCode, errorCode, suggestions, context, error);
  }

  /**
   * Format error for display
   */
  toDetailedString(): string {
    let result = `${this.name}: ${this.message}`;

    if (this.statusCode) {
      result += `\nStatus Code: ${this.statusCode}`;
    }

    if (this.errorCode) {
      result += `\nError Code: ${this.errorCode}`;
    }

    if (this.suggestions.length > 0) {
      result += '\n\nSuggestions:';
      this.suggestions.forEach((suggestion, index) => {
        result += `\n  ${index + 1}. ${suggestion}`;
      });
    }

    if (this.context && Object.keys(this.context).length > 0) {
      result += '\n\nContext:';
      Object.entries(this.context).forEach(([key, value]) => {
        result += `\n  ${key}: ${JSON.stringify(value)}`;
      });
    }

    return result;
  }
}

/**
 * Authentication-specific errors for Jira
 */
export class JiraAuthenticationError extends JiraAPIError {
  constructor(message: string, context?: Record<string, unknown>) {
    const suggestions = [
      'Verify your Jira email address is correct',
      'Check that your API token is valid and not expired',
      'Generate a new API token at https://id.atlassian.com/manage-profile/security/api-tokens',
      'Ensure the API token has the required scopes'
    ];

    super(message, 401, 'AUTH_ERROR', suggestions, context);
    this.name = 'JiraAuthenticationError';
  }
}

/**
 * Rate limiting errors for Jira
 */
export class JiraRateLimitError extends JiraAPIError {
  public readonly retryAfter: number;

  constructor(retryAfter: number, context?: Record<string, unknown>) {
    const message = `Jira rate limit exceeded. Retry after ${retryAfter} seconds`;
    const suggestions = [
      `Wait ${retryAfter} seconds before retrying`,
      'Implement request throttling to avoid rate limits',
      'Consider batching requests where possible'
    ];

    super(message, 429, 'RATE_LIMIT', suggestions, context);
    this.name = 'JiraRateLimitError';
    this.retryAfter = retryAfter;
  }
}

/**
 * Configuration errors for Jira client
 */
export class JiraConfigurationError extends JiraAPIError {
  constructor(message: string, context?: Record<string, unknown>) {
    const suggestions = [
      'Check your environment variables are set correctly',
      'Verify JIRA_URL, JIRA_EMAIL, and JIRA_API_TOKEN are all provided',
      'Ensure the Jira URL is in the format: https://yourcompany.atlassian.net'
    ];

    super(message, undefined, 'CONFIG_ERROR', suggestions, context);
    this.name = 'JiraConfigurationError';
  }
}

/**
 * Network-related errors for Jira
 */
export class JiraNetworkError extends JiraAPIError {
  constructor(message: string, context?: Record<string, unknown>, originalError?: Error) {
    const suggestions = [
      'Check your network connection',
      'Verify the Jira URL is correct and accessible',
      'Check for firewall or proxy issues',
      'Try increasing the timeout duration'
    ];

    super(message, undefined, 'NETWORK_ERROR', suggestions, context, originalError);
    this.name = 'JiraNetworkError';
  }

  static fromError(error: Error, context?: Record<string, unknown>): JiraNetworkError {
    let message = 'Network error occurred';

    if (error.message.includes('ECONNREFUSED')) {
      message = 'Connection refused - unable to connect to Jira';
    } else if (error.message.includes('ETIMEDOUT') || error.message.includes('ECONNABORTED')) {
      message = 'Request timed out - the Jira server took too long to respond';
    } else if (error.message.includes('ENOTFOUND')) {
      message = 'Server not found - check the Jira URL';
    } else if (error.message.includes('ECONNRESET')) {
      message = 'Connection reset - the server closed the connection unexpectedly';
    } else {
      message = `Network error: ${error.message}`;
    }

    return new JiraNetworkError(message, context, error);
  }
}
