import { NextResponse } from "next/server";
import { isKey } from "@/lib/server/finder";
import { refuseOthers } from "@/lib/server/local";

/**
 * GET ?key=&at=  a small page that hands the picture to Google Lens and turns
 * into the results. It uses the same upload form as Google's own search page.
 */
export async function GET(request) {
  const refused = refuseOthers(request);
  if (refused) return refused;
  const { searchParams } = new URL(request.url);
  const key = searchParams.get("key");
  const at = Number(searchParams.get("at"));
  if (!isKey(key) || !(at >= 0)) return new NextResponse(null, { status: 404 });
  const wait = Math.min(15000, Math.max(0, Number(searchParams.get("wait")) || 0)); // pause when many tabs open together
  const picture = `/api/clip-finder/picture?key=${key}&at=${at}${searchParams.has("nolist") ? "&nolist=1" : ""}`;
  return new NextResponse(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>Opening Google Lens</title>
<style>body{margin:0;min-height:100vh;display:grid;place-content:center;justify-items:center;gap:20px;background:#0e0e0d;color:#f3f1ea;font:500 15px system-ui}img{max-height:50vh;border-radius:8px}p{color:#9b988e}</style>
<img src="${picture}" alt=""><p id="note">Opening Google Lens</p>
<form method="post" enctype="multipart/form-data" action="https://lens.google.com/v3/upload?hl=en&re=df&ep=gsbubb"><input type="file" name="encoded_image" hidden></form>
<script>
fetch(${JSON.stringify(picture)}).then((r) => { if (!r.ok) throw 0; return r.blob(); }).then((blob) => new Promise((go) => setTimeout(go, ${wait}, blob))).then((blob) => {
  const files = new DataTransfer();
  files.items.add(new File([blob], "clip.jpg", { type: "image/jpeg" }));
  const form = document.forms[0];
  form.action += "&st=" + Date.now();
  form.elements[0].files = files.files;
  form.submit();
}).catch(() => { document.getElementById("note").textContent = "This picture could not be loaded. Close this tab and try again."; });
</script></html>`, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}
