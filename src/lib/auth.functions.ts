import { createServerFn } from "@tanstack/react-start";

/** The signed-in visitor (from the login cookie), or null. Never throws, so pages can load for guests. */
export const getCurrentUser = createServerFn({ method: "GET" }).handler(async () => {
  try {
    const { currentUser } = await import("./session.server");
    return await currentUser();
  } catch (e) {
    console.error(e);
    return null;
  }
});
