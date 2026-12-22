import { DOM_REPLAY_ROOT_ID, domReplayUrl } from "@t3tools/shared/filePreview";
import { msg } from "gt-i18n";
import { useEffect, useState } from "react";
import { useRoute } from "nitro-ui-navigation";
import { View } from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import { openUrl } from "../../platform/native.ts";
import type { DetailRoutes } from "../../routes.ts";
import { refreshAssetUrl } from "../../state/assets.ts";
import { ActivityIndicator } from "../../ui/ActivityIndicator.tsx";
import { NavigationBar } from "../../ui/NavigationBar.tsx";
import { useBottomInset } from "../../ui/bottomInsets.ts";
import { useSafeArea } from "../../ui/safeArea.ts";
import { useTheme } from "../../ui/theme.ts";
import { WebView } from "../../ui/WebView.tsx";
import { ListMessage } from "../forge/ForgeUI.tsx";

type ReplayParams = DetailRoutes["AppReviewReplay"];

/** Plays an rrweb recording full screen, in the player page its environment server serves. */
export function AppReviewReplayScreen() {
  const params = useRoute().params as ReplayParams;
  const theme = useTheme();
  const insets = useSafeArea("top");
  const [attempt, setAttempt] = useState(0);
  return (
    <View layout={{ flex: 1, paddingTop: insets.top }} style={{ background: theme.screen }}>
      <NavigationBar title={{ text: params.title }} />
      <ReplayPlayer
        key={attempt}
        params={params}
        onRetry={() => setAttempt((value) => value + 1)}
      />
    </View>
  );
}

function ReplayPlayer(props: { readonly params: ReplayParams; readonly onRetry: () => void }) {
  const m = useMessages();
  const insets = useSafeArea("left", "right");
  const bottomInset = useBottomInset();
  const { environmentId, source } = props.params;
  const resource = "resource" in source ? source.resource : null;
  const [playerUrl, setPlayerUrl] = useState(() =>
    "url" in source ? domReplayUrl(source.url) : null,
  );
  const [phase, setPhase] = useState<"loading" | "playing" | "no-player" | "failed">("loading");

  // Signed once per player: a URL minted later would reload the recording.
  useEffect(() => {
    if (resource === null) return;
    let live = true;
    void refreshAssetUrl(environmentId, resource).then((assetUrl) => {
      if (!live) return;
      const next = assetUrl === null ? null : domReplayUrl(assetUrl);
      if (next === null) setPhase("failed");
      else setPlayerUrl(next);
    });
    return () => {
      live = false;
    };
  }, [environmentId, resource]);

  if (phase === "no-player") {
    return (
      <ListMessage
        icon="play.fill"
        title={m(msg("This server can't play recordings here"))}
        detail={m(msg("Play it in the web or desktop app, or update T3 Code on the server."))}
        {...("url" in source
          ? { actionLabel: m(msg("Open web replay")), onAction: () => openUrl(source.url) }
          : {})}
      />
    );
  }
  if (phase === "failed") {
    return (
      <ListMessage
        icon="exclamationmark.triangle"
        title={m(msg("Couldn't load the recording"))}
        detail={m(msg("The file could not be loaded. Reconnect and try again."))}
        actionLabel={m(msg("Try again"))}
        onAction={props.onRetry}
      />
    );
  }
  return (
    <View
      layout={{
        flex: 1,
        paddingBottom: bottomInset,
        paddingLeft: insets.left,
        paddingRight: insets.right,
      }}
      style={{ background: "#000000" }}
    >
      {playerUrl === null ? null : (
        <WebView
          source={{ url: playerUrl }}
          allowedURLs={["about:blank", "about:srcdoc"]}
          nested
          injectedScript={`window.ReactNativeWebView.postMessage(document.getElementById(${JSON.stringify(DOM_REPLAY_ROOT_ID)}) ? "ready" : "unavailable");`}
          onMessage={(data) => {
            if (data === "ready") setPhase("playing");
            else if (data === "unavailable") setPhase("no-player");
          }}
          onLoadError={(status) => setPhase(status === 404 ? "no-player" : "failed")}
          onTerminate={() => setPhase("failed")}
          layout={{ flex: 1 }}
        />
      )}
      {phase === "loading" ? (
        <View
          layout={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            alignItems: "center",
            justifyContent: "center",
          }}
          style={{ background: "#000000" }}
        >
          <ActivityIndicator />
        </View>
      ) : null}
    </View>
  );
}
