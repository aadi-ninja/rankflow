// Runs once when RankFlow starts: loads the download tool, so the first video is quick too
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { warmUp } = await import("./lib/server/ytdlp");
  const { watchRequests } = await import("./lib/server/requests");
  watchRequests();
  warmUp();
}
