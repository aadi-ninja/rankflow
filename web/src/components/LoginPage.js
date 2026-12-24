"use client";

import { useAuth } from "@/components/AuthProvider";

export default function LoginPage() {
  const { signInWithGoogle } = useAuth();
  return (
    <main className="relative min-h-dvh grid place-items-center overflow-hidden p-5">
      <p className="rank absolute inset-x-0 bottom-[8vh] flex items-end justify-center gap-[1.5vw] whitespace-nowrap text-mark select-none" aria-hidden="true">
        {[5, 4, 3, 2, 1].map((n, i) => <span key={n} style={{ fontSize: `${17 + i * 6}vw`, opacity: 0.35 + i * 0.16, textShadow: "0 0 0.3em rgb(255 217 26 / 0.18)" }}>{n}</span>)}
      </p>
      <div className="float relative w-full max-w-[420px] rounded-[30px] px-9 py-11 text-center">
        <h1 className="title !text-[50px]">RankFlow</h1>
        <p className="text-[17px] mt-3 text-balance">Find the topic, find the clips, then rank them.</p>
        <button id="google-sign-in" onClick={signInWithGoogle} className="btn btn-main w-full mt-8 !min-h-13 !text-[15px]">Continue with Google</button>
        <p className="small text-muted mt-5 text-balance">Your account keeps your saved topics together on every computer.</p>
      </div>
    </main>
  );
}
