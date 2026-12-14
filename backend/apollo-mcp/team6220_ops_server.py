"""team6220.org ops API as an MCP tool for Apollo (the team's Hermes agent on the Pi).

One tool, team6220_ops, POSTs { action, apiKey, ...fields } to https://team6220.org/api/ops. The key comes from
TEAM_APPS_API_KEY: the environment first, then ~/.hermes/.env. It is never returned to the model. Which actions Apollo may
call is decided by the website (actions marked agent: true in packages/data/src/ops/server/handler.ts), not here.

Run: python team6220_ops_server.py   (stdio; Hermes starts it from mcp_servers in ~/.hermes/config.yaml)
"""
from __future__ import annotations

import json
import os
import re
import urllib.error
import urllib.request
from pathlib import Path

try:  # mcp 2.x
    from mcp.server.mcpserver import MCPServer as Server
except ImportError:  # mcp 1.x
    from mcp.server.fastmcp import FastMCP as Server

API_URL = os.environ.get("TEAM6220_OPS_URL", "https://team6220.org/api/ops")
TIMEOUT_SECONDS = 60

mcp = Server("team6220")


def _api_key() -> str:
    key = os.environ.get("TEAM_APPS_API_KEY", "").strip()
    if key:
        return key
    env_file = Path.home() / ".hermes" / ".env"
    if env_file.exists():
        for line in env_file.read_text(encoding="utf-8").splitlines():
            m = re.match(r"\s*(?:export\s+)?TEAM_APPS_API_KEY\s*=\s*(.*)$", line)
            if m:
                return m.group(1).strip().strip("'\"")
    return ""


def call_ops(action: str, fields: dict | None = None) -> dict:
    """POST one action. Always returns the site's JSON shape: { ok: true, ... } or { ok: false, error, message }."""
    key = _api_key()
    if not key:
        return {"ok": False, "error": "no-key", "message": "TEAM_APPS_API_KEY isn't set on the Pi (~/.hermes/.env)."}
    fields = dict(fields or {})
    fields.pop("apiKey", None)
    fields.pop("action", None)
    body = json.dumps({**fields, "action": action, "apiKey": key}).encode("utf-8")
    request = urllib.request.Request(API_URL, data=body, method="POST", headers={"Content-Type": "application/json", "User-Agent": "apollo-team6220-mcp"})
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        # The site answers errors with JSON too (400 bad-request, 401 signed-out, 403 forbidden...).
        try:
            return json.loads(err.read().decode("utf-8"))
        except ValueError:
            return {"ok": False, "error": "http-error", "message": f"The site answered HTTP {err.code}."}
    except (urllib.error.URLError, TimeoutError) as err:
        return {"ok": False, "error": "unreachable", "message": f"Couldn't reach team6220.org: {getattr(err, 'reason', err)}"}
    except ValueError:
        return {"ok": False, "error": "bad-response", "message": "The site didn't answer with JSON."}


@mcp.tool()
def team6220_ops(action: str, fields: dict | None = None) -> dict:
    """Read and change the team6220.org website's data: attendance, the student roster, Icarus tasks, BOM lines and events.
    This is the website's own API (there is no /api/attendance or /api/members). Everything you change is recorded under
    the user "Apollo". Returns { ok: true, ... } or { ok: false, error, message }.

    action: one of the names below. fields: that action's fields, as an object.

    Attendance and roster (student IDs included):
    - attCopyMonth {month: "2026-12"} -> rows [{date, firstName, lastName, studentId}]: every sign-in that month, by date
      then time. USE THIS for the monthly attendance report to the school.
    - listRoster {} or {all: true} -> roster [{studentId, firstName, lastName, grade, subteam, linked, active}]
    - attDay {date?: "2026-12-13"} -> day, kioskOpen   (one meeting day)
    - attPast {} -> meetings   (this season's past meetings)
    - attStats {} -> stats   (team attendance stats)

    Icarus tasks:
    - listTasks {status?: "open"|"closed"|<status>, assigneeId?, seasonId?, search?, overdue?} -> tasks (up to 200)
    - saveTask {task: {_id?, title, description, parentId, subteams, ownerIds, status, startDate, dueDate, notes,
      blockedBy}} -> task   (with _id only the fields sent change)
    - addTaskComment {taskId, body} -> comment
    - needsAttention {} -> overdueTasks, blockedTasks, linesWaitingForSignatures, orderedNotReceived, partsPendingSetup

    BOM:
    - saveLine {line: {_id?, sectionId, name, link, vendorPartNumber, unitCost, quantity, comments}}
    - addLines {sectionId, lines: [...]}   (all rows or none)
    - receiveLines {items: [{lineId, quantity, inventoryItemId, addToInventory: true}]}
    - linkLineToInventory {lineId, inventoryItemId}

    Other:
    - lookupEvent {code: "2027casd"} -> event
    - listTeamEvents {year} -> events
    - nextNumber {kind, count?} -> number
    - linkDiscordCode {code, discordId, discordName}   (when someone types /link <code>; take the ID from Discord)

    Any other action answers "forbidden": tell the lead it isn't open to Apollo yet.
    """
    return call_ops(action, fields)


if __name__ == "__main__":
    mcp.run()
