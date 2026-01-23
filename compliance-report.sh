#!/bin/bash
# Run the compliance report with credentials from .env
# Usage: ./compliance-report.sh [--dry-run] [--days 30]

# Load environment variables from .env
set -a
source "$(dirname "$0")/.env"
set +a

cd "$(dirname "$0")"
npm run compliance:jira-report -- "$@"
