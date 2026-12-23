"use client";

import { useAuth } from "@/components/AuthProvider";

export default function LoginPage() {
  const { signInWithGoogle } = useAuth();
  return (
    <main className="min-h-dvh grid md:grid-cols-2">
      <div className="hidden md:flex items-end overflow-hidden bg-mark text-ink p-10" aria-hidden="true">
        <p className="rank flex items-end gap-[0.02em] whitespace-nowrap">
          {[5, 4, 3, 2, 1].map((n, i) => <span key={n} style={{ fontSize: `${9 + i * 4.6}vw` }}>{n}</span>)}
        </p>
      </div>
      <div className="flex flex-col justify-center px-8 md:px-16 py-16 max-w-xl">
        <h1 className="title !text-[52px]">RankFlow</h1>
        <p className="text-muted text-lg mt-4 max-w-[34ch]">Find the topic, find the clips, then rank them.</p>
        <button id="google-sign-in" onClick={signInWithGoogle} className="btn btn-main mt-9 self-start !min-h-12 !px-6 !text-[15px]">Continue with Google</button>
        <p className="small text-muted mt-5 max-w-[42ch]">Your account keeps your saved topics together on every computer.</p>
      </div>
    </main>
  );
}
