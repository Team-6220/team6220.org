// GET /api/sponsorship-packet.pdf: the newest sponsorship packet, for the Sponsors page. The Wix build only
// (integrations/site-api.mjs). The logic is in @team6220/data/ops-server (handleSponsorshipPacket).
import type { APIRoute } from "astro";
import { handleSponsorshipPacket } from "@team6220/data/ops-server";
import { opsEnv } from "./ops-env";

export const prerender = false;

export const ALL: APIRoute = ({ request }) => handleSponsorshipPacket(request, { env: opsEnv });
