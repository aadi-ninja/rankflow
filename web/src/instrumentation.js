// Runs once when RankFlow starts: cleans up, and loads the download tool, so the first video is quick too
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { removeOldFolders } = await import("./lib/server/folders");
  const { removeOldStrips } = await import("./lib/server/strips");
  const { warmUp } = await import("./lib/server/ytdlp");
  const { watchRequests } = await import("./lib/server/requests");
  watchRequests();
  removeOldFolders().catch(() => {});
  removeOldStrips().catch(() => {});
  warmUp();
}
