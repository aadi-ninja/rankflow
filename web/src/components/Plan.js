"use client";

import { useState } from "react";
import { Empty, Icon, PageHead, plural } from "@/components/ui";
import { useApp } from "@/lib/app";
import { daysOld, madeBefore } from "@/lib/numbers";
import { sameTopic } from "@/lib/topics";
import { useStore } from "@/lib/useStore";

const STEPS = [{ id: "idea", label: "Idea", next: "making", action: "Start making" }, { id: "making", label: "Making", next: "posted", action: "Mark as posted" }, { id: "posted", label: "Posted" }];

export default function Plan() {
  const { openTopic, go } = useApp();
  const [plan, setPlan] = useStore("plan");
  const [channels] = useStore("channels");
  const [uploads] = useStore("uploads");
  const [text, setText] = useState("");
  const mine = (channels || []).filter((c) => c.mine);

  const update = (id, change) => setPlan((all) => all.map((p) => (p.id === id ? { ...p, ...change } : p)));

  function add(e) {
    e.preventDefault();
    setPlan((all) => [...all, { id: crypto.randomUUID(), topic: text.trim(), channelId: mine[0]?.id || null, date: "", status: "idea", at: Date.now() }]);
    setText("");
  }

  // Warns before the same topic is made twice, on either channel
  function warning(p) {
    if (p.status === "posted") return null;
    const twin = plan.find((o) => o.id !== p.id && o.status !== "posted" && sameTopic(o.topic, p.topic));
    if (twin) return `Also planned${twin.channelId && twin.channelId !== p.channelId ? ` for ${mine.find((c) => c.id === twin.channelId)?.title || "the other channel"}` : ""}`;
    const last = madeBefore(p.topic, channels || [], uploads || {});
    return last && daysOld(last.publishedAt) < 90 ? `Made ${plural(Math.max(1, Math.round(daysOld(last.publishedAt))), "day")} ago on ${last.channelTitle}` : null;
  }

  return (
    <>
      <PageHead title="Plan" text="What goes on which channel, and when." />
      <form onSubmit={add} className="flex gap-2 max-w-xl mb-8">
        <input className="field" value={text} onChange={(e) => setText(e.target.value)} placeholder="A topic, like funniest goats" aria-label="New topic" />
        <button className="btn btn-main" disabled={!text.trim() || !plan}><Icon name="plus" />Add</button>
      </form>
      {plan && !plan.length ? (
        <Empty title="Nothing planned yet" text="Type a topic above, or pick one from today's list."><button className="btn" onClick={() => go("today")}>See today&apos;s topics</button></Empty>
      ) : (
        <div className="grid lg:grid-cols-3 gap-6 items-start">
          {STEPS.map((step) => {
            const items = (plan || []).filter((p) => p.status === step.id)
              .sort((a, b) => (step.id === "posted" ? b.at - a.at : (a.date || "9999").localeCompare(b.date || "9999") || a.at - b.at)).slice(0, step.id === "posted" ? 20 : 200);
            return (
              <section key={step.id} aria-label={step.label}>
                <h2 className="heading mb-3">{step.label} <span className="text-muted num font-normal">{items.length || ""}</span></h2>
                <ul className="grid gap-2.5">
                  {items.map((p) => {
                    const warn = warning(p);
                    return (
                      <li key={p.id} className="panel !rounded-[18px] p-4">
                        <div className="flex items-start gap-2">
                          <button className="flex-1 text-left font-semibold hover:text-mark" onClick={() => openTopic(p.topic)}>{p.topic}</button>
                          <button className="btn btn-plain btn-icon btn-small -mt-1 -mr-1.5" aria-label={`Delete ${p.topic}`} onClick={() => setPlan((all) => all.filter((x) => x.id !== p.id))}><Icon name="trash" size={16} /></button>
                        </div>
                        {warn && <p className="small text-mark mt-1">{warn}</p>}
                        <div className="flex flex-wrap gap-2 mt-3">
                          {mine.length > 0 && (
                            <select className="field !min-h-[34px] !text-[13px] max-w-[150px]" aria-label="Channel" value={mine.some((c) => c.id === p.channelId) ? p.channelId : ""} onChange={(e) => update(p.id, { channelId: e.target.value })}>
                              {!mine.some((c) => c.id === p.channelId) && <option value="">Which channel?</option>}
                              {mine.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                            </select>
                          )}
                          <input type="date" className="field !min-h-[34px] !w-auto !py-0 !px-2.5 !text-[13px]" aria-label="Date" value={p.date} onChange={(e) => update(p.id, { date: e.target.value })} />
                          {step.next && <button className="btn btn-small" onClick={() => update(p.id, { status: step.next, at: Date.now() })}>{step.action}</button>}
                        </div>
                      </li>
                    );
                  })}
                  {!items.length && <li className="small text-muted py-2">Nothing here.</li>}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
