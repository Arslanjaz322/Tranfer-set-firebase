import { queryOptions } from "@tanstack/react-query";

import {
  createFileFn,
  deleteFileFn,
  getFileFn,
  getProfileFn,
  listActivityFn,
  listFilesFn,
  renameFileFn,
  updateFileContentFn,
  updateProfileNameFn,
} from "@/lib/files.functions";
import { MAX_FILES } from "@/lib/limits";

export { MAX_FILES };

/** All reads/writes go through server functions that check the login cookie and only touch the signed-in user's own rows. */

export type FileSummary = {
  id: string;
  name: string;
  filled_count: number;
  created_at: string;
  updated_at: string;
};

export type ActivityItem = {
  id: string;
  document_id: string | null;
  document_name: string;
  action: "created" | "saved" | "renamed" | "deleted";
  details: string | null;
  created_at: string;
};

export const filesQuery = () =>
  queryOptions({
    queryKey: ["files"],
    queryFn: async (): Promise<FileSummary[]> => listFilesFn(),
  });

export const activityQuery = (limit = 200) =>
  queryOptions({
    queryKey: ["activity", limit],
    queryFn: async (): Promise<ActivityItem[]> => (await listActivityFn({ data: { limit } })) as ActivityItem[],
  });

export const profileQuery = (userId: string) =>
  queryOptions({
    queryKey: ["profile", userId],
    queryFn: async () => getProfileFn(),
  });

export async function getFile(id: string) {
  return getFileFn({ data: { id } });
}

export async function createFile(name: string, data: unknown) {
  return createFileFn({ data: { name: name.trim(), data } });
}

export async function updateFileContent(id: string, data: unknown) {
  await updateFileContentFn({ data: { id, data } });
}

export async function renameFile(id: string, name: string) {
  await renameFileFn({ data: { id, name: name.trim() } });
}

export async function deleteFile(id: string) {
  await deleteFileFn({ data: { id } });
}

/** The server always updates the signed-in account; the id is kept so call sites stay unchanged. */
export async function updateProfileName(_userId: string, fullName: string) {
  await updateProfileNameFn({ data: { fullName: fullName.trim() } });
}

export function validateFileName(name: string): string | null {
  const n = name.trim();
  if (!n) return "Please enter a file name.";
  if (n.length > 120) return "File names can be at most 120 characters.";
  return null;
}

export function suggestFileName(form: Record<string, string> | undefined, now = new Date()) {
  const plot = form?.["plot_no"]?.trim();
  const sector = form?.["sector"]?.trim();
  const seller = form?.["seller_name"]?.trim();
  const parts = [plot && `Plot ${plot}`, sector && `Sector ${sector}`, seller].filter(Boolean);
  if (parts.length) return parts.join(" · ").slice(0, 120);
  return `Untitled document – ${now.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`;
}

export const ACTION_LABEL: Record<ActivityItem["action"], string> = {
  created: "Created",
  saved: "Saved changes to",
  renamed: "Renamed",
  deleted: "Deleted",
};

/** "3 details filled" — files keep only the filled-in details, never the generated pages. */
export function filledLabel(n: number) {
  return `${n} detail${n === 1 ? "" : "s"} filled`;
}

export function canSaveAnotherFile(count: number) {
  return count < MAX_FILES;
}

export function errorMessage(e: unknown, fallback: string) {
  if (e && typeof e === "object" && "message" in e && typeof e.message === "string" && e.message) return e.message;
  return fallback;
}
