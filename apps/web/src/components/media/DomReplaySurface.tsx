/**
 * Plays back an App Review recorded with rrweb: a JSON event log that rrweb rebuilds in its own
 * iframe. `@rrweb/replay` is large, so the app loads this module through `React.lazy`; only the
 * standalone player page (`domReplayMain.tsx`) imports it directly.
 */
import { useEffect, useRef, useState } from "react";
import { msg, useGT, useMessages, type Msg } from "gt-react";
import { PauseIcon, PlayIcon } from "lucide-react";

// This whole module is lazily imported, so rrweb's styles load lazily with it.
import "@rrweb/replay/dist/style.css";

import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { Button } from "~/components/ui/button";

/** rrweb's Meta event carries the viewport the review was recorded at. */
const META_EVENT_TYPE = 4;

/** How often the scrubber samples the replayer's clock while playing. */
const CLOCK_SAMPLE_MS = 250;

// React Compiler skips a component that holds a dynamic import.
const loadReplay = () => import("@rrweb/replay");

interface RecordedViewport {
  readonly width: number;
  readonly height: number;
}

export function parseRrwebEventLog(text: string): unknown[] {
  const events: unknown[] = [];
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (trimmed === "") continue;
    try {
      events.push(JSON.parse(trimmed));
    } catch {
      // A recording torn down mid-flush can end on a partial line. Everything
      // before it still replays, so keep what parsed instead of failing the view.
    }
  }
  return events;
}

export function recordedViewport(events: ReadonlyArray<unknown>): RecordedViewport | null {
  for (const event of events) {
    const candidate = event as { readonly type?: number; readonly data?: RecordedViewport };
    if (candidate.type !== META_EVENT_TYPE) continue;
    const { width, height } = candidate.data ?? {};
    if (typeof width === "number" && typeof height === "number" && width > 0 && height > 0) {
      return { width, height };
    }
  }
  return null;
}

export function formatReplayTime(milliseconds: number): string {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

export default function DomReplaySurface({
  url,
  className,
  fill = false,
}: {
  readonly url: string;
  readonly className?: string | undefined;
  /** Fits the recording into the parent's height as well, for a page that is only the player. */
  readonly fill?: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const replayerRef = useRef<{
    play: (offset?: number) => void;
    pause: () => void;
    destroy: () => void;
    getCurrentTime: () => number;
    getMetaData: () => { readonly totalTime: number };
    on: (event: string, handler: (payload: unknown) => void) => void;
  } | null>(null);

  const [error, setError] = useState<string | Msg | null>(null);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [totalTime, setTotalTime] = useState(0);
  const [viewport, setViewport] = useState<RecordedViewport | null>(null);
  const [scale, setScale] = useState(1);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- rrweb's Replayer is an imperative player that owns the stage node and must be destroyed with it.
  useEffect(() => {
    let disposed = false;
    const stage = stageRef.current;
    if (!stage) return;

    void (async () => {
      try {
        const [{ Replayer }, response] = await Promise.all([loadReplay(), fetch(url)]);
        if (disposed) return;
        if (!response.ok) {
          setError(msg`Recording request failed (${{ status: response.status }}).`);
          return;
        }
        const events = parseRrwebEventLog(await response.text());
        if (disposed) return;
        // rrweb needs a first full snapshot plus something to apply to it.
        if (events.length < 2) {
          setError(msg("This recording holds too few events to replay."));
          return;
        }

        const replayer = new Replayer(events as never, { root: stage, speed: 1 });
        replayerRef.current = replayer as unknown as typeof replayerRef.current;
        replayer.on("finish", () => {
          setPlaying(false);
          setCurrentTime(replayer.getMetaData().totalTime);
        });

        setViewport(recordedViewport(events));
        setTotalTime(replayer.getMetaData().totalTime);
        setReady(true);
      } catch (cause) {
        if (disposed) return;
        setError(cause instanceof Error ? cause.message : msg("Unable to load this recording."));
      }
    })();

    return () => {
      disposed = true;
      replayerRef.current?.destroy();
      replayerRef.current = null;
    };
  }, [url]);

  // rrweb rebuilds the page at its recorded size, so shrink it into whatever
  // width the review panel actually has rather than letting it overflow.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- follows the host element's laid-out size
  useEffect(() => {
    const host = hostRef.current;
    if (!host || !viewport) return;
    return observeResize(host, ([entry]) => {
      const { width = 0, height = 0 } = entry?.contentRect ?? {};
      if (width <= 0 || (fill && height <= 0)) return;
      const fitHeight = fill ? height / viewport.height : 1;
      setScale(Math.min(1, width / viewport.width, fitHeight));
    });
  }, [fill, viewport]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- rrweb's core Replayer emits no time events, so the scrubber samples its clock while it plays.
  useEffect(() => {
    const replayer = replayerRef.current;
    if (!playing || !replayer) return;
    const timer = window.setInterval(() => {
      setCurrentTime(Math.min(replayer.getCurrentTime(), totalTime));
    }, CLOCK_SAMPLE_MS);
    return () => window.clearInterval(timer);
  }, [playing, totalTime]);

  const toggle = () => {
    const replayer = replayerRef.current;
    if (!replayer) return;
    if (playing) {
      replayer.pause();
      setCurrentTime(Math.min(replayer.getCurrentTime(), totalTime));
      setPlaying(false);
    } else {
      replayer.play(currentTime >= totalTime ? 0 : currentTime);
      setPlaying(true);
    }
  };

  const seek = (offset: number) => {
    const replayer = replayerRef.current;
    if (!replayer) return;
    setCurrentTime(offset);
    replayer.play(offset);
    setPlaying(true);
  };

  if (error) {
    return (
      <div
        className={cn(
          "rounded-md border border-border px-3 py-4 text-sm text-destructive",
          className,
        )}
      >
        {m(error)}
      </div>
    );
  }

  return (
    <div className={cn("flex flex-col gap-2", fill && "min-h-0 flex-1", className)}>
      <div
        ref={hostRef}
        className={cn(
          "overflow-hidden bg-black",
          fill
            ? "flex min-h-0 flex-1 items-center justify-center"
            : "rounded-md border border-border",
        )}
        style={
          fill
            ? undefined
            : viewport
              ? { height: `${Math.round(viewport.height * scale)}px` }
              : { minHeight: "180px" }
        }
      >
        <div
          className={cn(fill && "shrink-0 overflow-hidden")}
          style={
            fill && viewport
              ? { width: viewport.width * scale, height: viewport.height * scale }
              : undefined
          }
        >
          <div
            ref={stageRef}
            style={{ transform: `scale(${scale})`, transformOrigin: "top left" }}
          />
        </div>
      </div>
      <div className="flex items-center gap-3">
        <Button size={fill ? "xl" : "xs"} variant="outline" onClick={toggle} disabled={!ready}>
          {playing ? <PauseIcon className="size-3.5" /> : <PlayIcon className="size-3.5" />}
          {playing ? gt`Pause` : gt`Play`}
        </Button>
        <input
          type="range"
          min={0}
          max={totalTime}
          value={currentTime}
          disabled={!ready}
          onChange={(event) => seek(Number(event.target.value))}
          className={cn("min-w-0 flex-1 accent-primary", fill ? "h-11" : "h-1")}
          aria-label={gt`Recording position`}
        />
        <span className="text-xs tabular-nums text-muted-foreground">
          {formatReplayTime(currentTime)} / {formatReplayTime(totalTime)}
        </span>
      </div>
    </div>
  );
}
