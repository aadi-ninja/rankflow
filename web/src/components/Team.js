"use client";

import { useState } from "react";
import { Confirm, Icon, Sheet, Spinner, plural, useToast } from "@/components/ui";
import { createTeam, joinTeam, leaveTeam, removeMember, renameMe } from "@/lib/library";

// The page of the file, because a direct link only shows its text in the browser
const INSTALLER = "https://github.com/aadi-ninja/rankflow/blob/main/Install-RankFlow.bat";
const HUES = [12, 45, 95, 160, 205, 265, 320];

export const firstName = (person) => person?.name.split(/\s+/)[0] || "Someone";

/** A small round picture of somebody, or their first letter. */
export function Face({ person, size = 22 }) {
  const [broken, setBroken] = useState(false);
  const hue = HUES[[...(person?.id || "")].reduce((sum, c) => sum + c.charCodeAt(0), 0) % HUES.length];
  return (
    <span className="flex-none grid place-items-center overflow-hidden rounded-full font-bold" aria-hidden="true" style={{ width: size, height: size, fontSize: size * 0.5, background: `hsl(${hue} 70% 72%)`, color: "#111" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {person?.picture && !broken ? <img src={person.picture} alt="" referrerPolicy="no-referrer" className="w-full h-full object-cover" onError={() => setBroken(true)} /> : [...(person?.name || "?")][0].toUpperCase()}
    </span>
  );
}

/** "You", "Ravi", or "Ravi + Sam" when several people found clips for the topic */
export function Finders({ topic, people, userId, size = 22 }) {
  const ids = [...new Set([topic.user_id, ...topic.clips.map((c) => c.user_id)])].filter((id) => people.has(id));
  const name = (id) => (id === userId ? "You" : firstName(people.get(id)));
  if (!ids.length) return null;
  return (
    <span className="inline-flex items-center gap-2 min-w-0">
      <span className="flex -space-x-1.5">{ids.slice(0, 3).map((id) => <Face key={id} person={people.get(id)} size={size} />)}</span>
      <span className="font-semibold text-text truncate">{ids.length > 2 ? `${name(ids[0])} + ${ids.length - 1}` : ids.map(name).join(" + ")}</span>
    </span>
  );
}

const invitation = (code) => `Join my RankFlow team:

1. On your PC, open this page and click the small download arrow at the top right, above the code:
${INSTALLER}
2. Double-click the downloaded file. It takes 5 to 10 minutes.
   (If Chrome asks, choose Keep. If Windows warns, choose More info, then Run anyway.)
3. Sign in with Google.
4. Follow the first steps on the page. The team code is ${code}

After that, every clip you save shows up in our library with your name.`;

export default function TeamSheet({ open, onClose, team, userId }) {
  return <Sheet open={open} onClose={onClose} title={team ? "Your team" : "Work together"}>{open && (team ? <Members team={team} userId={userId} onClose={onClose} /> : <Begin />)}</Sheet>;
}

/** Runs something that changes the team, and says what came of it. */
function useWork() {
  const toast = useToast();
  const [busy, setBusy] = useState(null);
  const work = (name, start, message) => async () => {
    setBusy(name);
    try {
      await start();
      if (message) toast(message);
    } catch (err) {
      toast(err.message, true);
    }
    setBusy(null);
  };
  return [busy, work];
}

export function JoinForm() {
  const [busy, work] = useWork();
  const [code, setCode] = useState("");
  return (
    <form className="flex gap-2 max-w-md" onSubmit={(e) => { e.preventDefault(); work("join", () => joinTeam(code), "You are in the team.")(); }}>
      <input className="field font-mono uppercase placeholder:normal-case placeholder:font-sans" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Team code" aria-label="Team code" autoComplete="off" />
      <button className="btn btn-main" disabled={!code.trim() || !!busy}>{busy && <Spinner />}Join</button>
    </form>
  );
}

function Begin() {
  const [busy, work] = useWork();
  return (
    <div className="grid gap-8">
      <p className="text-muted max-w-[52ch]">A team shares one library. Everybody sees all topics and clips of everybody, with the name of who found them, and can download them.</p>
      <section>
        <h3 className="heading">Start a team</h3>
        <p className="text-muted mt-1 mb-4">You get a code for your friends.</p>
        <button className="btn btn-main" disabled={!!busy} onClick={work("create", createTeam)}>{busy ? <Spinner /> : <Icon name="plus" />}Start a team</button>
      </section>
      <section className="border-t border-line pt-7">
        <h3 className="heading">Join a team</h3>
        <p className="text-muted mt-1 mb-4">Somebody gave you a code. Your topics become visible to the team.</p>
        <JoinForm />
      </section>
    </div>
  );
}

function Members({ team, userId, onClose }) {
  const [busy, work] = useWork();
  const toast = useToast();
  const [ask, setAsk] = useState(null);
  const mine = team.owner === userId;
  const me = team.members.find((m) => m.id === userId);
  const [name, setName] = useState(me.name);

  const askLeave = () => setAsk({
    title: mine ? "End the team?" : "Leave the team?", action: mine ? "End the team" : "Leave",
    text: "Everybody keeps their own topics, but nobody sees those of the others any more. No clips are deleted.",
    onYes: async () => { await work("leave", leaveTeam, mine ? "The team has ended." : "You left the team.")(); onClose(); },
  });

  return (
    <div className="grid gap-8">
      {mine && (
        <section className="panel p-5">
          <h3 className="heading">Invite a friend</h3>
          <p className="text-muted mt-1">Send them this message. It has the download, the steps and your team code.</p>
          <p className="small whitespace-pre-wrap border-l-2 border-line pl-4 my-4 text-muted break-words">{invitation(team.code)}</p>
          <button className="btn btn-main" onClick={() => navigator.clipboard.writeText(invitation(team.code)).then(() => toast("Copied. Paste it into a chat with your friend."), () => toast("It could not be copied. Mark the text and copy it.", true))}><Icon name="copy" />Copy the message</button>
        </section>
      )}
      <section>
        <h3 className="heading mb-2">{plural(team.members.length, "person").replace("persons", "people")}</h3>
        <ul className="divide-y divide-line">
          {team.members.map((m) => (
            <li key={m.id} className="flex items-center gap-3 py-3 min-h-16">
              <Face person={m} size={34} />
              <span className="flex-1 min-w-0"><span className="block font-semibold truncate">{m.name}</span>{(m.id === team.owner || m.id === userId) && <span className="small text-muted">{[m.id === userId && "You", m.id === team.owner && "Owner"].filter(Boolean).join(", ")}</span>}</span>
              {mine && m.id !== userId && (
                <button className="btn btn-small" disabled={!!busy} onClick={() => setAsk({
                  title: `Remove ${m.name}?`, action: "Remove",
                  text: "They no longer see your library, and you no longer see theirs. The team code changes, so the old one stops working.",
                  onYes: work("remove", () => removeMember(m.id), `${m.name} is no longer in the team.`),
                })}>Remove</button>
              )}
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h3 className="heading mb-3">Your name in the team</h3>
        <form className="flex gap-2 max-w-md" onSubmit={(e) => { e.preventDefault(); work("name", () => renameMe(name), "Name saved.")(); }}>
          <input className="field" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} aria-label="Your name in the team" />
          <button className="btn" disabled={!!busy || !name.trim() || name.trim() === me.name}>{busy === "name" && <Spinner />}Save</button>
        </form>
      </section>
      <button className="btn btn-plain w-max !text-bad -ml-3" disabled={!!busy} onClick={askLeave}>{mine ? "End the team" : "Leave the team"}</button>
      <Confirm ask={ask} onClose={() => setAsk(null)} />
    </div>
  );
}
