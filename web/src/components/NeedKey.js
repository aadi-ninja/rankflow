"use client";

import { Empty } from "@/components/ui";
import { useApp } from "@/lib/app";

export default function NeedKey() {
  const { go } = useApp();
  return (
    <Empty title="Add your YouTube key first" text="RankFlow uses it to search Shorts and channels. It is free and takes a few minutes.">
      <button className="btn btn-main" onClick={() => go("settings")}>Open Settings</button>
    </Empty>
  );
}
