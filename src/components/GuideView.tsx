// 안내 영상: "넷엑스 소개"와 "사용법"을 앱 안에서 본다. 영상은 설치 파일에 들어 있어 인터넷 없이 열린다.
// 영상에는 자막이 들어 있다. 목소리는 AI 합성이다(사람 녹음으로 바꿀 때는 public/guide/ 의 파일만 바꾼다).
import { useEffect, useRef, useState } from "react";
import { useDialog } from "../lib/dialog";
import { INTRO_CHAPTERS, USAGE_CHAPTERS, type Chapter } from "../lib/guide";

export type GuideKind = "intro" | "usage";

const VIDEOS: Record<GuideKind, { title: string; src: string; chapters: Chapter[] }> = {
  intro: { title: "넷엑스 소개", src: "/guide/intro.mp4", chapters: INTRO_CHAPTERS },
  usage: { title: "사용법", src: "/guide/usage.mp4", chapters: USAGE_CHAPTERS },
};

function clock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function GuideView({ initial, onClose }: { initial: GuideKind; onClose: () => void }) {
  const dialog = useDialog(onClose);
  const [kind, setKind] = useState<GuideKind>(initial);
  const [now, setNow] = useState(0);
  const [failed, setFailed] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const v = VIDEOS[kind];

  useEffect(() => {
    setNow(0);
    setFailed(false);
  }, [kind]);

  const current = v.chapters.reduce((acc, c, i) => (c.at <= now + 0.2 ? i : acc), 0);

  function seek(at: number) {
    const el = video.current;
    if (!el) return;
    el.currentTime = at;
    void el.play().catch(() => undefined);
  }

  return (
    <div {...dialog} aria-label="안내 영상" className="fixed inset-0 z-40 flex items-center justify-center bg-void/80 p-6">
      <div className="flex max-h-full w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-2xl">
        <div className="flex items-center gap-3 border-b border-line px-5 py-3">
          <h2 className="text-lg font-semibold">🎬 안내 영상</h2>
          <div className="flex rounded-md border border-line p-0.5 text-sm" role="tablist">
            {(Object.keys(VIDEOS) as GuideKind[]).map((k) => (
              <button
                key={k}
                role="tab"
                aria-selected={kind === k}
                onClick={() => setKind(k)}
                className={`rounded px-3 py-1 ${kind === k ? "bg-accent font-semibold text-void" : "text-dim hover:text-ink"}`}
              >
                {VIDEOS[k].title}
              </button>
            ))}
          </div>
          <span className="flex-1 text-xs text-dim">자막이 함께 나옵니다. 목소리는 AI 합성입니다.</span>
          <button onClick={onClose} className="rounded-md border border-line px-3 py-1 text-sm hover:bg-raised">
            닫기
          </button>
        </div>
        <div className="flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 items-center justify-center bg-black">
            {failed ? (
              <p className="p-8 text-sm text-dim">영상을 열지 못했습니다. NetX를 다시 설치하면 영상 파일이 함께 들어갑니다.</p>
            ) : (
              <video
                key={kind}
                ref={video}
                src={v.src}
                controls
                autoPlay
                playsInline
                preload="metadata"
                onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)}
                onError={() => setFailed(true)}
                className="max-h-[75vh] w-full"
              />
            )}
          </div>
          <nav aria-label="차례" className="w-64 shrink-0 overflow-y-auto border-l border-line p-3">
            <h3 className="mb-2 px-1 text-xs font-semibold text-dim">차례</h3>
            <ul className="space-y-0.5">
              {v.chapters.map((c, i) => (
                <li key={c.at}>
                  <button
                    onClick={() => seek(c.at)}
                    aria-current={i === current ? "true" : undefined}
                    className={`flex w-full gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-raised ${
                      i === current ? "bg-raised text-accent" : ""
                    }`}
                  >
                    <span className="w-10 shrink-0 font-mono text-xs leading-5 text-dim">{clock(c.at)}</span>
                    <span className="flex-1">{c.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </div>
    </div>
  );
}
