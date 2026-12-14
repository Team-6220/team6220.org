# Apollo's team6220.org tool

An MCP server that gives Apollo (the team's Hermes agent on the Pi) one tool, `team6220_ops`. The tool calls the
website's ops API (`POST https://team6220.org/api/ops`) with Apollo's key. It's set up like Apollo's `archive` tool:
the code is in `~/Apollo/tools/` and the venv is in `~/.hermes/`.

The website decides which actions Apollo may call: the ones marked `agent: true` in
`packages/data/src/ops/server/handler.ts`. When you open a new action to Apollo, add it to the tool's description in
`team6220_ops_server.py` too, so Apollo knows about it.

## Key

The tool reads `TEAM_APPS_API_KEY`, first from its own environment, then from `~/.hermes/.env`. The website keeps the
key's SHA-256 in the Wix secret `APOLLO_KEY_SHA256`. The key is never sent back to Apollo.

## Install on the Pi

```bash
mkdir -p ~/Apollo/tools/team6220
# copy team6220_ops_server.py and requirements.txt from this folder into ~/Apollo/tools/team6220/
python3 -m venv ~/.hermes/team6220/venv
~/.hermes/team6220/venv/bin/pip install -r ~/Apollo/tools/team6220/requirements.txt
```

Add it under `mcp_servers:` in `~/.hermes/config.yaml`, next to `archive`:

```yaml
  team6220:
    command: /home/apollo/.hermes/team6220/venv/bin/python
    args: ["/home/apollo/Apollo/tools/team6220/team6220_ops_server.py"]
```

Restart Apollo. `team6220_ops` should then be listed with its other tools.

## Check it

Ask Apollo for the month's attendance. It should call `team6220_ops` with `attCopyMonth`. The error tells you what's wrong:
`no-key` means the key isn't in `~/.hermes/.env`, `signed-out` means the key doesn't match `APOLLO_KEY_SHA256`, and
`forbidden` means the website doesn't allow that action yet (or the change hasn't been deployed).

Works with the `mcp` Python SDK 1.x (`FastMCP`) and 2.x (`MCPServer`).
