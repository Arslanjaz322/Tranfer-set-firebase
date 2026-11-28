import { createFileRoute } from "@tanstack/react-router";

import { requestIsAdmin } from "@/lib/admin-session.server";

/**
 * Shared template store used by the embedded tool (public/pdt/tool.html calls ./api/config).
 * GET is public (everyone sees the owner's templates). PUT requires the owner-panel session.
 * Pages/categories are stored as the exact JSON text the tool sent, so its read-back check matches byte-for-byte.
 */
const MAX_BYTES = 25_000_000;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export const Route = createFileRoute("/pdt/api/config")({
  server: {
    handlers: {
      GET: async () => {
        try {
          const { getDB } = await import("@/lib/db.server");
          const { readTemplates } = await import("@/lib/templates.server");
          const data = await readTemplates(await getDB());
          const body = `{"rev":${data.rev},"pages":${data.pages},"cats":${data.cats}}`;
          return new Response(body, { headers: { "content-type": "application/json", "cache-control": "no-store" } });
        } catch (e) {
          console.error(e);
          return json({ error: "Templates are unavailable right now." }, 503);
        }
      },
      PUT: async ({ request }) => {
        const origin = request.headers.get("origin");
        if (origin && new URL(origin).host !== new URL(request.url).host) return json({ error: "Forbidden" }, 403);
        if (request.headers.get("sec-fetch-site") === "cross-site") return json({ error: "Forbidden" }, 403);
        if (!(await requestIsAdmin())) return json({ error: "Owner sign-in required" }, 401);

        const raw = await request.text();
        if (raw.length > MAX_BYTES) return json({ error: "Templates are too large" }, 413);
        let body: { pages?: unknown; cats?: unknown; rev?: unknown };
        try {
          body = JSON.parse(raw);
        } catch {
          return json({ error: "Invalid data" }, 400);
        }
        if (!Array.isArray(body.pages) || !body.pages.length || !Array.isArray(body.cats)) {
          return json({ error: "Invalid data" }, 400);
        }
        const pagesText = JSON.stringify(body.pages);
        if (/<script|<iframe|javascript:/i.test(pagesText)) return json({ error: "Pages contain unsafe code" }, 400);

        try {
          const { getDB } = await import("@/lib/db.server");
          const { currentRev, saveTemplates } = await import("@/lib/templates.server");
          const db = await getDB();
          const curRev = await currentRev(db);
          if (Number(body.rev ?? 0) !== curRev) return json({ error: "Newer changes exist", rev: curRev }, 409);
          const next = await saveTemplates(db, curRev, pagesText, JSON.stringify(body.cats));
          if (next === null) return json({ error: "Newer changes exist", rev: await currentRev(db) }, 409);
          return json({ rev: next });
        } catch (e) {
          console.error(e);
          return json({ error: "Could not save templates" }, 500);
        }
      },
    },
  },
});
