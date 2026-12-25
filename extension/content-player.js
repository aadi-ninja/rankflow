// Runs in YouTube's own player, but only in the one that RankFlow's Clip Finder shows.
//
// YouTube does not always hand the file of a video to a program, but it still plays it. So the
// video is watched here: this script goes through it, takes ten pictures a second, which is
// what the Clip Finder looks at, and gives them to RankFlow's page as one small file.
(async () => {
  const RANKFLOW = "http://localhost:3000";
  if (window === top || location.ancestorOrigins[0] !== RANKFLOW) return;

  const PER_SECOND = 10;
  const SPEED = 4; // the fastest that still shows every tenth of a second on a normal screen
  const MOST_SECONDS = 180; // the Clip Finder does not look further
  const LONGEST = 600; // and leaves longer videos out
  const SHORT_SIDE = 720;
  const PATIENCE_MS = 25000;
  const QUIET_MS = 600;

  const tell = (message) => parent.postMessage({ to: "rankflow-page", ...message }, RANKFLOW);
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const adPlays = () => !!document.querySelector(".ad-showing");

  /** Resolves with the video once it can be seen. Ads play to their end first. */
  async function findVideo() {
    for (let end = Date.now() + PATIENCE_MS; Date.now() < end; await sleep(100)) {
      const problem = document.querySelector(".ytp-error")?.innerText.trim();
      if (problem) throw new Error(`YouTube's player says: ${problem.split(/\s*\n\s*/).slice(0, 2).join(". ")}`);
      if (adPlays()) {
        tell({ ad: true });
        end = Date.now() + PATIENCE_MS;
        continue;
      }
      const video = document.querySelector("video");
      if (video?.readyState >= 2 && Number.isFinite(video.duration)) return video;
    }
    throw new Error("The video did not start in YouTube's player.");
  }

  // The first seconds can come in a low quality
  async function waitUntilSharp(video) {
    for (let i = 0; i < 30 && Math.min(video.videoWidth, video.videoHeight) < 480; i++) await sleep(100);
  }

  // ── Going through the video ──
  // Playing it fast is the quick way, but Chrome only says which picture a video shows while
  // somebody can see it. Jumping from picture to picture always works.

  /** Plays on from picture number "next" while every picture comes. Resolves with the number of the first one that did not. */
  function play(video, next, count, take) {
    return new Promise((resolve) => {
      let call, quiet;
      const stop = () => {
        clearTimeout(quiet);
        video.cancelVideoFrameCallback(call);
        video.pause();
        resolve(next);
      };
      const wait = () => {
        quiet = setTimeout(stop, QUIET_MS);
        call = video.requestVideoFrameCallback(look);
      };
      const look = () => {
        clearTimeout(quiet);
        const picture = new VideoFrame(video);
        const now = Math.floor((picture.timestamp / 1e6) * PER_SECOND);
        const good = !adPlays() && now <= next + 1; // a single one that was left out looks like the one after it
        while (good && next <= now && next < count) take(picture, next++);
        picture.close();
        if (good && next < count) wait();
        else stop();
      };
      wait();
      video.playbackRate = SPEED;
      video.play().catch(stop);
    });
  }

  function jump(video, number) {
    return new Promise((resolve, reject) => {
      const finish = (how, value) => {
        clearTimeout(timer);
        video.removeEventListener("seeked", done);
        how(value);
      };
      const done = () => finish(resolve);
      const timer = setTimeout(finish, PATIENCE_MS, reject, new Error("The video stopped loading in YouTube's player."));
      video.addEventListener("seeked", done);
      video.currentTime = number / PER_SECOND + 0.02;
    });
  }

  // ── The file ──
  // IVF is the simplest one there is for VP9: 32 bytes about the video, and before every
  // picture its size and its number.

  function startOfFile({ width, height }) {
    const head = new DataView(new ArrayBuffer(32));
    const write = (at, text) => [...text].forEach((letter, i) => head.setUint8(at + i, letter.charCodeAt(0)));
    write(0, "DKIF");
    head.setUint16(6, 32, true);
    write(8, "VP90");
    head.setUint16(12, width, true);
    head.setUint16(14, height, true);
    head.setUint32(16, PER_SECOND, true);
    head.setUint32(20, 1, true);
    return head.buffer;
  }

  function asPart(picture) {
    const part = new Uint8Array(12 + picture.byteLength);
    const head = new DataView(part.buffer);
    head.setUint32(0, picture.byteLength, true);
    head.setUint32(4, Math.round((picture.timestamp / 1e6) * PER_SECOND), true);
    picture.copyTo(part.subarray(12));
    return part;
  }

  async function watch() {
    const video = await findVideo();
    if (video.duration > LONGEST) throw new Error("This video is longer than 10 minutes.");
    video.muted = true;
    await waitUntilSharp(video);
    video.pause();
    const smaller = Math.min(1, SHORT_SIDE / Math.min(video.videoWidth, video.videoHeight));
    const [width, height] = [video.videoWidth, video.videoHeight].map((n) => 2 * Math.round((n * smaller) / 2));
    const count = Math.floor(Math.min(video.duration, MOST_SECONDS) * PER_SECOND);
    const file = [startOfFile({ width, height })];
    let broken = null;
    const packer = new VideoEncoder({ output: (picture) => file.push(asPart(picture)), error: (err) => { broken = err; } });
    packer.configure({ codec: "vp09.00.40.08", width, height, bitrate: 5e6, framerate: PER_SECOND, hardwareAcceleration: "prefer-software" });

    const take = (picture, number) => {
      if (packer.state !== "configured") return;
      const numbered = new VideoFrame(picture, { timestamp: (number * 1e6) / PER_SECOND });
      packer.encode(numbered, { keyFrame: number % PER_SECOND === 0 });
      numbered.close();
      if (number % 5 === 0) tell({ percent: Math.round((100 * number) / count) });
    };

    let jumps = 1; // before the next try to play
    for (let next = 0; next < count && !broken;) {
      if (adPlays()) await findVideo();
      if (jumps > 0 || document.hidden) {
        await jump(video, next);
        const picture = new VideoFrame(video);
        take(picture, next++);
        picture.close();
        jumps--;
      } else {
        const from = next;
        next = await play(video, from, count, take);
        jumps = next > from ? 1 : 20;
      }
      while (packer.encodeQueueSize > 8) await new Promise((resolve) => packer.addEventListener("dequeue", resolve, { once: true }));
    }
    if (broken) throw broken;
    await packer.flush();
    tell({ file: new Blob(file), title: document.title.replace(/ - YouTube$/, "") });
  }

  tell({ here: true });
  await watch().catch((err) => tell({ problem: err.message }));
})();
