#!/bin/bash
# Start the Jamf MCP server with credentials from .env

# Load environment variables from .env
set -a
source "$(dirname "$0")/.env"
set +a

exec node /Users/sumnerleveque/jamf-mcp-server/dist/index.js
