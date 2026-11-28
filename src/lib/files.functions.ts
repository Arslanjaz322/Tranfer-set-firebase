import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * Server functions behind the signed-in pages. Each one checks the login cookie first and only ever
 * reads or writes the signed-in user's own rows (the database layer is in files.server.ts).
 */
const id = z.string().min(1).max(64);

async function ctx() {
  const { requireUser } = await import("./session.server");
  const { getDB } = await import("./db.server");
  const files = await import("./files.server");
  const user = await requireUser();
  return { user, db: await getDB(), files };
}

export const listFilesFn = createServerFn({ method: "GET" }).handler(async () => {
  const { user, db, files } = await ctx();
  return files.listFiles(db, user.id);
});

export const listActivityFn = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ limit: z.number().int().min(1).max(500) }).parse(d))
  .handler(async ({ data }) => {
    const { user, db, files } = await ctx();
    return files.listActivity(db, user.id, data.limit);
  });

export const getProfileFn = createServerFn({ method: "GET" }).handler(async () => {
  const { user, db, files } = await ctx();
  return files.getProfile(db, user.id);
});

export const getFileFn = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ id }).parse(d))
  .handler(async ({ data }) => {
    const { user, db, files } = await ctx();
    return files.getFile(db, user.id, data.id);
  });

export const createFileFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ name: z.string().max(500), data: z.unknown() }).parse(d))
  .handler(async ({ data }) => {
    const { user, db, files } = await ctx();
    return files.createFile(db, user.id, data.name, data.data);
  });

export const updateFileContentFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ id, data: z.unknown() }).parse(d))
  .handler(async ({ data }) => {
    const { user, db, files } = await ctx();
    await files.updateFileContent(db, user.id, data.id, data.data);
    return { ok: true as const };
  });

export const renameFileFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ id, name: z.string().max(500) }).parse(d))
  .handler(async ({ data }) => {
    const { user, db, files } = await ctx();
    await files.renameFile(db, user.id, data.id, data.name);
    return { ok: true as const };
  });

export const deleteFileFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ id }).parse(d))
  .handler(async ({ data }) => {
    const { user, db, files } = await ctx();
    await files.deleteFile(db, user.id, data.id);
    return { ok: true as const };
  });

export const updateProfileNameFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ fullName: z.string().max(500) }).parse(d))
  .handler(async ({ data }) => {
    const { user, db, files } = await ctx();
    await files.updateProfileName(db, user.id, data.fullName);
    return { ok: true as const };
  });
